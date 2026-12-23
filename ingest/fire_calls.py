"""Seattle Real Time Fire 911 Calls: python -m ingest.fire_calls

The source lists exact addresses beside medical call types. We add calls up by
neighborhood, week and broad group while reading, and store only those totals.
Addresses and call numbers are never requested. Points, times and exact types
are used for adding up and then dropped.

Load the neighborhoods first: python -m ingest.neighborhoods
"""

from collections import Counter
from datetime import UTC, date, datetime, time, timedelta
from typing import Any
from urllib.parse import urlencode
from zoneinfo import ZoneInfo

import psycopg

from db import connect
from ingest.refresh import Record, refresh
from ingest.source import Fetch, fetch_json

KEY = "fire_calls"
METADATA_URL = "https://data.seattle.gov/api/views/kzjm-xkqj.json"
ROWS_URL = "https://data.seattle.gov/resource/kzjm-xkqj.json"
PAGE_SIZE = 50_000
COLUMNS = "datetime,type,latitude,longitude"

# The API gives dates without a time zone; docs/data-sources.md explains why we
# read them as Pacific time.
PACIFIC = ZoneInfo("America/Los_Angeles")

# The last 52 weeks and the same weeks in the five years before. Older totals
# are not needed, so they are not kept.
WEEKS = 6 * 52

# Totals for calls with no point, or a point outside every neighborhood.
NO_NEIGHBORHOOD = ""

# The city publishes no list of call types, so these groups go by what each name
# says. Every type seen since December 2020 is listed.
MEDICAL = {
    "Aid Resp Infectious",
    "Aid Response",
    "Aid Response Freeway",
    "Aid Response Yellow",
    "Automatic Medical Alarm",
    "BC Aid Response",
    "BC Aid Response Yellow",
    "BC Med Response Overdose",
    "BC Medic Response",
    "BC Medic Response- 6 per rule",
    "BC Medic Response- 7 per Rule",
    "COMED Poss Patient",
    "Crisis Center",
    "Encampment Aid",
    "Encampment Medic",
    "Hang-Up- Aid",
    "Low Acuity Referral",
    "Low Acuity Response",
    "Med Resp- 14 Mem. Rule Freeway",
    "Med Resp- 6 Mem. Rule Freeway",
    "Medic Resp Infectious",
    "Medic Response",
    "Medic Response Freeway",
    "Medic Response- 6 per Rule",
    "Medic Response- 7 per Rule",
    "Medic Response- Overdose",
    "Medic Response- Overdose 14",
    "Multiple Medic Resp 14 Per",
    "Nurseline/AMR",
    "Poison Control",
    "Single Medic Unit",
    "Trans to AMR",
    "Triaged Incident",
    "Tunnel Aid",
    "Tunnel Medic",
}
FIRE = {
    "AFA4 - Auto Alarm 2 + 1 + 1",
    "AFAHI - Auto Alarm High Rise",
    "Alarm Bell",
    "Auto Alarm 1 + 1 + 1",
    "Auto Fire Alarm",
    "Automatic Fire Alarm False",
    "Automatic Fire Alarm Resd",
    "Bark Fire",
    "Brush Fire",
    "Brush Fire Freeway",
    "Brush Fire Major",
    "Brush Fire W/Exp.",
    "Car Fire",
    "Car Fire Freeway",
    "Car Fire W/Exp.",
    "Chimney Fire",
    "Dumpster Fire",
    "Dumpster Fire W/Exp.",
    "Encampment Fire",
    "Fire In A Highrise",
    "Fire Response Freeway",
    "Fire With Rescue",
    "Fire in Building",
    "Food On The Stove",
    "Food On The Stove Out",
    "Garage Fire",
    "Hang-Up- Fire",
    "Hazardous Material w/Fire",
    "Illegal Burn",
    "Marine Fire On Shore",
    "Marine Fire On Water",
    "RV Fire",
    "Rubbish Fire",
    "Shed Fire",
    "Tanker Fire",
    "Tranformer Fire",  # The source's spelling.
    "Tunnel Car Fire",
    "Tunnel Fire",
    "Vault Fire (Electrical)",
    "WAFA - Automatic Fire Alarm",
}
OTHER = {
    "1RED 1 Unit",
    "1YELLOW 1 Unit",
    "2RED - 1 + 1",
    "3RED - 1 +1 + 1",
    "4RED - 2 + 1 + 1",
    "4RED - 2 + 1 + 1 Water",
    "AFAH - Auto Alarm Hazmat",
    "ANTIB - Antibiotic Delivery",
    "Activated CO Detector",
    "Aircraft Standby",
    "Automatic Hazmat Alarm",
    "EVENT - Special Event",
    "Electrical Problem",
    "Energy Advised",
    "Energy Response",
    "Engine Code Red",
    "Engine Code Yellow",
    "Explosion Major",
    "Explosion Minor",
    "FIREWATCH",
    "Fast Back Up",
    "Fuel Spill",
    "Furnace Problem",
    "HAZADV - Hazmat Advised",
    "HazMat MCI",
    "HazMat Reduced",
    "Hazardous Decon",
    "Hazardous Mat- Spill-Leak",
    "Hazmat Radiation",
    "Help the Fire Fighter",
    "Investigate Out Of Service",
    "LINK - Link Control Center",
    "Ladder Code Red",
    "Ladder Code Yellow",
    "Law Enforcement Standby",
    "MVI - Motor Vehicle Incident",
    "MVI Freeway",
    "MVI Freeway Medic",
    "MVI Medic",
    "Marine Service Response",
    "Mayday Incident",
    "Multiple Casualty Incident",
    "Multiple Casualty Incident Maj",
    "Mutual Aid  Basic Life",
    "Mutual Aid- Adv. Life",
    "Mutual Aid- Aid",
    "Mutual Aid- Air",
    "Mutual Aid- Engine",
    "Mutual Aid- Hazmat",
    "Mutual Aid- Ladder",
    "Mutual Aid- Marine",
    "Mutual Aid- Medic",
    "Mutual Aid- Strike Eng.",
    "Mutual Aid- Strike Team Lad",
    "Mutual Aid- Task Force",
    "Mutual Aid- Tech Res",
    "Natural Gas Leak",
    "Natural Gas Leak Major",
    "Natural Gas Odor",
    "Primary Incident",
    "RMC Chief",
    "Reduce Resp Opposite Tunnel",
    "Referral To Agency",
    "Rescue Confined Space",
    "Rescue Elevator",
    "Rescue Extrication",
    "Rescue Heavy Major",
    "Rescue Ice",
    "Rescue Lock In/Out",
    "Rescue Rope",
    "Rescue Standby",
    "Rescue Trench",
    "Scenes Of Violence 14",
    "Scenes Of Violence 7",
    "Scenes Of Violence Aid",
    "Scenes Of Violence MCI",
    "Scenes Of Violence Major",
    "Spill- Non-Hazmat",
    "Tank Farm",
    "Train Derailment wFireHzmt",
    "Tunnel Full Response",
    "Tunnel Haz",
    "Tunnel MVI",
    "Tunnel North Ops Bldg",
    "Tunnel Rescue Extrication",
    "Tunnel Rescue Standby",
    "Tunnel Standby",
    "Unk Odor",
    "Vault Advised",
    "Vessel Sinking On Shore",
    "Vessel Sinking On Water",
    "Water Job Major",
    "Water Job Minor",
    "Water Rescue Response",
    "Water Rescue Response Major",
    "Water Rescue Standby",
    "Wires Down",
}
TESTS = {"TEST - MIS TEST", "Testing Only"}

# (week, neighborhood, group) -> calls
Totals = Counter[tuple[date, str, str]]


def group(call_type: str | None) -> str:
    if call_type in MEDICAL:
        return "medical"
    if call_type in FIRE:
        return "fire"
    return "other"


def run(fetch: Fetch = fetch_json) -> int:
    """Refresh the stored totals and return how many calls they count."""
    with connect() as conn:
        conn.execute(
            """
            INSERT INTO dataset (key, name, publisher, source_url)
            VALUES (%s, 'Seattle Real Time Fire 911 Calls',
                    'Seattle Fire Department',
                    'https://data.seattle.gov/d/kzjm-xkqj')
            ON CONFLICT (key) DO UPDATE SET
                name = excluded.name,
                publisher = excluded.publisher,
                source_url = excluded.source_url
            """,
            [KEY],
        )

    with refresh(KEY) as r:
        _prepare_neighborhoods(r.conn)
        updated = datetime.fromtimestamp(fetch(METADATA_URL)["rowsUpdatedAt"], UTC)
        # Only whole weeks, Monday to Sunday, that ended before the last update.
        end = _monday(updated.astimezone(PACIFIC).date())
        start = end - timedelta(weeks=WEEKS)
        where = f"datetime >= '{start}' AND datetime < '{end}'"
        expected = _count(fetch, where)

        totals: Totals = Counter()
        unknown: set[str] = set()
        read = 0
        for offset in range(0, expected, PAGE_SIZE):
            page = fetch(
                _url(
                    {
                        "$select": COLUMNS,
                        "$where": where,
                        "$order": "incident_number",
                        "$limit": PAGE_SIZE,
                        "$offset": offset,
                    }
                )
            )
            read += len(page)
            calls = [row for row in page if row.get("type") not in TESTS]
            unknown |= {row.get("type") or "(blank)" for row in calls} - (
                MEDICAL | FIRE | OTHER
            )
            totals += _add_up(r.conn, calls)
            print(f"Read {read} of {expected} calls.", flush=True)

        # Finished weeks rarely change, so a different count means that pages may
        # have skipped or repeated calls.
        if read != expected or _count(fetch, where) != expected:
            raise ValueError("the source changed while it was being read")
        counted = totals.total()
        if counted < _stored_calls(r.conn) / 2:
            raise ValueError(f"the source shrank to {counted} calls")
        weeks_with_calls = {week for week, _, _ in totals}
        if len(weeks_with_calls) != WEEKS:
            raise ValueError(
                f"{WEEKS - len(weeks_with_calls)} of {WEEKS} weeks have no calls"
            )
        if unknown:
            print(f"New call types, counted as other: {', '.join(sorted(unknown))}")

        r.save(_records(totals))
        r.delete_unseen()
        r.source_updated_at = updated
        r.covers_from, r.covers_to = _midnight(start), _midnight(end)
    return counted


def _prepare_neighborhoods(conn: psycopg.Connection) -> None:
    conn.execute(
        """
        CREATE TEMP TABLE neighborhood ON COMMIT DROP AS
        -- Small pieces are much faster to compare with.
        SELECT source_id AS name,
               ST_Subdivide(ST_GeomFromGeoJSON(attributes -> 'boundary'), 128) AS area
        FROM source_record WHERE dataset_key = 'neighborhoods'
        """
    )
    conn.execute("CREATE INDEX ON neighborhood USING gist (area)")
    conn.execute("ANALYZE neighborhood")
    if not conn.execute("SELECT EXISTS (SELECT FROM neighborhood)").fetchone()[0]:
        raise ValueError("load the neighborhoods first: ingest.neighborhoods")


def _add_up(conn: psycopg.Connection, calls: list[dict[str, Any]]) -> Totals:
    """Count calls by week, neighborhood and group."""
    rows = conn.execute(
        """
        SELECT week, coalesce(name, %s), call_group, count(*)
        FROM unnest(%s::date[], %s::text[], %s::float8[], %s::float8[])
            AS call (week, call_group, longitude, latitude)
        LEFT JOIN LATERAL (
            -- A point on a shared border counts once.
            SELECT name FROM neighborhood
            WHERE ST_Intersects(
                area, ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)
            )
            ORDER BY name LIMIT 1
        ) AS place ON true
        GROUP BY 1, 2, 3
        """,
        [
            NO_NEIGHBORHOOD,
            [_monday(date.fromisoformat(call["datetime"][:10])) for call in calls],
            [group(call.get("type")) for call in calls],
            [call.get("longitude") for call in calls],
            [call.get("latitude") for call in calls],
        ],
    )
    return Counter({(week, name, kind): n for week, name, kind, n in rows})


def _records(totals: Totals) -> list[Record]:
    """One record per neighborhood and week that had calls."""
    places = sorted({(week, name) for week, name, _ in totals})
    return [
        Record(
            source_id=f"{week} {name}".strip(),
            occurred_at=_midnight(week),
            attributes={"neighborhood": name}
            | {kind: totals[week, name, kind] for kind in ("medical", "fire", "other")},
        )
        for week, name in places
    ]


def _stored_calls(conn: psycopg.Connection) -> int:
    return conn.execute(
        """
        SELECT coalesce(sum((attributes ->> 'medical')::int
                            + (attributes ->> 'fire')::int
                            + (attributes ->> 'other')::int), 0)
        FROM source_record WHERE dataset_key = %s
        """,
        [KEY],
    ).fetchone()[0]


def _monday(day: date) -> date:
    return day - timedelta(days=day.weekday())


def _midnight(day: date) -> datetime:
    return datetime.combine(day, time(), PACIFIC)


def _count(fetch: Fetch, where: str) -> int:
    query = {"$select": "count(*) as n", "$where": where}
    return int(fetch(_url(query))[0]["n"])


def _url(params: dict[str, Any]) -> str:
    return f"{ROWS_URL}?{urlencode(params)}"


if __name__ == "__main__":
    print(f"Counted {run()} calls. Only weekly neighborhood totals were saved.")
