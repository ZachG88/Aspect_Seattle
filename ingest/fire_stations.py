"""Seattle fire stations: python -m ingest.fire_stations

The city's list rarely changes. docs/data-sources.md describes it.
"""

import re
import sys
from datetime import UTC, datetime
from urllib.parse import urlencode

from db import connect
from ingest.refresh import Record, refresh
from ingest.source import Fetch, fetch_json

KEY = "fire_stations"
URL = (
    "https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services"
    "/Fire_Stations/FeatureServer/0"
)
STATION = re.compile(r"SFD (\d+)")
# Also in the list, but no engine responds from them: the department's
# headquarters and Harborview Medical Center.
NOT_STATIONS = {"SFD HQ", "HMC"}


def run(fetch: Fetch = fetch_json) -> int:
    """Refresh the stations and return how many there are."""
    with connect() as conn:
        conn.execute(
            """
            INSERT INTO dataset (key, name, publisher, source_url, attribution)
            VALUES (%s, 'Fire Stations', 'City of Seattle',
                    'https://data.seattle.gov/dataset/Fire-Stations/jt4j-einu', NULL)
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
        updated = fetch(f"{URL}?f=json")["editingInfo"]["dataLastEditDate"]
        query = {
            "where": "1=1",
            "outFields": "STNID,ADDRESS",
            "outSR": 4326,
            "f": "geojson",
        }
        stations = {}
        for feature in fetch(f"{URL}/query?{urlencode(query)}")["features"]:
            name = feature["properties"]["STNID"]
            if name in NOT_STATIONS:
                continue
            if not (match := STATION.fullmatch(name or "")):
                print(f"Skipped {name}, which is not a station.", file=sys.stderr)
                continue
            longitude, latitude = feature["geometry"]["coordinates"]
            stations[match[1]] = Record(
                match[1],
                longitude=longitude,
                latitude=latitude,
                attributes={"address": feature["properties"]["ADDRESS"]},
            )
        r.save(stations.values())
        r.delete_unseen()
        if not stations or len(stations) < before / 2:
            raise ValueError(f"the list shrank to {len(stations)} stations")
        # The list is as it was when the city last edited it.
        r.source_updated_at = r.covers_from = r.covers_to = datetime.fromtimestamp(
            updated / 1000, UTC
        )
    return len(stations)


if __name__ == "__main__":
    print(f"Saved {run()} fire stations.")
