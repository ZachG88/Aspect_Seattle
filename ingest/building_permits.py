"""Seattle Building Permits: python -m ingest.building_permits

Every refresh reads the whole dataset, because a permit's status and dates
can change long after it first appears.
"""

from datetime import UTC, datetime
from typing import Any
from urllib.parse import urlencode
from zoneinfo import ZoneInfo

from db import connect
from ingest.change_ranges import save_change_ranges
from ingest.neighborhoods import save_counts
from ingest.refresh import Record, refresh
from ingest.source import Fetch, fetch_json

KEY = "building_permits"
METADATA_URL = "https://data.seattle.gov/api/views/76t5-zqzr.json"
ROWS_URL = "https://data.seattle.gov/resource/76t5-zqzr.json"
PAGE_SIZE = 50_000

# The API gives dates without a time zone; docs/data-sources.md explains why we
# read them as Pacific time.
PACIFIC = ZoneInfo("America/Los_Angeles")

# Yearly counts are low before 2006, so earlier years are not complete.
COVERS_FROM = datetime(2006, 1, 1, tzinfo=PACIFIC)

TEXT_COLUMNS = [
    "permitclass",
    "permitclassmapped",
    "permittypemapped",
    "permittypedesc",
    "statuscurrent",
    "originaladdress1",
]
DATE_COLUMNS = ["applieddate", "completeddate"]
# contractorcompanyname and description are left out on purpose: they can hold
# people's names, and descriptions also phone numbers.
COLUMNS = [
    "permitnum",
    "issueddate",
    "latitude",
    "longitude",
    "link",
    *TEXT_COLUMNS,
    *DATE_COLUMNS,
]


def to_record(row: dict[str, Any]) -> Record:
    """Convert one source row. The API leaves out columns that are empty."""
    issued = row.get("issueddate")
    latitude, longitude = row.get("latitude"), row.get("longitude")
    attributes = {name: row[name] for name in TEXT_COLUMNS if name in row}
    attributes |= {name: row[name][:10] for name in DATE_COLUMNS if name in row}
    if "link" in row:
        attributes["link"] = row["link"]["url"]
    return Record(
        source_id=row["permitnum"],
        occurred_at=datetime.fromisoformat(issued).replace(tzinfo=PACIFIC)
        if issued
        else None,
        longitude=None if longitude is None else float(longitude),
        latitude=None if latitude is None else float(latitude),
        attributes=attributes,
    )


def run(fetch: Fetch = fetch_json) -> int:
    """Refresh the stored permits and return how many the source has."""
    with connect() as conn:
        conn.execute(
            """
            INSERT INTO dataset (key, name, publisher, source_url)
            VALUES (%s, 'Building Permits',
                    'Seattle Department of Construction & Inspections',
                    'https://data.seattle.gov/d/76t5-zqzr')
            ON CONFLICT (key) DO UPDATE SET
                name = excluded.name,
                publisher = excluded.publisher,
                source_url = excluded.source_url
            """,
            [KEY],
        )

    with refresh(KEY) as r:
        updated = fetch(METADATA_URL)["rowsUpdatedAt"]
        expected = int(fetch(_url({"$select": "count(*) as n"}))[0]["n"])
        if expected == 0:
            raise ValueError("the source returned no permits")
        if expected < r.count() / 2:
            raise ValueError(f"the source shrank to {expected} permits")

        for offset in range(0, expected, PAGE_SIZE):
            page = fetch(
                _url(
                    {
                        "$select": ",".join(COLUMNS),
                        "$order": "permitnum",
                        "$limit": PAGE_SIZE,
                        "$offset": offset,
                    }
                )
            )
            r.save(to_record(row) for row in page)
            print(f"Read {r.records_saved} of {expected} permits.", flush=True)

        # Pages read either side of a source update may skip or repeat rows.
        if fetch(METADATA_URL)["rowsUpdatedAt"] != updated:
            raise ValueError("the source changed while it was being read")
        r.delete_unseen()
        stored = r.count()
        if stored != expected:
            raise ValueError(f"expected {expected} permits but read {stored}")

        r.source_updated_at = datetime.fromtimestamp(updated, UTC)
        # The evening update does not include permits issued that same day, so
        # the data is complete up to the start of that day.
        r.covers_from = COVERS_FROM
        r.covers_to = r.source_updated_at.astimezone(PACIFIC).replace(
            hour=0, minute=0, second=0, microsecond=0
        )
        save_change_ranges(r)
        save_counts(r.conn, KEY, r.covers_from, r.covers_to)
    return stored


def _url(params: dict[str, Any]) -> str:
    return f"{ROWS_URL}?{urlencode(params)}"


if __name__ == "__main__":
    print(f"Saved {run()} building permits.")
