"""Seattle's Community Reporting Areas: python -m ingest.neighborhoods

These 53 neighborhoods cover the whole city without overlapping, and follow
census tracts so they rarely change. Fire and medical calls are counted by
neighborhood, never by distance from an address: with movable circles, two
searches a few steps apart could single out one call.
"""

import json
from collections import defaultdict
from datetime import UTC, datetime
from typing import Any
from urllib.parse import urlencode

from db import connect
from ingest.refresh import Record, refresh
from ingest.source import Fetch, fetch_json

KEY = "neighborhoods"
LAYER_URL = (
    "https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services"
    "/CITYPLAN_CRA/FeatureServer/43"
)
NEIGHBORHOODS = 53


def run(fetch: Fetch = fetch_json) -> int:
    """Refresh the stored boundaries and return how many neighborhoods there are."""
    with connect() as conn:
        conn.execute(
            """
            INSERT INTO dataset (key, name, publisher, source_url, attribution)
            VALUES (%s, 'Community Reporting Areas', 'City of Seattle',
                    'https://data-seattlecitygis.opendata.arcgis.com/datasets/'
                    '23e2cd44d0b248c5ba6115eaee6df9cf',
                    'City of Seattle, Office of Planning and Community Development')
            ON CONFLICT (key) DO UPDATE SET
                name = excluded.name,
                publisher = excluded.publisher,
                source_url = excluded.source_url,
                attribution = excluded.attribution
            """,
            [KEY],
        )

    with refresh(KEY) as r:
        updated = fetch(f"{LAYER_URL}?f=json")["editingInfo"]["dataLastEditDate"]
        query = urlencode(
            {"where": "1=1", "outFields": "GEN_ALIAS", "outSR": 4326, "f": "geojson"}
        )
        # A neighborhood has one shape for its land and may have one for its water.
        shapes = defaultdict(list)
        for feature in fetch(f"{LAYER_URL}/query?{query}")["features"]:
            shapes[feature["properties"]["GEN_ALIAS"]].append(feature["geometry"])
        if len(shapes) != NEIGHBORHOODS:
            raise ValueError(
                f"expected {NEIGHBORHOODS} neighborhoods but read {len(shapes)}"
            )

        r.save(
            Record(name, attributes={"boundary": _joined(r.conn, parts)})
            for name, parts in shapes.items()
        )
        r.delete_unseen()
        r.source_updated_at = r.covers_from = r.covers_to = datetime.fromtimestamp(
            updated / 1000, UTC
        )
    print(f"Read {len(shapes)} neighborhoods.", flush=True)
    return len(shapes)


def _joined(conn: Any, parts: list[dict[str, Any]]) -> dict[str, Any]:
    (shape,) = conn.execute(
        """
        SELECT ST_AsGeoJSON(ST_Union(ST_MakeValid(ST_GeomFromGeoJSON(part))), 6)
        FROM unnest(%s::text[]) AS part
        """,
        [[json.dumps(part) for part in parts]],
    ).fetchone()
    return json.loads(shape)


if __name__ == "__main__":
    print(f"Saved {run()} neighborhoods.")
