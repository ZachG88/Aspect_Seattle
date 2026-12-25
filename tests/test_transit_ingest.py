"""Every expected number here can be counted by hand from the made-up feeds.

Two addresses are in the city: HOME at latitude 47.600 and NORTH at 47.614. Half
a mile is 804.7 m, and 0.0070 degrees of latitude is 778 m (inside), while
0.0075 is 834 m (outside). So the stop NEAR (47.6070) is within reach of both
addresses, MIDDLE (47.6072) too, and EDGE (47.6075) only of NORTH.
"""

import csv
import io
import zipfile
from datetime import UTC, date, datetime

import pytest

from ingest import transit
from ingest.refresh import Record, refresh
from ingest.transit import FERRIES, Feed, run, typical_days
from tests.test_neighborhoods import load_one_outline

MONDAY = date(2027, 1, 4)
STOPS = {"near": 47.6070, "middle": 47.6072, "edge": 47.6075, "far": 47.9}
ALL_DAYS = {"weekdays": "1111100", "sat": "0000010", "sun": "0000001"}


def table(rows, bom=False):
    """Write rows as a GTFS file with every column that any row has."""
    out = io.StringIO()
    columns = list(dict.fromkeys(name for row in rows for name in row))
    writer = csv.DictWriter(out, columns, restval="")
    writer.writeheader()
    writer.writerows(rows)
    return out.getvalue().encode("utf-8-sig" if bom else "utf-8")


def trip(trip_id, *times, route="10", service="weekdays", direction="0", block=""):
    """A trip given as "stop time" pairs, in order. "!" means no boarding."""
    return {
        "trip_id": trip_id,
        "route_id": route,
        "service_id": service,
        "direction_id": direction,
        "block_id": block,
        "times": [pair.split() for pair in times],
    }


def feed(
    *trips,
    route_type="3",
    services=ALL_DAYS,
    exceptions=(),
    dates=("20270101", "20270331"),
    stops=STOPS,
    bom=False,
    extra=None,
):
    files = {
        "agency": [{"agency_id": "A", "agency_name": "Test Agency"}],
        "routes": [
            {
                "route_id": route,
                "agency_id": "A",
                "route_short_name": route,
                "route_long_name": "Long name",
                "route_type": route_type,
            }
            for route in sorted({t["route_id"] for t in trips})
        ],
        "trips": [{k: v for k, v in t.items() if k != "times"} for t in trips],
        "stops": [
            {"stop_id": k, "stop_name": k.title(), "stop_lat": v, "stop_lon": -122.33}
            for k, v in stops.items()
        ],
        "stop_times": [
            {
                "trip_id": t["trip_id"],
                "stop_id": stop.strip("!"),
                "stop_sequence": n,
                "departure_time": time,
                "pickup_type": "1" if stop.endswith("!") else "0",
            }
            for t in trips
            for n, (stop, time) in enumerate(t["times"], 1)
        ],
        "calendar": [
            {"service_id": name, "start_date": dates[0], "end_date": dates[1]}
            | dict(zip([*transit.WEEKDAYS, "saturday", "sunday"], runs, strict=True))
            for name, runs in services.items()
        ],
        "calendar_dates": [
            {"service_id": s, "date": d, "exception_type": kind}
            for s, d, kind in exceptions
        ],
    } | (extra or {})
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        for name, rows in files.items():
            if rows:
                z.writestr(f"{name}.txt", table(rows, bom))
    return out.getvalue()


@pytest.fixture
def city(conn):
    conn.execute(
        "INSERT INTO dataset (key, name, publisher, source_url) VALUES"
        " ('addresses', 'Addresses', 'Test', 'https://example.org')"
    )
    with refresh("addresses") as r:
        r.covers_from = r.covers_to = datetime(2027, 1, 1, tzinfo=UTC)
        r.save(
            [
                Record("home", latitude=47.600, longitude=-122.33),
                Record("north", latitude=47.614, longitude=-122.33),
            ]
        )


@pytest.fixture
def load(city, monkeypatch):
    def load(today=MONDAY, **feeds):
        feeds = {name.replace("_", " "): content for name, content in feeds.items()}
        monkeypatch.setattr(transit, "FEEDS", {name: name for name in feeds})
        return run(feeds.__getitem__, today)

    return load


def departures(conn):
    return conn.execute(
        "SELECT t.source_id, s.source_id, d.departs_at / 3600.0"
        " FROM transit_departure AS d JOIN transit_stop AS s ON s.id = d.stop_id"
        " JOIN transit_trip AS t ON t.id = d.trip_id"
        " WHERE day_type = 'weekday' ORDER BY 1, d.stop_sequence"
    ).fetchall()


def measures(conn):
    """The measures at each address: weekday, evening, Saturday, Sunday, frequent."""
    rows = conn.execute(
        "SELECT address_id, weekday, weekday_evening, saturday, sunday,"
        " frequent_routes FROM transit_sample"
    )
    return {row[0]: row[1:] for row in rows}


def test_keeps_only_departures_someone_near_seattle_can_board(conn, load):
    saved = load(
        Bus=feed(
            # The far stop is out of reach, and the last stop is an arrival.
            trip("a", "far 08:00:00", "near 09:00:00", "middle 09:30:00"),
            # No boarding at the first stop, and past midnight at the second.
            trip("b", "near! 23:30:00", "middle 24:30:00", "far 25:00:00"),
        )
    )
    assert saved == 2
    assert departures(conn) == [("a", "near", 9), ("b", "middle", 24.5)]


def test_a_trip_counts_once_however_many_nearby_stops_it_makes(conn, load):
    load(
        Bus=feed(
            trip("day", "near 09:00:00", "middle 09:05:00", "far 10:00:00"),
            # Both sides of 7 PM, at different stops: an evening trip.
            trip("evening", "near 18:59:00", "middle 19:00:00", "far 20:00:00"),
            # Boarded only at the stop that HOME cannot reach.
            trip("edge", "edge 19:30:00", "far 20:00:00"),
            trip("sat", "near 09:00:00", "far 10:00:00", service="sat"),
            trip("sun-1", "near 09:00:00", "far 10:00:00", service="sun"),
            trip("sun-2", "near 10:00:00", "far 11:00:00", service="sun"),
        )
    )
    assert measures(conn) == {"home": (2, 1, 1, 2, 0), "north": (3, 2, 1, 2, 0)}


ONE = trip("1", "near 09:00:00", "far 10:00:00")


def every_15_minutes(prefix, count, **kwargs):
    """Trips from 6 AM on. 52 of them reach 6:45 PM, the last before 7 PM."""
    return [
        trip(
            f"{prefix}{n}",
            f"near {6 + n // 4:02}:{n % 4 * 15:02}:00",
            "far 23:00:00",
            **kwargs,
        )
        for n in range(count)
    ]


def test_frequent_means_52_weekday_departures_from_6_am_to_7_pm(conn, load):
    load(
        Bus=feed(
            *every_15_minutes("yes", 52, route="frequent"),
            # One too few, though more run just outside the hours.
            *every_15_minutes("no", 51, route="almost"),
            trip("early", "near 05:59:00", "far 07:00:00", route="almost"),
            trip("late", "near 19:00:00", "far 20:00:00", route="almost"),
            # Enough only when both directions are added together.
            *every_15_minutes("out", 26, route="two-way", direction="0"),
            *every_15_minutes("back", 26, route="two-way", direction="1"),
            # Enough, but not on weekdays.
            *every_15_minutes("sat", 52, route="weekend", service="sat"),
        )
    )
    # Weekday trips: 52 + 51 + 2 + 52. Evening: only "late".
    assert measures(conn)["home"] == (157, 1, 52, 0, 1)


def test_a_route_frequent_both_ways_and_at_two_stops_counts_once(conn, load):
    out = every_15_minutes("out", 52, direction="0")
    for t in out:
        t["times"].insert(1, ["middle", t["times"][0][1]])
    load(Bus=feed(*out, *every_15_minutes("back", 52, direction="1")))
    assert measures(conn)["home"] == (104, 0, 0, 0, 1)


def test_one_ferry_sailing_listed_twice_counts_once(conn, load):
    sailings = [
        # One boat, 19, listed once for each place it goes.
        trip("vashon", "near 05:05:00", "far 06:00:00", route="922", block="149S_19"),
        trip("southw", "near 05:05:00", "far 06:30:00", route="920", block="139W_19"),
        # Two boats at the same time, and the first boat again later.
        trip("bremer", "near 06:10:00", "far 07:00:00", route="74", block="374W_17"),
        trip("bainbr", "near 06:10:00", "far 07:00:00", route="73", block="573W_37"),
        trip("again", "near 08:05:00", "far 09:00:00", route="922", block="149S_19"),
    ]
    load(**{FERRIES: feed(*sailings, route_type="4")})
    assert measures(conn)["home"][0] == 4
    # Both destinations are kept, so either can be shown.
    assert len(departures(conn)) == 5

    # Other agencies' trips are never joined, even with the same block.
    load(Bus=feed(*sailings))
    assert measures(conn)["home"][0] == 5


def test_the_same_ids_in_two_feeds_are_different_trips(conn, load):
    one = feed(trip("1", "near 09:00:00", "far 10:00:00"))
    two = feed(trip("1", "near 09:00:00", "far 10:00:00"))
    assert load(One=one, Two=two) == 2
    assert measures(conn)["home"][0] == 2


def test_reads_files_that_start_with_a_byte_order_mark(conn, load):
    assert load(Bus=feed(trip("1", "near 09:00:00", "far 10:00:00"), bom=True)) == 1


def test_stores_what_the_feed_says_about_a_trip(conn, load):
    load(Bus=feed(trip("1", "near 09:00:00", "far 10:00:00", direction="1")))
    assert conn.execute(
        "SELECT feed, source_id, day_type, service_date, vehicle_trip, agency,"
        " route_id, route_name, mode, direction FROM transit_trip"
    ).fetchall() == [
        ("Bus", "1", "weekday", MONDAY, "1", "Test Agency", "10", "10", "bus", "1")
    ]
    assert conn.execute("SELECT feed, name FROM transit_stop").fetchall() == [
        ("Bus", "Near")
    ]


def shape(shape_id, *points):
    """A path through these points, given as latitude and longitude."""
    return [
        {
            "shape_id": shape_id,
            "shape_pt_lat": latitude,
            "shape_pt_lon": longitude,
            "shape_pt_sequence": n,
        }
        for n, (latitude, longitude) in enumerate(points, 1)
    ]


def drawn(conn):
    """Each route's length in meters, and how many separate lines it has."""
    rows = conn.execute(
        "SELECT feed, route_name, ST_Length(line), ST_NumGeometries(line::geometry)"
        " FROM transit_route"
    )
    return {(feed, name): (length, parts) for feed, name, length, parts in rows}


def with_shape(shape_id, *args, **kwargs):
    return trip(*args, **kwargs) | {"shape_id": shape_id}


SOUTH, MIDDLE, NORTH = (47.60, -122.33), (47.61, -122.33), (47.62, -122.33)
WEST = (47.61, -122.34)


def test_draws_a_route_from_every_path_its_trips_take_once(conn, load):
    # 0.01 degrees is 1,112 m of latitude, and 751 m of longitude here.
    load(
        Bus=feed(
            with_shape("up", "1", "near 09:00:00", "far 10:00:00"),
            # The same street the other way.
            with_shape("down", "2", "near 09:00:00", "far 10:00:00", direction="1"),
            # A branch that shares the first half.
            with_shape("branch", "3", "near 09:00:00", "far 10:00:00"),
            # Neither of these has a trip someone can board near an address.
            with_shape("away", "4", "far 09:00:00", "near 10:00:00"),
            with_shape("away", "5", "far 09:00:00", "near 10:00:00", route="20"),
            extra={
                "shapes": shape("up", SOUTH, MIDDLE, NORTH)
                + shape("down", NORTH, MIDDLE, SOUTH)
                + shape("branch", SOUTH, MIDDLE, WEST)
                + shape("away", NORTH, (47.9, -122.33))
            },
        )
    )
    [(route, (length, parts))] = drawn(conn).items()
    assert route == ("Bus", "10")
    assert length == pytest.approx(1112 + 1112 + 751, abs=5)
    # Three lines meet at the middle point.
    assert parts == 3


def test_reads_the_points_of_a_line_in_their_order(conn, load):
    points = shape("up", SOUTH, MIDDLE, NORTH)
    load(
        Bus=feed(
            with_shape("up", "1", "near 09:00:00", "far 10:00:00"),
            extra={"shapes": [points[2], points[0], points[1]]},
        )
    )
    length, parts = drawn(conn)["Bus", "10"]
    assert length == pytest.approx(2224, abs=5)
    assert parts == 1


def test_marks_the_lines_of_frequent_routes(conn, load):
    load(
        Bus=feed(
            *(
                t | {"shape_id": "up"}
                for t in [
                    *every_15_minutes("yes", 52, route="frequent"),
                    *every_15_minutes("no", 51, route="almost"),
                ]
            ),
            extra={"shapes": shape("up", SOUTH, NORTH)},
        )
    )
    rows = conn.execute("SELECT route_name, frequent, agency, mode FROM transit_route")
    assert sorted(rows) == [
        ("almost", False, "Test Agency", "bus"),
        ("frequent", True, "Test Agency", "bus"),
    ]


def test_a_feed_without_lines_still_loads(conn, load, capsys):
    with_line = feed(
        with_shape("up", "1", "near 09:00:00", "far 10:00:00"),
        with_shape("", "2", "near 09:00:00", "far 10:00:00", route="20"),
        extra={"shapes": shape("up", SOUTH, NORTH)},
    )
    assert load(Bus=with_line, Boat=feed(ONE)) == 3
    assert list(drawn(conn)) == [("Bus", "10")]
    errors = capsys.readouterr().err
    assert "Bus gives no line for 1 routes." in errors
    assert "Boat gives no line for 1 routes." in errors
    # The next refresh replaces the lines.
    load(Bus=feed(ONE), Boat=feed(ONE))
    assert drawn(conn) == {}


def ready(content, name="Bus"):
    result = Feed(name, content)
    result.read_departures({"near"})
    return result


def test_holidays_and_days_with_extra_service_are_not_typical():
    bus = ready(
        feed(
            trip("1", "near 09:00:00", "far 10:00:00"),
            trip("2", "near 10:00:00", "far 11:00:00"),
            trip("holiday", "near 09:00:00", "far 10:00:00", service="holiday"),
            trip("extra", "near 12:00:00", "far 13:00:00", service="extra"),
            services=ALL_DAYS | {"holiday": "0000000", "extra": "0000000"},
            exceptions=[
                # Monday runs one holiday trip instead of the usual two.
                ("weekdays", "20270104", "2"),
                ("holiday", "20270104", "1"),
                # Tuesday adds a third trip.
                ("extra", "20270105", "1"),
            ],
        )
    )
    days = typical_days([bus], MONDAY, date(2027, 1, 17))
    assert days == {
        "weekday": date(2027, 1, 6),
        "saturday": date(2027, 1, 9),
        "sunday": date(2027, 1, 10),
    }


def test_the_typical_day_suits_every_feed():
    def with_extra(day):
        return ready(
            feed(
                trip("1", "near 09:00:00", "far 10:00:00"),
                trip("extra", "near 12:00:00", "far 13:00:00", service="extra"),
                services=ALL_DAYS | {"extra": "0000000"},
                exceptions=[("extra", day, "1")],
            )
        )

    feeds = [with_extra("20270104"), with_extra("20270105")]
    days = typical_days(feeds, MONDAY, date(2027, 1, 17))
    assert days["weekday"] == date(2027, 1, 6)


def test_a_two_week_school_holiday_is_not_typical(conn, load):
    def weekdays(count):
        days = [date.fromordinal(MONDAY.toordinal() + n) for n in range(28)]
        return [f"{day:%Y%m%d}" for day in days if day.weekday() < 5][:count]

    # The school trip does not run for the first ten weekdays.
    load(
        Bus=feed(
            ONE,
            trip("school", "near 07:00:00", "far 08:00:00", service="school"),
            services=ALL_DAYS | {"school": "1111100"},
            exceptions=[("school", day, "2") for day in weekdays(10)],
        )
    )
    assert conn.execute(
        "SELECT DISTINCT service_date FROM transit_trip WHERE day_type = 'weekday'"
    ).fetchall() == [(date(2027, 1, 18),)]


def test_a_small_feed_that_shrinks_is_not_hidden_by_a_large_one(conn, load):
    def trips(count):
        return feed(
            *(trip(str(n), "near 09:00:00", "far 10:00:00") for n in range(count))
        )

    load(Large=trips(100), Small=trips(4))
    # Half of the trips is allowed.
    load(Large=trips(100), Small=trips(2))
    load(Large=trips(100), Small=trips(4))
    before = everything(conn)
    with pytest.raises(ValueError, match="Small shrank to 1 departures"):
        load(Large=trips(100), Small=trips(1))
    assert everything(conn) == before


def test_covers_only_the_days_that_every_feed_covers(conn, load):
    one = trip("1", "near 09:00:00", "far 10:00:00")
    info = [{"feed_start_date": "20270103", "feed_end_date": "20270214"}]
    load(
        # feed_info is used where there is one, and the calendar where not.
        One=feed(one, extra={"feed_info": info}),
        Two=feed(one, dates=("20270104", "20270331")),
    )
    assert conn.execute(
        "SELECT covers_from, covers_to FROM dataset_status WHERE key = 'transit'"
    ).fetchone() == (
        datetime(2027, 1, 4, 8, tzinfo=UTC),
        datetime(2027, 2, 15, 8, tzinfo=UTC),
    )


def everything(conn):
    return departures(conn), measures(conn), drawn(conn)


def test_rerun_replaces_the_old_schedule(conn, load):
    load(Bus=feed(trip("1", "near 09:00:00", "far 10:00:00")))
    first = everything(conn)
    load(Bus=feed(trip("1", "near 09:00:00", "far 10:00:00")))
    assert everything(conn) == first
    load(Bus=feed(trip("2", "near 11:00:00", "far 12:00:00")))
    assert departures(conn) == [("2", "near", 11)]
    assert len(measures(conn)) == 2


@pytest.mark.parametrize(
    ("broken", "problem"),
    [
        ({"Bus": b"not a zip file"}, "zip"),
        ({"Bus": feed(ONE)}, "shrank"),
        ({"Bus": feed(ONE), "Other": feed(trip("1", "far 09:00:00"))}, "no departures"),
        ({"Bus": feed(ONE, route_type="7")}, "new route type 7"),
        ({"Bus": feed(ONE, dates=("20260101", "20270105"))}, "share no saturday"),
        (
            {"Bus": feed(ONE, extra={"frequencies": [{"trip_id": "1"}]})},
            "by frequency",
        ),
    ],
    ids=["not a zip", "shrank", "feed lost Seattle", "new mode", "ended", "frequency"],
)
def test_bad_schedules_keep_the_old_ones(conn, load, broken, problem):
    load(
        Bus=feed(
            *(
                with_shape("up", str(n), f"near 0{n}:00:00", "far 10:00:00")
                for n in range(1, 4)
            ),
            extra={"shapes": shape("up", SOUTH, NORTH)},
        )
    )
    before = everything(conn)
    assert before[2]
    with pytest.raises(Exception, match=problem):
        load(**broken)
    assert everything(conn) == before
    assert conn.execute(
        "SELECT last_attempt_status FROM dataset_status WHERE key = 'transit'"
    ).fetchone() == ("failed",)


def test_needs_the_addresses_first(conn, monkeypatch):
    monkeypatch.setattr(transit, "FEEDS", {"Bus": "Bus"})
    with pytest.raises(ValueError, match="load the addresses first"):
        run(lambda url: feed(ONE), MONDAY)


def test_counts_the_addresses_before_searching_them(conn, load):
    """Without a fresh count, Postgres searches every address for every stop."""
    known = "SELECT reltuples FROM pg_class WHERE relname = 'source_record'"
    assert conn.execute(known).fetchone() == (-1,)  # Never counted.
    load(Bus=feed(ONE))
    assert conn.execute(known).fetchone() == (2,)


def test_shows_progress(load, monkeypatch, capsys):
    monkeypatch.setattr(transit, "PROGRESS_EVERY", 1)
    load(One=feed(ONE), Two=feed(ONE))
    assert capsys.readouterr().out.splitlines() == [
        "Read One, 1 of 2 schedules.",
        "Read Two, 2 of 2 schedules.",
        "Typical days: 2027-01-04, 2027-01-09, 2027-01-10.",
        "Measured 1 of 2 sample addresses.",
        "Measured 2 of 2 sample addresses.",
    ]


def test_a_refresh_measures_transit_in_each_neighborhood(conn, load):
    load_one_outline(conn)
    # NORTH reaches both stops and HOME only the first: 3 trips and 1. Of two
    # addresses, the lower counts as the middle.
    load(
        Bus=feed(
            trip("a", "near 09:00:00", "far 10:00:00"),
            trip("b", "edge 09:00:00", "far 10:00:00"),
            trip("c", "edge 19:00:00", "far 20:00:00"),
            trip("sat", "near 09:00:00", "far 10:00:00", service="sat"),
        )
    )
    rows = conn.execute("SELECT * FROM neighborhood_transit").fetchall()
    # Weekday, evening, weekend, frequent routes, addresses.
    assert rows == [("Around", 1, 0, 0.5, 0, 2)]
