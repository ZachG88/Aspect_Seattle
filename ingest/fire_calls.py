"""Seattle Real Time Fire 911 Calls: python -m ingest.fire_calls

The source lists exact addresses beside medical call types. The site shows only
totals, so we store just what counting needs: each call's number, time, point
and broad group. The address and the exact type are not stored.
"""

from datetime import UTC, date, datetime, time, timedelta
from typing import Any
from urllib.parse import urlencode
from zoneinfo import ZoneInfo

from db import connect
from ingest.change_ranges import save_change_ranges
from ingest.neighborhoods import save_counts
from ingest.refresh import Record, refresh
from ingest.source import Fetch, fetch_json

KEY = "fire_calls"
METADATA_URL = "https://data.seattle.gov/api/views/kzjm-xkqj.json"
ROWS_URL = "https://data.seattle.gov/resource/kzjm-xkqj.json"
PAGE_SIZE = 50_000
COLUMNS = "incident_number,datetime,type,latitude,longitude"

# The API gives dates without a time zone; docs/data-sources.md explains why we
# read them as Pacific time.
PACIFIC = ZoneInfo("America/Los_Angeles")

# A year is compared with the five years before it, so older calls are not kept.
YEARS = 6

# A few calls of a new type count as other. More than this share of the last 30
# days suggests that a common type was renamed, which would skew the groups.
NEW_TYPE_LIMIT = 0.01

# The city publishes no list of call types, so these groups go by what each name
# says. Every type seen since January 2020 is listed.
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
    "Aircraft Crash",
    "Aircraft Standby",
    "Automatic Hazmat Alarm",
    "EVENT - Special Event",
    "Chempack Engine",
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
    "Water Rescue Recon Response",
    "Water Rescue Response",
    "Water Rescue Response Major",
    "Water Rescue Standby",
    "Wires Down",
}
TESTS = {"TEST - MIS TEST", "Testing Only"}
KNOWN = MEDICAL | FIRE | OTHER


def group(call_type: str | None) -> str:
    if call_type in MEDICAL:
        return "medical"
    if call_type in FIRE:
        return "fire"
    return "other"


def to_record(row: dict[str, Any]) -> Record:
    """Convert one source row. The API leaves out columns that are empty."""
    latitude, longitude = row.get("latitude"), row.get("longitude")
    return Record(
        source_id=row["incident_number"],
        occurred_at=datetime.fromisoformat(row["datetime"]).replace(tzinfo=PACIFIC),
        longitude=None if longitude is None else float(longitude),
        latitude=None if latitude is None else float(latitude),
        attributes={"group": group(row.get("type"))},
    )


def run(fetch: Fetch = fetch_json) -> int:
    """Refresh the stored calls and return how many there are."""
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
        before = r.count()
        updated = datetime.fromtimestamp(fetch(METADATA_URL)["rowsUpdatedAt"], UTC)
        # The source changes every few minutes, so read only days that are over.
        # The hour lets the last calls before midnight arrive.
        end = (updated - timedelta(hours=1)).astimezone(PACIFIC).date()
        start = date(end.year - YEARS, 1, 1)
        where = f"datetime >= '{start}' AND datetime < '{end}'"
        expected = _count(fetch, where)

        read = 0
        tests = 0
        days: set[str] = set()
        unknown: set[str] = set()
        recent = recent_unknown = 0
        recent_start = str(end - timedelta(days=30))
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
            calls = [row for row in page if row.get("type") not in TESTS]
            r.save(to_record(row) for row in calls)
            read += len(page)
            tests += len(page) - len(calls)
            days |= {row["datetime"][:10] for row in calls}
            for row in calls:
                is_unknown = row.get("type") not in KNOWN
                if is_unknown:
                    unknown.add(row.get("type") or "(blank)")
                if row["datetime"] >= recent_start:
                    recent += 1
                    recent_unknown += is_unknown
            print(f"Read {read} of {expected} calls.", flush=True)

        # Pages read either side of a source change may skip or repeat rows.
        if _count(fetch, where) != expected:
            raise ValueError("the source changed while it was being read")
        r.delete_unseen()
        stored = r.count()
        if stored != expected - tests:
            raise ValueError(f"expected {expected - tests} calls but read {stored}")
        if stored < before / 2:
            raise ValueError(f"the source shrank to {stored} calls")
        missing = (end - start).days - len(days)
        if missing:
            raise ValueError(f"{missing} days have no calls")
        names = ", ".join(sorted(unknown))
        if recent_unknown > recent * NEW_TYPE_LIMIT:
            raise ValueError(f"too many calls of new types, so add them: {names}")
        if unknown:
            print(f"New call types, counted as other: {names}")

        r.source_updated_at = updated
        r.covers_from = datetime.combine(start, time(), PACIFIC)
        r.covers_to = datetime.combine(end, time(), PACIFIC)
        save_change_ranges(r)
        save_counts(r.conn, KEY, r.covers_from, r.covers_to)
    return stored


def _count(fetch: Fetch, where: str) -> int:
    query = {"$select": "count(*) as n", "$where": where}
    return int(fetch(_url(query))[0]["n"])


def _url(params: dict[str, Any]) -> str:
    return f"{ROWS_URL}?{urlencode(params)}"


if __name__ == "__main__":
    print(f"Saved {run()} fire and medical calls.")
