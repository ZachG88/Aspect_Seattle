"""Transit schedules for Seattle: python -m ingest.transit

Every refresh reads the schedule file of each agency that serves Seattle and
keeps one typical weekday, Saturday and Sunday. docs/data-sources.md describes
the files and their quirks. Load the addresses first: they decide which stops
are close enough to matter.
"""

import csv
import io
import zipfile
from collections import Counter, defaultdict
from collections.abc import Callable, Iterable, Iterator
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from statistics import median_low
from zoneinfo import ZoneInfo

import psycopg

from db import connect
from db.transit import MEASURES_SQL, METERS
from ingest.addresses import SAMPLE_SIZE, sample_addresses
from ingest.neighborhoods import save_transit
from ingest.refresh import refresh
from ingest.source import fetch_bytes

KEY = "transit"
PACIFIC = ZoneInfo("America/Los_Angeles")
PORTAL = "https://www.soundtransit.org"
FERRIES = "Washington State Ferries"
FEEDS = {
    "King County Metro": f"{PORTAL}/GTFS-KCM/google_transit.zip",
    "Sound Transit": f"{PORTAL}/GTFS-rail/40_gtfs.zip",
    "Pierce Transit": f"{PORTAL}/GTFS-PT/gtfs.zip",
    "Community Transit": f"{PORTAL}/GTFS-CT/current.zip",
    FERRIES: "https://business.wsdot.wa.gov/Transit/csv_files/wsf/google_transit.zip",
    "Seattle Center Monorail": "https://raw.githubusercontent.com/"
    "Seattle-Monorail-Services/gtfs/main/96_gtfs.zip",
    "Kitsap Transit": "https://pride.kitsaptransit.com/gtfs/google_transit.zip",
}
MODES = {"0": "light rail", "2": "train", "3": "bus", "4": "ferry", "12": "monorail"}
STREETCAR_AGENCY = "23"  # City of Seattle, in the King County Metro file.

WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday"]
DAY_TYPES = ["weekday"] * 5 + ["saturday", "sunday"]
# How far ahead to look for a typical day: far enough that a two-week school
# holiday, when some buses do not run, cannot pass as typical.
DAYS_AHEAD = 42
PROGRESS_EVERY = 500

Row = dict[str, str]
FetchBytes = Callable[[str], bytes]


@dataclass(frozen=True)
class Departure:
    trip_id: str
    stop_id: str
    sequence: int
    seconds: int


class Feed:
    """One agency's schedule file."""

    def __init__(self, name: str, content: bytes) -> None:
        self.name = name
        self.files = zipfile.ZipFile(io.BytesIO(content))
        if any(self.rows("frequencies", optional=True)):
            raise ValueError(f"{name} now lists trips by frequency, which is not read")
        self.agencies = {
            row.get("agency_id", ""): row["agency_name"] for row in self.rows("agency")
        }
        self.routes = {row["route_id"]: row for row in self.rows("routes")}
        self.trips = {row["trip_id"]: row for row in self.rows("trips")}
        self.stops = {
            row["stop_id"]: row
            for row in self.rows("stops")
            if row["stop_lat"] and row["stop_lon"]
        }
        self.calendar = list(self.rows("calendar"))
        self.exceptions = list(self.rows("calendar_dates", optional=True))
        self.first_day, self.last_day = self._dates()
        self.departures: list[Departure] = []

    def rows(self, name: str, optional: bool = False) -> Iterator[Row]:
        if optional and f"{name}.txt" not in self.files.namelist():
            return
        with self.files.open(f"{name}.txt") as raw:
            # Some files start with a byte order mark, which "utf-8-sig" skips.
            yield from csv.DictReader(io.TextIOWrapper(raw, "utf-8-sig", newline=""))

    def _dates(self) -> tuple[date, date]:
        info = next(self.rows("feed_info", optional=True), {})
        first, last = info.get("feed_start_date"), info.get("feed_end_date")
        return (
            _day(first or min(row["start_date"] for row in self.calendar)),
            _day(last or max(row["end_date"] for row in self.calendar)),
        )

    def read_departures(self, stop_ids: set[str]) -> None:
        """Keep the departures from these stops that someone can board."""
        last_stop: dict[str, int] = {}
        found = []
        for row in self.rows("stop_times"):
            trip_id, sequence = row["trip_id"], int(row["stop_sequence"])
            last_stop[trip_id] = max(sequence, last_stop.get(trip_id, sequence))
            if row["stop_id"] in stop_ids and row.get("pickup_type") != "1":
                seconds = _seconds(row["departure_time"])
                found.append(Departure(trip_id, row["stop_id"], sequence, seconds))
        self.departures = [d for d in found if d.sequence < last_stop[d.trip_id]]

    def services(self, day: date) -> set[str]:
        """The services that run on a date, after holidays and other exceptions."""
        text = f"{day:%Y%m%d}"
        weekday = [*WEEKDAYS, "saturday", "sunday"][day.weekday()]
        running = {
            row["service_id"]
            for row in self.calendar
            if row[weekday] == "1" and row["start_date"] <= text <= row["end_date"]
        }
        for row in self.exceptions:
            if row["date"] == text and row["exception_type"] == "1":
                running.add(row["service_id"])
            elif row["date"] == text:
                running.discard(row["service_id"])
        return running

    def trips_on(self, days: list[date]) -> list[int]:
        """How many trips someone can board in Seattle on each date."""
        boarded = {d.trip_id for d in self.departures}
        by_service = Counter(self.trips[t]["service_id"] for t in boarded)
        return [sum(by_service[s] for s in self.services(day)) for day in days]

    def vehicle_trips(self) -> dict[str, str]:
        """Name the vehicle trip that each trip belongs to.

        Washington State Ferries lists a sailing to two places as two trips.
        They share a terminal, a time and the last part of block_id, the vessel.
        """
        names = {d.trip_id: d.trip_id for d in self.departures}
        if self.name == FERRIES:
            first: dict[str, Departure] = {}
            for d in self.departures:
                if d.trip_id not in first or d.sequence < first[d.trip_id].sequence:
                    first[d.trip_id] = d
            for trip_id, d in first.items():
                vessel = self.trips[trip_id]["block_id"].rpartition("_")[2]
                if vessel:
                    names[trip_id] = f"{vessel} from {d.stop_id} at {d.seconds}"
        return names

    def mode(self, route: Row) -> str:
        if route.get("agency_id") == STREETCAR_AGENCY and route["route_type"] == "0":
            return "streetcar"
        if route["route_type"] not in MODES:
            raise ValueError(f"{self.name} has a new route type {route['route_type']}")
        return MODES[route["route_type"]]


def typical_days(feeds: list[Feed], start: date, end: date) -> dict[str, date]:
    """Choose the weekday, Saturday and Sunday that best stand for the others.

    Each feed's usual number of trips is its median. The date with the smallest
    total difference from every feed's usual wins, and the earliest breaks ties.
    """
    chosen = {}
    for day_type in ["weekday", "saturday", "sunday"]:
        days = [
            day
            for n in range((end - start).days + 1)
            if DAY_TYPES[(day := start + timedelta(days=n)).weekday()] == day_type
        ]
        if not days:
            raise ValueError(f"the schedules share no {day_type} from {start} to {end}")
        difference = [0] * len(days)
        for feed in feeds:
            trips = feed.trips_on(days)
            usual = median_low(trips)
            difference = [
                d + abs(n - usual) for d, n in zip(difference, trips, strict=True)
            ]
        chosen[day_type] = days[difference.index(min(difference))]
    return chosen


def run(fetch: FetchBytes = fetch_bytes, today: date | None = None) -> int:
    """Refresh the stored schedules and return how many departures were kept."""
    today = today or datetime.now(PACIFIC).date()
    with connect() as conn:
        conn.execute(
            """
            INSERT INTO dataset (key, name, publisher, source_url, attribution)
            VALUES (%s, 'Transit agency schedules', %s,
                    'https://www.soundtransit.org/help-contacts/business-information/open-transit-data-otd/otd-downloads',
                    'Transit data provided by Pierce Transit via GTFS.')
            ON CONFLICT (key) DO UPDATE SET
                name = excluded.name,
                publisher = excluded.publisher,
                source_url = excluded.source_url,
                attribution = excluded.attribution
            """,
            [KEY, ", ".join(FEEDS)],
        )
        # Right after the addresses load, Postgres may still think there are none.
        # It then compares every stop with every address, which takes minutes.
        conn.execute("ANALYZE source_record")

    with refresh(KEY) as r:
        before = _count_by_feed(r.conn)
        feeds = []
        for name, url in FEEDS.items():
            feeds.append(Feed(name, fetch(url)))
            print(f"Read {name}, {len(feeds)} of {len(FEEDS)} schedules.", flush=True)

        reachable = _reachable(r.conn, feeds)
        for feed in feeds:
            feed.read_departures(reachable[feed.name])
            if not feed.departures:
                raise ValueError(f"{feed.name} has no departures near Seattle")

        covers_from = max(feed.first_day for feed in feeds)
        covers_to = min(feed.last_day for feed in feeds)
        start = max(today, covers_from)
        days = typical_days(
            feeds, start, min(covers_to, start + timedelta(days=DAYS_AHEAD - 1))
        )
        print("Typical days: " + ", ".join(map(str, days.values())) + ".", flush=True)

        for table in ["transit_departure", "transit_trip", "transit_stop"]:
            r.conn.execute(f"DELETE FROM {table}")
        _save(r.conn, feeds, days)
        # Feed by feed, or the largest would hide the loss of a small one.
        saved = _count_by_feed(r.conn)
        for feed in feeds:
            count = saved.get(feed.name, 0)
            if count < before.get(feed.name, 0) / 2 or count == 0:
                raise ValueError(f"{feed.name} shrank to {count} departures")
        r.records_saved = sum(saved.values())
        _save_sample(r.conn)
        save_transit(r.conn)
        r.covers_from = _midnight(covers_from)
        r.covers_to = _midnight(covers_to + timedelta(days=1))
    return r.records_saved


def _reachable(conn: psycopg.Connection, feeds: list[Feed]) -> dict[str, set[str]]:
    """Find the stops within reach of any address in the city."""
    conn.execute(
        "CREATE TEMP TABLE feed_stop (feed text, id text, location geography)"
        " ON COMMIT DROP"
    )
    _copy(
        conn,
        "feed_stop (feed, id, location)",
        (
            (feed.name, stop_id, _point(stop))
            for feed in feeds
            for stop_id, stop in feed.stops.items()
        ),
    )
    rows = conn.execute(
        """
        SELECT feed, id FROM feed_stop AS s
        WHERE EXISTS (
            SELECT FROM source_record AS a
            WHERE a.dataset_key = 'addresses'
              AND ST_DWithin(a.location, s.location, %s)
        )
        """,
        [METERS],
    ).fetchall()
    if not rows:
        raise ValueError("no stops are near an address; load the addresses first")
    stops = defaultdict(set)
    for feed, stop_id in rows:
        stops[feed].add(stop_id)
    return stops


def _save(conn: psycopg.Connection, feeds: list[Feed], days: dict[str, date]) -> None:
    stops: dict[tuple[str, str], int] = {}
    trips: dict[tuple[str, str, str], int] = {}
    trip_rows, departure_rows = [], []
    for feed in feeds:
        vehicle_trips = feed.vehicle_trips()
        for day_type, day in days.items():
            services = feed.services(day)
            for d in feed.departures:
                trip = feed.trips[d.trip_id]
                if trip["service_id"] not in services:
                    continue
                stop_id = stops.setdefault((feed.name, d.stop_id), len(stops) + 1)
                key = (feed.name, d.trip_id, day_type)
                if key not in trips:
                    trips[key] = len(trips) + 1
                    route = feed.routes[trip["route_id"]]
                    trip_rows.append(
                        (
                            trips[key],
                            *key,
                            day,
                            vehicle_trips[d.trip_id],
                            _agency(feed, route),
                            trip["route_id"],
                            route["route_short_name"] or route["route_long_name"],
                            feed.mode(route),
                            # Blank for ferries, which use a route per direction.
                            trip["direction_id"],
                        )
                    )
                departure_rows.append((stop_id, trips[key], d.sequence, d.seconds))

    by_name = {feed.name: feed for feed in feeds}
    _copy(
        conn,
        "transit_stop (id, feed, source_id, name, location)",
        (
            (n, feed, stop_id, (stop := by_name[feed].stops[stop_id])["stop_name"])
            + (_point(stop),)
            for (feed, stop_id), n in stops.items()
        ),
    )
    _copy(
        conn,
        "transit_trip (id, feed, source_id, day_type, service_date, vehicle_trip,"
        " agency, route_id, route_name, mode, direction)",
        trip_rows,
    )
    _copy(
        conn,
        "transit_departure (stop_id, trip_id, stop_sequence, departs_at)",
        departure_rows,
    )
    conn.execute("ANALYZE transit_stop, transit_trip, transit_departure")


def _save_sample(conn: psycopg.Connection) -> None:
    """Measure the same addresses every time, picked by a hash of their ID."""
    addresses = sample_addresses(conn, SAMPLE_SIZE)
    conn.execute("DELETE FROM transit_sample")
    for n, (address_id, longitude, latitude) in enumerate(addresses, 1):
        conn.execute(
            f"""
            INSERT INTO transit_sample (address_id, weekday, weekday_evening,
                                        saturday, sunday, frequent_routes)
            SELECT %(address_id)s, m.* FROM ({MEASURES_SQL}) AS m
            """,
            {"address_id": address_id, "longitude": longitude, "latitude": latitude},
        )
        if n % PROGRESS_EVERY == 0 or n == len(addresses):
            print(f"Measured {n} of {len(addresses)} sample addresses.", flush=True)


def _agency(feed: Feed, route: Row) -> str:
    # The agency may be left out when a feed has only one.
    if agency_id := route.get("agency_id"):
        return feed.agencies[agency_id]
    (name,) = feed.agencies.values()
    return name


def _copy(conn: psycopg.Connection, target: str, rows: Iterable[tuple]) -> None:
    with conn.cursor().copy(f"COPY {target} FROM STDIN") as copy:
        for row in rows:
            copy.write_row(row)


def _count_by_feed(conn: psycopg.Connection) -> dict[str, int]:
    return dict(
        conn.execute(
            "SELECT feed, count(*) FROM transit_departure AS d"
            " JOIN transit_trip AS t ON t.id = d.trip_id GROUP BY feed"
        ).fetchall()
    )


def _point(stop: Row) -> str:
    longitude, latitude = float(stop["stop_lon"]), float(stop["stop_lat"])
    return f"SRID=4326;POINT({longitude} {latitude})"


def _day(text: str) -> date:
    return datetime.strptime(text, "%Y%m%d").date()


def _midnight(day: date) -> datetime:
    return datetime(day.year, day.month, day.day, tzinfo=PACIFIC)


def _seconds(text: str) -> int:
    """Read a time such as 25:10:00, which is 1:10 AM the next day."""
    hours, minutes, seconds = text.split(":")
    return int(hours) * 3600 + int(minutes) * 60 + int(seconds)


if __name__ == "__main__":
    print(f"Saved {run()} transit departures.")
