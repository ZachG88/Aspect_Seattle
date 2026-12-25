"""Places to visit near a point and in each neighborhood, compared with the city.

docs/data-sources.md says what each list holds and how the measures are counted.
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
    snapshot,
)
from ingest.addresses import SAMPLE_SIZE
from ingest.neighborhoods import EDGE_METERS

router = APIRouter()

Kind = Literal["museums_and_sights", "viewpoints", "libraries", "farmers_markets"]
# In the order the site shows them. Each is a dataset of its own.
KINDS: tuple[Kind, ...] = (
    "museums_and_sights",
    "viewpoints",
    "libraries",
    "farmers_markets",
)

DISTANCE = """
    ST_Distance(
        location,
        ST_SetSRID(ST_MakePoint(%(longitude)s, %(latitude)s), 4326)::geography
    )
"""
# UTM zone 10 north, whose units are meters. Within Seattle its distances are
# right to 0.04%, and measuring thousands of them on it is many times faster.
METRIC = 32610

NOT_LOADED = "Places to visit have not been loaded yet"


class Nearest(BaseModel):
    name: str
    open: str | None
    """Days or months, when the place is open only on some."""
    miles: float


class KindFigures(BaseModel):
    key: Kind
    source: Source
    nearby: int
    nearest: Nearest
    """The closest one, however far away."""
    citywide_nearest_miles: float | None
    """How far the closest one is from the middle sampled address."""


class Citywide(BaseModel):
    nearby: int
    """Places of every kind near the middle sampled address."""
    addresses: int


class AreaPlace(BaseModel):
    kind: Kind
    name: str
    address: str | None
    website: str | None
    open: str | None
    """Days or months, when the place is open only on some."""
    latitude: float
    longitude: float


class Place(AreaPlace):
    miles: float


class Attractions(BaseModel):
    radius_miles: float
    nearby: int
    citywide: Citywide | None
    """Null until the city's addresses are loaded."""
    kinds: list[KindFigures]
    not_loaded: list[Kind]
    """Left out of every figure here."""
    places: list[Place]


class KindSource(BaseModel):
    key: Kind
    source: Source


class NeighborhoodAttractions(BaseModel):
    kinds: list[KindSource]
    not_loaded: list[Kind]
    """Left out of every figure here."""
    middle: int
    """Places of every kind in the middle neighborhood."""
    neighborhoods: dict[str, list[AreaPlace]]
    """Every neighborhood, with its places by kind and then name."""


@router.get("/attractions")
def attractions(
    latitude: Annotated[float, Query(ge=-90, le=90)],
    longitude: Annotated[float, Query(ge=-180, le=180)],
    radius_miles: Annotated[float, Query(ge=0.1, le=2)] = 0.5,
) -> Attractions:
    """Museums and sights, viewpoints, libraries and farmers markets nearby.

    Distances are straight lines. The lists show places as they are now, so
    nothing is compared with past years.
    """
    with snapshot() as cur:
        return _report(cur, latitude, longitude, radius_miles)


@router.get("/neighborhoods/attractions")
def neighborhood_attractions() -> NeighborhoodAttractions:
    """The places to visit in every neighborhood.

    A place just outside every outline counts in the nearest neighborhood.
    """
    with snapshot() as cur:
        if not is_loaded(cur, "neighborhoods"):
            raise HTTPException(503, "Neighborhoods have not been loaded yet")
        sources = _sources(cur)
        loaded = [kind for kind in KINDS if kind in sources]
        if not loaded:
            raise HTTPException(503, NOT_LOADED)
        found = _by_neighborhood(cur, loaded)
    counts = sorted(len(places) for places in found.values())
    return NeighborhoodAttractions(
        kinds=[KindSource(key=kind, source=sources[kind]) for kind in loaded],
        not_loaded=[kind for kind in KINDS if kind not in sources],
        middle=counts[(len(counts) - 1) // 2],
        neighborhoods=found,
    )


def _report(
    cur: psycopg.Cursor, latitude: float, longitude: float, radius_miles: float
) -> Attractions:
    sources = _sources(cur)
    loaded = [kind for kind in KINDS if kind in sources]
    if not loaded:
        raise HTTPException(503, NOT_LOADED)
    params = area(latitude, longitude, radius_miles) | {
        "kinds": loaded,
        "size": SAMPLE_SIZE,
    }

    places = _places(cur, params)
    nearest = _nearest(cur, params)
    citywide, middle_miles = _citywide(cur, params)
    return Attractions(
        radius_miles=radius_miles,
        nearby=len(places),
        citywide=citywide,
        kinds=[
            KindFigures(
                key=kind,
                source=sources[kind],
                nearby=sum(place.kind == kind for place in places),
                nearest=nearest[kind],
                citywide_nearest_miles=middle_miles.get(kind),
            )
            for kind in loaded
        ],
        not_loaded=[kind for kind in KINDS if kind not in sources],
        places=places,
    )


def _sources(cur: psycopg.Cursor) -> dict[str, Source]:
    rows = cur.execute(
        "SELECT * FROM dataset_status"
        " WHERE key = ANY (%s) AND last_updated IS NOT NULL",
        [list(KINDS)],
    ).fetchall()
    return {
        row["key"]: Source(
            name=row["name"],
            publisher=row["publisher"],
            url=row["source_url"],
            last_updated=row["last_updated"],
            source_updated_at=row["source_updated_at"],
            last_attempt_failed=row["last_attempt_status"] == "failed",
        )
        for row in rows
    }


def _places(cur: psycopg.Cursor, params: dict) -> list[Place]:
    """Every place nearby, the closest first."""
    rows = cur.execute(
        f"""
        SELECT
            dataset_key AS kind,
            attributes ->> 'name' AS name,
            attributes ->> 'address' AS address,
            attributes ->> 'website' AS website,
            attributes ->> 'open' AS open,
            {DISTANCE} / {METERS_PER_MILE} AS miles,
            ST_Y(location::geometry) AS latitude,
            ST_X(location::geometry) AS longitude
        FROM source_record
        WHERE dataset_key = ANY (%(kinds)s) AND {NEARBY_SQL}
        ORDER BY miles, attributes ->> 'name' COLLATE "C", dataset_key
        """,
        params,
    ).fetchall()
    return [Place(**row) for row in rows]


def _by_neighborhood(
    cur: psycopg.Cursor, kinds: list[Kind]
) -> dict[str, list[AreaPlace]]:
    """On a shared border, a place counts for the first name in the alphabet."""
    rows = cur.execute(
        f"""
        WITH area AS MATERIALIZED (
            SELECT name, ST_Transform(outline::geometry, {METRIC}) AS outline
            FROM neighborhood
        ), place AS MATERIALIZED (
            SELECT
                dataset_key AS kind, attributes, location,
                ST_Transform(location::geometry, {METRIC}) AS spot
            FROM source_record WHERE dataset_key = ANY (%(kinds)s)
        ), counted AS (
            SELECT place.kind, attributes, location, nearest.name AS neighborhood
            FROM place CROSS JOIN LATERAL (
                SELECT name FROM area
                WHERE ST_DWithin(outline, spot, {EDGE_METERS})
                ORDER BY ST_Distance(outline, spot), name COLLATE "C" LIMIT 1
            ) AS nearest
        )
        SELECT
            area.name AS neighborhood, kind,
            attributes ->> 'name' AS name,
            attributes ->> 'address' AS address,
            attributes ->> 'website' AS website,
            attributes ->> 'open' AS open,
            ST_Y(location::geometry) AS latitude,
            ST_X(location::geometry) AS longitude
        FROM area LEFT JOIN counted ON neighborhood = area.name
        ORDER BY
            area.name, array_position(%(kinds)s, kind),
            attributes ->> 'name' COLLATE "C"
        """,
        {"kinds": kinds},
    ).fetchall()
    found: dict[str, list[AreaPlace]] = {}
    for row in rows:
        places = found.setdefault(row.pop("neighborhood"), [])
        if row["kind"]:
            places.append(AreaPlace(**row))
    return found


def _nearest(cur: psycopg.Cursor, params: dict) -> dict[str, Nearest]:
    rows = cur.execute(
        f"""
        SELECT DISTINCT ON (dataset_key)
            dataset_key,
            attributes ->> 'name' AS name,
            attributes ->> 'open' AS open,
            {DISTANCE} / {METERS_PER_MILE} AS miles
        FROM source_record
        WHERE dataset_key = ANY (%(kinds)s)
        ORDER BY dataset_key, {DISTANCE}, attributes ->> 'name' COLLATE "C"
        """,
        params,
    ).fetchall()
    return {
        row["dataset_key"]: Nearest(
            name=row["name"], open=row["open"], miles=row["miles"]
        )
        for row in rows
    }


def _citywide(
    cur: psycopg.Cursor, params: dict
) -> tuple[Citywide | None, dict[str, float]]:
    """The middle address's count, and its distance to the closest of each kind."""
    # Compiling this query takes longer than running it.
    cur.execute("SET LOCAL jit = off")
    rows = cur.execute(
        f"""
        WITH sample AS MATERIALIZED (
            SELECT source_id, ST_Transform(location::geometry, {METRIC}) AS spot
            FROM (
                SELECT source_id, location FROM source_record
                WHERE dataset_key = 'addresses'
                ORDER BY md5(source_id) LIMIT %(size)s
            ) AS address
        ), place AS MATERIALIZED (
            SELECT
                dataset_key AS kind,
                ST_Transform(location::geometry, {METRIC}) AS spot
            FROM source_record
            WHERE dataset_key = ANY (%(kinds)s)
        ), measured AS MATERIALIZED (
            SELECT source_id, kind, nearest, nearby
            FROM sample CROSS JOIN unnest(%(kinds)s) AS kind CROSS JOIN LATERAL (
                SELECT
                    min(ST_Distance(sample.spot, place.spot)) AS nearest,
                    count(*) FILTER (
                        WHERE ST_Distance(sample.spot, place.spot) <= %(meters)s
                    ) AS nearby
                FROM place WHERE place.kind = kind.kind
            ) AS found
        )
        SELECT
            kind, count(*) AS addresses,
            percentile_disc(0.5) WITHIN GROUP (ORDER BY nearest)
                / {METERS_PER_MILE} AS miles,
            NULL AS nearby
        FROM measured GROUP BY kind
        UNION ALL
        SELECT
            NULL, count(*), NULL,
            percentile_disc(0.5) WITHIN GROUP (ORDER BY nearby)
        FROM (
            SELECT sum(nearby)::int AS nearby FROM measured GROUP BY source_id
        ) AS total
        """,
        params,
    ).fetchall()
    total = next(row for row in rows if row["kind"] is None)
    if total["addresses"] == 0:
        return None, {}
    return (
        Citywide(nearby=total["nearby"], addresses=total["addresses"]),
        {row["kind"]: row["miles"] for row in rows if row["kind"]},
    )
