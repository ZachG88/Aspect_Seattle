"""Shops and restaurants near a point, compared with the rest of the city.

docs/data-sources.md says which business licenses count and as what.
"""

from typing import Annotated, Literal

import psycopg
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from api.comparison import (
    METERS_PER_MILE,
    NEARBY_SQL,
    Source,
    area,
    is_loaded,
    keep,
    load_source,
    snapshot,
)
from ingest.addresses import SAMPLE_SIZE
from ingest.neighborhoods import EDGE_METERS

router = APIRouter()

KEY = "businesses"
NOT_LOADED = "Shops and restaurants have not been loaded yet"
RADIUS_MILES = 0.5
METERS = RADIUS_MILES * METERS_PER_MILE
# UTM zone 10 north, whose units are meters: right to 0.04% within Seattle.
METRIC = 32610

Kind = Literal["restaurants", "coffee_and_bakeries", "bars", "groceries", "shops"]
# In the order the site shows them.
KINDS: tuple[Kind, ...] = (
    "restaurants",
    "coffee_and_bakeries",
    "bars",
    "groceries",
    "shops",
)


class Citywide(BaseModel):
    """The middle sampled address. The kinds' middles do not add up to `nearby`,
    because each can come from a different address."""

    addresses: int
    nearby: int
    kinds: dict[Kind, int]


class Businesses(BaseModel):
    source: Source
    radius_miles: float
    nearby: int
    kinds: dict[Kind, int]
    """These add up to `nearby`."""
    citywide: Citywide | None
    """Null until the city's addresses are loaded."""


class AreaCounts(BaseModel):
    total: int
    kinds: dict[Kind, int]
    per_square_mile: float
    """All kinds together. The area includes any lake inside the outline."""


class NeighborhoodBusinesses(BaseModel):
    source: Source
    middle: AreaCounts
    """The middle value of each measure among the neighborhoods."""
    neighborhoods: dict[str, AreaCounts]


@router.get("/businesses")
def businesses(
    latitude: Annotated[float, Query(ge=-90, le=90)],
    longitude: Annotated[float, Query(ge=-180, le=180)],
) -> Businesses:
    """How many shops, restaurants and the like are within half a mile.

    Only counts: the city's list names some owners, so we keep no names. The
    distance is fixed, because the citywide figures are for the same one. The
    list shows licenses as they are now, so this cannot show change.
    """
    with snapshot() as cur:
        source, _, _ = load_source(cur, KEY, NOT_LOADED, 0)
        found = {
            row["kind"]: row["n"]
            for row in cur.execute(
                f"""
                SELECT attributes ->> 'kind' AS kind, count(*) AS n
                FROM source_record WHERE dataset_key = %(key)s AND {NEARBY_SQL}
                GROUP BY 1
                """,
                area(latitude, longitude, RADIUS_MILES) | {"key": KEY},
            ).fetchall()
        }
        citywide = keep(cur, "businesses citywide", (KEY, "addresses"), _citywide)
    kinds = {kind: found.get(kind, 0) for kind in KINDS}
    return Businesses(
        source=source,
        radius_miles=RADIUS_MILES,
        nearby=sum(kinds.values()),
        kinds=kinds,
        citywide=citywide,
    )


@router.get("/neighborhoods/businesses")
def neighborhood_businesses() -> NeighborhoodBusinesses:
    """How many shops, restaurants and the like are in every neighborhood.

    One just outside every outline counts in the nearest neighborhood.
    """
    with snapshot() as cur:
        if not is_loaded(cur, "neighborhoods"):
            raise HTTPException(503, "Neighborhoods have not been loaded yet")
        source, _, _ = load_source(cur, KEY, NOT_LOADED, 0)
        found = keep(cur, "businesses by neighborhood", (KEY, "neighborhoods"), _areas)
    return NeighborhoodBusinesses(
        source=source, middle=_middle(found), neighborhoods=found
    )


def _areas(cur: psycopg.Cursor) -> dict[str, AreaCounts]:
    """On a shared border, a business counts for the first name in the alphabet."""
    counts = ", ".join(
        f"count(*) FILTER (WHERE kind = '{kind}') AS {kind}" for kind in KINDS
    )
    rows = cur.execute(
        f"""
        WITH area AS MATERIALIZED (
            SELECT
                name, square_miles,
                ST_Transform(outline::geometry, {METRIC}) AS outline
            FROM neighborhood
        ), business AS MATERIALIZED (
            SELECT
                attributes ->> 'kind' AS kind,
                ST_Transform(location::geometry, {METRIC}) AS spot
            FROM source_record WHERE dataset_key = '{KEY}'
        ), counted AS (
            SELECT kind, nearest.name
            FROM business CROSS JOIN LATERAL (
                SELECT name FROM area
                WHERE ST_DWithin(outline, spot, {EDGE_METERS})
                ORDER BY ST_Distance(outline, spot), name COLLATE "C" LIMIT 1
            ) AS nearest
        )
        SELECT
            name, square_miles, {counts}
        FROM area LEFT JOIN counted USING (name)
        GROUP BY name, square_miles ORDER BY name
        """
    ).fetchall()
    found = {}
    for row in rows:
        kinds = {kind: row[kind] for kind in KINDS}
        total = sum(kinds.values())
        found[row["name"]] = AreaCounts(
            total=total,
            kinds=kinds,
            # Not rounded, because the site rounds it once to show it.
            per_square_mile=total / row["square_miles"],
        )
    return found


def _middle(areas: dict[str, AreaCounts]) -> AreaCounts:
    def middle(values):
        return sorted(values)[(len(areas) - 1) // 2]

    return AreaCounts(
        total=middle(one.total for one in areas.values()),
        kinds={
            kind: middle(one.kinds[kind] for one in areas.values()) for kind in KINDS
        },
        per_square_mile=middle(one.per_square_mile for one in areas.values()),
    )


def _citywide(cur: psycopg.Cursor) -> Citywide | None:
    # Compiling this query takes longer than running it. Plain arithmetic is many
    # times faster here than ST_DWithin, for ten million pairs.
    cur.execute("SET LOCAL jit = off")
    counts = ", ".join(
        f"count(*) FILTER (WHERE kind = '{kind}') AS {kind}" for kind in KINDS
    )
    middles = ", ".join(
        f"percentile_disc(0.5) WITHIN GROUP (ORDER BY {name}) AS {name}"
        for name in ("nearby", *KINDS)
    )
    row = cur.execute(
        f"""
        WITH sample AS MATERIALIZED (
            SELECT source_id, ST_X(spot) AS x, ST_Y(spot) AS y FROM (
                SELECT source_id, ST_Transform(location::geometry, {METRIC}) AS spot
                FROM source_record WHERE dataset_key = 'addresses'
                ORDER BY md5(source_id) LIMIT {SAMPLE_SIZE}
            ) AS address
        ), business AS MATERIALIZED (
            SELECT kind, ST_X(spot) AS x, ST_Y(spot) AS y FROM (
                SELECT
                    attributes ->> 'kind' AS kind,
                    ST_Transform(location::geometry, {METRIC}) AS spot
                FROM source_record WHERE dataset_key = '{KEY}'
            ) AS license
        ), counted AS (
            SELECT count(kind) AS nearby, {counts}
            FROM sample LEFT JOIN business
                ON (sample.x - business.x) ^ 2 + (sample.y - business.y) ^ 2
                    <= {METERS} ^ 2
            GROUP BY source_id
        )
        SELECT count(*) AS addresses, {middles} FROM counted
        """
    ).fetchone()
    if not row["addresses"]:
        return None
    return Citywide(
        addresses=row["addresses"],
        nearby=row["nearby"],
        kinds={kind: row[kind] for kind in KINDS},
    )
