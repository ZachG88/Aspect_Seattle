"""Seattle Customer Service Requests: python -m ingest.service_requests

Every refresh reads the whole period again, because the city can change a
request's type, location or status long after it was made.
"""

from datetime import UTC, datetime, timedelta
from typing import Any
from urllib.parse import urlencode
from zoneinfo import ZoneInfo

from db import connect
from ingest.change_ranges import save_change_ranges
from ingest.neighborhoods import save_counts
from ingest.refresh import Record, refresh
from ingest.source import Fetch, fetch_json

KEY = "service_requests"
METADATA_URL = "https://data.seattle.gov/api/views/5ngg-rpne.json"
ROWS_URL = "https://data.seattle.gov/resource/5ngg-rpne.json"
PAGE_SIZE = 50_000

# The API gives dates without a time zone; docs/data-sources.md explains why we
# read them as Pacific time.
PACIFIC = ZoneInfo("America/Los_Angeles")

# Every type below can be compared from here on. Abandoned vehicle requests were
# almost absent from April 2020 until a new type replaced the old one in October
# 2021.
COVERS_FROM = datetime(2021, 11, 1, tzinfo=PACIFIC)

# Types about the condition of streets that people could choose for the whole
# period. docs/data-sources.md lists the types left out, and why.
CURRENT_TYPES = [
    "Abandoned Vehicle/72hr Parking Ordinance",
    "Clogged Storm Drain",
    "Damaged Sidewalk",
    "Graffiti",
    "Illegal Dumping / Needles",
    "Overgrown Vegetation",
    "Pothole",
    "Street Sign Maintenance",
    "Streetlight Maintenance",
    "Traffic Signal Maintenance",
]
# Split into the sign and signal types above in May 2023.
RETIRED_TYPES = ["Street Sign and Traffic Signal Maintenance"]

# Every other type used since COVERS_FROM. A name in no list may be a new name for
# a type above, so it stops the refresh until someone adds it to the right list.
LEFT_OUT_TYPES = [
    "ADA Request (Transportation)",
    "Animal Noise",
    "Bicycle Facility Maintenance",
    "Business Related Complaint",
    "Dead Animal",
    "Feedback about the Customer Service Requests Portal",
    "Feedback about the Find It, Fix It mobile app",
    "Found a Pet",
    "General Inquiry - Animal Shelter",
    "General Inquiry - City Light",
    "General Inquiry - Customer Service Bureau",
    "General Inquiry - Police Department",
    "General Inquiry - Public Utilities",
    "General Inquiry - Transportation",
    "Internet/Cable Issue",
    "Lost a Pet",
    "Nightlife Noise Complaint",
    "Nuisance Dogs in a Park",
    "Parking Enforcement",
    "Parks and Recreation Maintenance",
    "Pollution Report Form",
    "Public Garage or Parking Lot Complaint",
    "Public Litter and Recycling Cans",
    "Safe Routes to School",
    "Scooter or Bike Share Issue",
    "Seattle Center",
    "Snow and Ice",
    "Taxi, TNC, or Limousine Complaint or Compliment",
    "Towing Complaint - Public Impound",
    "Towing Impound Complaint",
    "Traffic Calming",
    "Unauthorized Encampment",
    "Vegetation Near Power Lines",
    "Wireless or Small Cell Issue",
]

# The city's guide says these are entered by city staff.
STAFF_METHODS = ["Mass Entry", "PremierOne CSR Mobile Apps"]

# No current type has gone six days without a request since COVERS_FROM, so a
# longer silence means the city has stopped it.
LONGEST_SILENCE = timedelta(days=10)

# location is left out on purpose: it is free text, and some entries hold phone
# numbers, an email address or an apartment number.
COLUMNS = [
    "servicerequestnumber",
    "webintakeservicerequests",
    "createddate",
    "latitude",
    "longitude",
]


def _quoted(values: list[str]) -> str:
    return ",".join(f"'{value}'" for value in values)


SINCE = f"createddate >= '{COVERS_FROM:%Y-%m-%dT%H:%M:%S}'"
WHERE = (
    f"{SINCE}"
    f" AND webintakeservicerequests IN ({_quoted(CURRENT_TYPES + RETIRED_TYPES)})"
    f" AND methodreceivedname NOT IN ({_quoted(STAFF_METHODS)})"
)


def to_record(row: dict[str, Any]) -> Record:
    """Convert one source row. The API leaves out columns that are empty."""
    latitude, longitude = row.get("latitude"), row.get("longitude")
    return Record(
        source_id=row["servicerequestnumber"],
        occurred_at=datetime.fromisoformat(row["createddate"]).replace(tzinfo=PACIFIC),
        longitude=None if longitude is None else float(longitude),
        latitude=None if latitude is None else float(latitude),
        attributes={"type": row["webintakeservicerequests"]},
    )


def run(fetch: Fetch = fetch_json) -> int:
    """Refresh the stored requests and return how many the source has."""
    with connect() as conn:
        conn.execute(
            """
            INSERT INTO dataset (key, name, publisher, source_url)
            VALUES (%s, 'Customer Service Requests',
                    'Seattle Department of Finance and Administrative Services',
                    'https://data.seattle.gov/d/5ngg-rpne')
            ON CONFLICT (key) DO UPDATE SET
                name = excluded.name,
                publisher = excluded.publisher,
                source_url = excluded.source_url
            """,
            [KEY],
        )

    with refresh(KEY) as r:
        updated = fetch(METADATA_URL)["rowsUpdatedAt"]
        types = fetch(
            _url(
                {
                    "$select": "webintakeservicerequests as type",
                    "$where": SINCE,
                    "$group": "type",
                }
            )
        )
        known = {*CURRENT_TYPES, *RETIRED_TYPES, *LEFT_OUT_TYPES}
        # A missing type is unknown too: the API leaves out empty columns.
        unknown = {row.get("type", "(no type)") for row in types} - known
        if unknown:
            raise ValueError(
                f"unknown request types, so check for new names:"
                f" {', '.join(sorted(unknown))}"
            )
        expected = int(
            fetch(_url({"$select": "count(*) as n", "$where": WHERE}))[0]["n"]
        )
        if expected == 0:
            raise ValueError("the source returned no requests")
        if expected < r.count() / 2:
            raise ValueError(f"the source shrank to {expected} requests")

        for offset in range(0, expected, PAGE_SIZE):
            page = fetch(
                _url(
                    {
                        "$select": ",".join(COLUMNS),
                        "$where": WHERE,
                        "$order": "servicerequestnumber",
                        "$limit": PAGE_SIZE,
                        "$offset": offset,
                    }
                )
            )
            r.save(to_record(row) for row in page)
            print(f"Read {r.records_saved} of {expected} requests.", flush=True)

        # Pages read either side of a source update may skip or repeat rows.
        if fetch(METADATA_URL)["rowsUpdatedAt"] != updated:
            raise ValueError("the source changed while it was being read")
        r.delete_unseen()
        stored = r.count()
        if stored != expected:
            raise ValueError(f"expected {expected} requests but read {stored}")

        r.source_updated_at = datetime.fromtimestamp(updated, UTC)
        # The city says the data is current through the day before the update.
        r.covers_from = COVERS_FROM
        r.covers_to = r.source_updated_at.astimezone(PACIFIC).replace(
            hour=0, minute=0, second=0, microsecond=0
        )

        silent = r.conn.execute(
            """
            SELECT type FROM unnest(%s::text[]) AS type
            WHERE NOT EXISTS (
                SELECT FROM source_record
                WHERE dataset_key = %s AND attributes ->> 'type' = type
                  AND occurred_at >= %s
            )
            """,
            [CURRENT_TYPES, KEY, r.covers_to - LONGEST_SILENCE],
        ).fetchall()
        if silent:
            names = ", ".join(name for (name,) in silent)
            raise ValueError(
                f"no recent requests, so check if the city stopped: {names}"
            )
        save_change_ranges(r)
        save_counts(r.conn, KEY, r.covers_from, r.covers_to)
    return stored


def _url(params: dict[str, Any]) -> str:
    return f"{ROWS_URL}?{urlencode(params)}"


if __name__ == "__main__":
    print(f"Saved {run()} service requests.")
