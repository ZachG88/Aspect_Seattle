"""Seattle neighborhoods and their figures: python -m ingest.neighborhoods

The outlines rarely change. Each dataset's own refresh calls the functions below
to measure its figures, so they always match its dates. Loading the outlines
measures every dataset that is already loaded.
"""

import json
import sys
from collections import Counter
from datetime import UTC, datetime
from urllib.parse import urlencode

import psycopg

from api.changes import LAYERS, PERIOD_DAYS
from api.comparison import bounds, covered_periods
from db import connect
from db.transit import MEASURES_SQL
from ingest.refresh import refresh
from ingest.source import Fetch, fetch_json

KEY = "neighborhoods"
# Medians cannot be added up from stored counts, so each sale has its own
# neighborhood instead.
HOME_SALES = "home_sales"
URL = (
    "https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services"
    "/nma_nhoods_sub/FeatureServer/0"
)
NEIGHBORHOODS = 94

# Bends smaller than about this are left out of the outlines for drawing.
MAP_METERS = 10
# Neighbors whose borders are this close share one.
GAP_METERS = 1
# UTM zone 10 north, whose units are meters.
METRIC = 32610

# A record this close outside an outline counts in the nearest neighborhood. The
# outlines miss some streets along the shore.
EDGE_METERS = 25

# Addresses that stand for each neighborhood's transit.
TRANSIT_ADDRESSES = 15


def run(fetch: Fetch = fetch_json) -> int:
    """Refresh the outlines and every figure, and return how many outlines."""
    with connect() as conn:
        conn.execute(
            """
            INSERT INTO dataset (key, name, publisher, source_url, attribution)
            VALUES (%s, 'Neighborhood Map Atlas Neighborhoods',
                    'City of Seattle, Office of Planning and Community Development',
                    'https://data-seattlecitygis.opendata.arcgis.com/datasets'
                    '/b4a142f592e94d39a3bf787f3c112c1d',
                    NULL)
            ON CONFLICT (key) DO UPDATE SET
                name = excluded.name,
                publisher = excluded.publisher,
                source_url = excluded.source_url,
                attribution = excluded.attribution
            """,
            [KEY],
        )

    with refresh(KEY) as r:
        updated = fetch(f"{URL}?f=json")["editingInfo"]["dataLastEditDate"]
        query = {
            "where": "1=1",
            "outFields": "L_HOOD,S_HOOD,S_HOOD_ALT_NAMES",
            "outSR": 4326,
            "f": "geojson",
        }
        features = fetch(f"{URL}/query?{urlencode(query)}")["features"]
        names = {feature["properties"]["S_HOOD"] for feature in features}
        if len(features) != NEIGHBORHOODS or len(names) != NEIGHBORHOODS:
            raise ValueError(
                f"expected {NEIGHBORHOODS} neighborhoods but read {len(features)}"
                f" with {len(names)} names"
            )
        save_outlines(r.conn, features)
        r.records_saved = len(features)
        # The outlines are as they were at one moment.
        r.source_updated_at = r.covers_from = r.covers_to = datetime.fromtimestamp(
            updated / 1000, UTC
        )

        for key in LAYERS:
            print(f"Counting {key} in each neighborhood.", flush=True)
            lock(r.conn, key)
            covered = _coverage(r.conn, key)
            if covered is None:
                print(f"Skipped {key}, which is not loaded yet.", file=sys.stderr)
            else:
                save_counts(r.conn, key, *covered)
        print("Measuring transit in each neighborhood.", flush=True)
        lock(r.conn, "transit")
        if _coverage(r.conn, "transit") is None:
            print("Skipped transit, which is not loaded yet.", file=sys.stderr)
        else:
            save_transit(r.conn)
        save_neighborhood_of_each(r.conn, HOME_SALES)
    return len(features)


def save_outlines(conn: psycopg.Connection, features: list[dict]) -> None:
    """Replace the outlines, given as GeoJSON features from the city."""
    rows = [
        (
            (place := feature["properties"])["S_HOOD"],
            place["L_HOOD"],
            [
                name.strip()
                for name in (place["S_HOOD_ALT_NAMES"] or "").split(",")
                if name.strip()
            ],
            json.dumps(feature["geometry"]),
        )
        for feature in features
    ]
    names, districts, others, shapes = zip(*rows, strict=True)
    conn.execute("DELETE FROM neighborhood WHERE name <> ALL (%s)", [list(names)])
    conn.execute(
        f"""
        WITH published AS (
            SELECT
                name, district, others,
                ST_SetSRID(ST_GeomFromGeoJSON(shape), 4326) AS outline
            FROM unnest(%s::text[], %s::text[], %s::jsonb[], %s::text[])
                AS place (name, district, others, shape)
        ), clean AS (
            -- Some shared borders differ slightly, which would leave wider gaps
            -- once each side is simplified.
            SELECT *, ST_CoverageClean(
                ST_Transform(outline, {METRIC}), {GAP_METERS}
            ) OVER () AS shared
            FROM published
        ), simple AS (
            SELECT *, ST_CoverageSimplify(shared, {MAP_METERS}) OVER () AS fewer
            FROM clean
        )
        INSERT INTO neighborhood AS old
            (name, district, other_names, square_miles, outline, map_outline)
        SELECT
            name, district, ARRAY(SELECT jsonb_array_elements_text(others)),
            ST_Area(outline::geography) / 1609.344 ^ 2,
            ST_Multi(outline)::geography,
            ST_Multi(ST_Transform(ST_SetSRID(fewer, {METRIC}), 4326))::geography
        FROM simple
        ON CONFLICT (name) DO UPDATE SET
            district = excluded.district,
            other_names = excluded.other_names,
            square_miles = excluded.square_miles,
            outline = excluded.outline,
            map_outline = excluded.map_outline
        """,
        [
            list(names),
            list(districts),
            [json.dumps(other) for other in others],
            list(shapes),
        ],
    )


def save_counts(
    conn: psycopg.Connection, key: str, covers_from: datetime, covers_to: datetime
) -> None:
    """Replace a dataset's counts for every neighborhood, period and past year."""
    lock(conn, key)
    conn.execute("DELETE FROM neighborhood_count WHERE dataset_key = %s", [key])
    if not _outlines_loaded(conn):
        return
    periods = [
        (days, years_ago, bounds(key, period))
        for days in PERIOD_DAYS
        for years_ago, period in enumerate(
            covered_periods(covers_from, covers_to, days)
        )
    ]
    _split_outlines(conn)
    rows = conn.execute(
        f"""
        WITH spot AS MATERIALIZED (
            SELECT
                location::geometry AS point, n, {LAYERS[key].kind_sql} AS kind,
                count(*) AS records
            FROM source_record
            JOIN unnest(%s::timestamptz[], %s::timestamptz[])
                WITH ORDINALITY AS period (first_moment, end_moment, n)
              ON occurred_at >= first_moment AND occurred_at < end_moment
            WHERE dataset_key = %s AND location IS NOT NULL
            GROUP BY 1, 2, 3
        ), place AS MATERIALIZED (
            SELECT point, coalesce(
                ({_neighborhood_of("point")}), ({_neighborhood_near("point")})
            ) AS name
            FROM (SELECT DISTINCT point FROM spot) AS points
        )
        SELECT name, n, kind, sum(records)::int
        FROM spot JOIN place USING (point)
        WHERE name IS NOT NULL
        GROUP BY 1, 2, 3
        """,
        [
            [limits["start"] for *_, limits in periods],
            [limits["end"] for *_, limits in periods],
            key,
        ],
    )
    counts: Counter[tuple[str, int, int, str]] = Counter()
    for name, n, kind, records in rows:
        days, years_ago, _ = periods[n - 1]
        counts[name, days, years_ago, LAYERS[key].kinds[kind]] += records
    with conn.cursor().copy(
        "COPY neighborhood_count"
        " (dataset_key, neighborhood, days, years_ago, kind, records) FROM STDIN"
    ) as copy:
        for place, records in counts.items():
            copy.write_row((key, *place, records))


def save_neighborhood_of_each(conn: psycopg.Connection, key: str) -> bool:
    """Write each record's neighborhood on it, or null if it is in none.

    Returns False if no neighborhoods are loaded.
    """
    lock(conn, key)
    if not conn.execute("SELECT 1 FROM neighborhood LIMIT 1").fetchone():
        return False
    _split_outlines(conn)
    point = "location::geometry"
    conn.execute(
        f"""
        UPDATE source_record
        SET attributes = attributes || jsonb_build_object('neighborhood', coalesce(
            ({_neighborhood_of(point)}), ({_neighborhood_near(point)})
        ))
        WHERE dataset_key = %s
        """,
        [key],
    )
    return True


def save_transit(conn: psycopg.Connection) -> None:
    """Measure transit near the same few addresses in each neighborhood."""
    lock(conn, "transit")
    conn.execute("DELETE FROM neighborhood_transit")
    if not _outlines_loaded(conn):
        return
    _split_outlines(conn)
    addresses = conn.execute(
        f"""
        SELECT name, longitude, latitude
        FROM (
            SELECT
                name, ST_X(point) AS longitude, ST_Y(point) AS latitude,
                row_number() OVER (PARTITION BY name ORDER BY md5(source_id)) AS n
            FROM (
                SELECT source_id, point, ({_neighborhood_of("point")}) AS name
                FROM (
                    SELECT source_id, location::geometry AS point
                    FROM source_record WHERE dataset_key = 'addresses'
                ) AS address
            ) AS placed
            WHERE name IS NOT NULL
        ) AS numbered
        WHERE n <= %s
        """,
        [TRANSIT_ADDRESSES],
    ).fetchall()
    conn.execute(
        "CREATE TEMP TABLE near_address (name text, weekday int, weekday_evening int,"
        " saturday int, sunday int, frequent_routes int) ON COMMIT DROP"
    )
    for name, longitude, latitude in addresses:
        conn.execute(
            f"INSERT INTO near_address SELECT %(name)s, m.* FROM ({MEASURES_SQL}) AS m",
            {"name": name, "longitude": longitude, "latitude": latitude},
        )
    # Each address's own weekend average comes first, as in the citywide figure.
    conn.execute(
        """
        INSERT INTO neighborhood_transit
        SELECT
            name,
            percentile_disc(0.5) WITHIN GROUP (ORDER BY weekday),
            percentile_disc(0.5) WITHIN GROUP (ORDER BY weekday_evening),
            percentile_disc(0.5) WITHIN GROUP (ORDER BY (saturday + sunday) / 2.0),
            percentile_disc(0.5) WITHIN GROUP (ORDER BY frequent_routes),
            count(*)
        FROM near_address GROUP BY name
        """
    )


def _neighborhood_of(point: str) -> str:
    """SQL for the neighborhood at a point. On a shared border, the first name."""
    return (
        f"SELECT name FROM neighborhood_piece WHERE ST_Intersects(area, {point})"
        " ORDER BY name LIMIT 1"
    )


def _neighborhood_near(point: str) -> str:
    """SQL for the nearest neighborhood to a point just outside them all."""
    metric = f"ST_Transform({point}, {METRIC})"
    return (
        "SELECT name FROM neighborhood_piece"
        f" WHERE ST_DWithin(metric_area, {metric}, {EDGE_METERS})"
        f" ORDER BY ST_Distance(metric_area, {metric}), name LIMIT 1"
    )


def _split_outlines(conn: psycopg.Connection) -> None:
    """Cut the outlines into small pieces, which are much faster to compare with."""
    conn.execute("DROP TABLE IF EXISTS pg_temp.neighborhood_piece")
    conn.execute(
        f"""
        CREATE TEMP TABLE neighborhood_piece ON COMMIT DROP AS
        SELECT name, area, ST_Transform(area, {METRIC}) AS metric_area
        FROM (
            SELECT name, ST_Subdivide(outline::geometry, 128) AS area
            FROM neighborhood
        ) AS piece
        """
    )
    conn.execute("CREATE INDEX ON neighborhood_piece USING gist (area)")
    conn.execute("CREATE INDEX ON neighborhood_piece USING gist (metric_area)")
    conn.execute("ANALYZE neighborhood_piece")


def _outlines_loaded(conn: psycopg.Connection) -> bool:
    if conn.execute("SELECT 1 FROM neighborhood LIMIT 1").fetchone():
        return True
    print("Load the neighborhoods to see figures for each one.", file=sys.stderr)
    return False


def _coverage(conn: psycopg.Connection, key: str) -> tuple[datetime, datetime] | None:
    return conn.execute(
        "SELECT covers_from, covers_to FROM dataset_status"
        " WHERE key = %s AND last_updated IS NOT NULL",
        [key],
    ).fetchone()


def lock(conn: psycopg.Connection, key: str) -> None:
    """Wait for any other refresh that is writing this dataset's figures.

    Otherwise a load of the outlines could count records from before a dataset's
    refresh and save them after it. A refresh whose own records are changed here
    must call this before it writes them, or the two can block each other.
    """
    conn.execute(
        "SELECT pg_advisory_xact_lock(hashtext('neighborhood'), hashtext(%s))", [key]
    )


if __name__ == "__main__":
    print(f"Saved {run()} neighborhoods.")
