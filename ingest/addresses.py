"""Seattle addresses, used to find a typed address: python -m ingest.addresses

Every refresh reads the whole list and keeps the addresses inside the city
limits. The list also covers nearby cities, and its own city column is the
postal city, which is "Seattle" for some places outside the limits.
"""

import json
import re
from datetime import UTC, datetime
from typing import Any
from urllib.parse import urlencode

import psycopg

from db import connect
from ingest.refresh import Record, refresh
from ingest.source import Fetch, fetch_json

KEY = "addresses"
SERVICES = "https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services"
LIST_URL = f"{SERVICES}/Active_Addresses_%28MAF%29NEW/FeatureServer/0"
# The council districts cover the whole city. This version includes the water,
# where there are piers and houseboats. The city's "limits" file is only lines.
DISTRICTS_URL = (
    f"{SERVICES}/Seattle_City_Council_Districts_including_Water/FeatureServer/1"
)
DISTRICTS = 7
PAGE_SIZE = 2000  # The most the source returns at once.
PROGRESS_EVERY = 50_000


# How many addresses stand for the whole city in comparisons.
SAMPLE_SIZE = 2000


def to_record(feature: dict[str, Any]) -> Record:
    row, point = feature["attributes"], feature["geometry"]
    address = " ".join(row["MAF_ADDRESS"].split())
    return Record(
        source_id=str(row["MAF_ID"]),
        longitude=point["x"],
        latitude=point["y"],
        attributes={
            "address": address,
            # Without a letter, so "158" also finds "158B".
            "number": re.match(r"\d*", address)[0],
            "zip": row["ZIP"],
        },
    )


def run(fetch: Fetch = fetch_json) -> int:
    """Refresh the stored addresses and return how many are in the city."""
    with connect() as conn:
        conn.execute(
            """
            INSERT INTO dataset (key, name, publisher, source_url, attribution)
            VALUES (%s, 'Active Addresses (MAF)', 'City of Seattle',
                    'https://data.seattle.gov/d/e96i-whw5',
                    'City of Seattle, Enterprise Data')
            ON CONFLICT (key) DO UPDATE SET
                name = excluded.name,
                publisher = excluded.publisher,
                source_url = excluded.source_url,
                attribution = excluded.attribution
            """,
            [KEY],
        )

    with refresh(KEY) as r:
        before = r.count()
        updated = _last_edit(fetch)
        expected = fetch(_query(LIST_URL, returnCountOnly="true"))["count"]
        if expected == 0:
            raise ValueError("the source returned no addresses")
        districts = fetch(_query(DISTRICTS_URL, f="geojson"))["features"]
        if len(districts) != DISTRICTS:
            raise ValueError(
                f"expected {DISTRICTS} council districts but read {len(districts)}"
            )

        for offset in range(0, expected, PAGE_SIZE):
            page = fetch(
                _query(
                    LIST_URL,
                    outFields="MAF_ID,MAF_ADDRESS,ZIP",
                    orderByFields="OBJECTID",
                    resultOffset=offset,
                    resultRecordCount=PAGE_SIZE,
                )
            )
            r.save(to_record(feature) for feature in page["features"])
            if r.records_saved % PROGRESS_EVERY == 0 or r.records_saved == expected:
                print(f"Read {r.records_saved} of {expected} addresses.", flush=True)

        # Pages read either side of a source update may skip or repeat rows.
        if _last_edit(fetch) != updated:
            raise ValueError("the source changed while it was being read")
        r.delete_unseen()
        read = r.count()
        if read != expected:
            raise ValueError(f"expected {expected} addresses but read {read}")

        r.conn.execute(
            """
            WITH city AS MATERIALIZED (
                -- Small pieces are much faster to compare with.
                SELECT ST_Subdivide(ST_GeomFromGeoJSON(shape), 128) AS area
                FROM unnest(%s::text[]) AS shape
            )
            DELETE FROM source_record
            WHERE dataset_key = %s AND NOT EXISTS (
                SELECT FROM city WHERE ST_Intersects(area, location::geometry)
            )
            """,
            [[json.dumps(d["geometry"]) for d in districts], KEY],
        )
        stored = r.count()
        if stored == 0 or stored < before / 2:
            raise ValueError(f"only {stored} addresses are inside the city limits")

        r.records_saved = stored
        # The list shows addresses as they were at one moment.
        r.source_updated_at = r.covers_from = r.covers_to = datetime.fromtimestamp(
            updated / 1000, UTC
        )
    return stored


def sample_addresses(
    conn: psycopg.Connection, size: int
) -> list[tuple[str, float, float]]:
    """The ID, longitude and latitude of the same addresses every time."""
    return conn.execute(
        """
        SELECT source_id, ST_X(location::geometry), ST_Y(location::geometry)
        FROM source_record WHERE dataset_key = 'addresses'
        ORDER BY md5(source_id) LIMIT %s
        """,
        [size],
    ).fetchall()


def _last_edit(fetch: Fetch) -> int:
    return fetch(f"{LIST_URL}?f=json")["editingInfo"]["dataLastEditDate"]


def _query(url: str, **params: Any) -> str:
    query = {"where": "1=1", "outSR": 4326, "f": "json"} | params
    return f"{url}/query?{urlencode(query)}"


if __name__ == "__main__":
    print(f"Saved {run()} addresses inside the city limits.")
