"""Parks near a point and in each neighborhood, compared with the whole city.

docs/data-sources.md says how parks are counted.
"""

import json
from typing import Annotated, Any

import psycopg
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from api.comparison import (
    METERS_PER_MILE,
    Source,
    is_loaded,
    keep,
    known_neighborhood,
    load_source,
    snapshot,
)
from ingest.addresses import SAMPLE_SIZE
from ingest.neighborhoods import EDGE_METERS
from ingest.parks import METRIC, SQUARE_METERS_PER_ACRE

router = APIRouter()

KEY = "parks"
NOT_LOADED = "Parks have not been loaded yet"
RADIUS_MILES = 0.5
METERS = RADIUS_MILES * METERS_PER_MILE
# Anything smaller is listed, but counted apart: many are traffic triangles.
SMALL_ACRES = 0.25
# Bends smaller than about this are left out of the outlines for drawing.
MAP_METERS = 2

DRAWN_SQL = f"""ST_AsGeoJSON(ST_Multi(ST_Transform(
    ST_SimplifyPreserveTopology(outline, {MAP_METERS}), 4326
)), 5)"""

POINT_SQL = f"""ST_Transform(
    ST_SetSRID(ST_MakePoint(%(longitude)s, %(latitude)s), 4326), {METRIC}
)"""

COUNTS_SQL = f"""
    count(name) FILTER (WHERE acres >= {SMALL_ACRES}) AS parks,
    count(name) FILTER (WHERE acres < {SMALL_ACRES}) AS small_parks,
    count(name) FILTER (WHERE 'play_area' = ANY (features)) AS play_areas,
    count(name) FILTER (WHERE 'restrooms' = ANY (features)) AS restrooms
"""

# Which parks count in which neighborhoods: `counted` has a row for each pair.
COUNTED_SQL = f"""
    WITH place AS MATERIALIZED (
        SELECT name AS place, ST_Transform(outline::geometry, {METRIC}) AS area
        FROM neighborhood
    ), shared AS MATERIALIZED (
        SELECT
            place, park.name, acres, features,
            ST_Distance(outline, area) AS meters,
            ST_Area(ST_Intersection(outline, area)) AS inside
        FROM park JOIN place ON ST_DWithin(outline, area, {EDGE_METERS})
    ), counted AS (
        SELECT * FROM (
            SELECT *, row_number() OVER (
                PARTITION BY name ORDER BY inside DESC, meters, place
            ) AS n
            FROM shared
        ) AS ranked
        WHERE n = 1 OR inside >= {SMALL_ACRES * SQUARE_METERS_PER_ACRE}
    )
"""


class Measures(BaseModel):
    parks: int
    """Of at least a quarter acre."""
    small_parks: int
    play_areas: int
    """Parks of any size with at least one."""
    restrooms: int
    """Parks of any size with at least one."""


class Nearest(BaseModel):
    nearest_miles: float | None
    """In a straight line to the edge of the nearest one of at least a quarter
    acre, however far. 0 inside it."""


class Nearby(Measures, Nearest):
    nearest: str | None


class Citywide(Measures, Nearest):
    """The middle value of each measure among the sampled addresses."""

    addresses: int


class AreaPark(BaseModel):
    name: str
    small: bool
    features: list[str] | None
    """Null when the city's lists do not say what is there."""
    outline: dict[str, Any]
    """A GeoJSON MultiPolygon with fewer points than the city's. It can include
    water beside a shore park."""


class Park(AreaPark):
    miles: float


class Parks(BaseModel):
    source: Source
    radius_miles: float
    nearby: Nearby
    citywide: Citywide | None
    """Null until the city's addresses are loaded."""
    parks: list[Park]
    """Every one within the distance, the closest first."""


class AreaMeasures(Measures):
    share: float
    """The part of the neighborhood's area that is park, from 0 to 1."""


class NeighborhoodParks(BaseModel):
    source: Source
    city_share: float
    """The same share for all the neighborhoods together."""
    middle: AreaMeasures
    """The middle value of each measure among the neighborhoods."""
    neighborhoods: dict[str, AreaMeasures]


class ParksInArea(BaseModel):
    source: Source
    parks: list[AreaPark]
    """Whole outlines, which can reach beyond the neighborhood."""


@router.get("/parks")
def parks(
    latitude: Annotated[float, Query(ge=-90, le=90)],
    longitude: Annotated[float, Query(ge=-180, le=180)],
) -> Parks:
    """Parks and green spaces with any part within half a mile.

    The distance is fixed, because the citywide figures are for the same one.
    There is no past data, so this cannot show change.
    """
    point = {"latitude": latitude, "longitude": longitude}
    with snapshot() as cur:
        source, _, _ = load_source(cur, KEY, NOT_LOADED, 0)
        nearest = cur.execute(
            f"""
            SELECT name AS nearest, ST_Distance(outline, {POINT_SQL}) AS meters
            FROM park WHERE acres >= {SMALL_ACRES}
            ORDER BY meters, name LIMIT 1
            """,
            point,
        ).fetchone()
        counts = cur.execute(
            f"SELECT {COUNTS_SQL} FROM park"
            f" WHERE ST_DWithin(outline, {POINT_SQL}, {METERS})",
            point,
        ).fetchone()
        rows = cur.execute(
            f"""
            SELECT
                name, features, acres < {SMALL_ACRES} AS small,
                ST_Distance(outline, {POINT_SQL}) AS meters,
                {DRAWN_SQL} AS outline
            FROM park WHERE ST_DWithin(outline, {POINT_SQL}, {METERS})
            ORDER BY meters, name
            """,
            point,
        ).fetchall()
        citywide = keep(cur, "parks citywide", (KEY, "addresses"), _citywide)
    return Parks(
        source=source,
        radius_miles=RADIUS_MILES,
        nearby=Nearby(
            **counts,
            nearest=nearest and nearest["nearest"],
            nearest_miles=nearest and _miles(nearest["meters"]),
        ),
        citywide=citywide,
        parks=[
            Park(
                name=row["name"],
                miles=_miles(row["meters"]),
                small=row["small"],
                features=row["features"],
                outline=json.loads(row["outline"]),
            )
            for row in rows
        ],
    )


@router.get("/neighborhoods/parks")
def neighborhood_parks() -> NeighborhoodParks:
    """Parks in every neighborhood, and how much of its area they cover.

    A park counts in each neighborhood that holds at least a quarter acre of it.
    One that has no such neighborhood counts in the nearest.
    """
    with snapshot() as cur:
        if not is_loaded(cur, "neighborhoods"):
            raise HTTPException(503, "Neighborhoods have not been loaded yet")
        source, _, _ = load_source(cur, KEY, NOT_LOADED, 0)
        figures = keep(cur, "parks by neighborhood", (KEY, "neighborhoods"), _areas)
    return NeighborhoodParks(source=source, **figures)


@router.get("/neighborhoods/parks/outlines")
def park_outlines(name: Annotated[str, Query()]) -> ParksInArea:
    """The parks that count in one neighborhood, to draw on its map."""
    with snapshot() as cur:
        known_neighborhood(cur, name)
        source, _, _ = load_source(cur, KEY, NOT_LOADED, 0)
        members = keep(cur, "park names", (KEY, "neighborhoods"), _members)
        rows = cur.execute(
            f"""
            SELECT
                name, features, acres < {SMALL_ACRES} AS small,
                {DRAWN_SQL} AS outline
            FROM park WHERE name = ANY (%s) ORDER BY name COLLATE "C"
            """,
            [members.get(name, [])],
        ).fetchall()
    return ParksInArea(
        source=source,
        parks=[
            AreaPark(**row | {"outline": json.loads(row["outline"])}) for row in rows
        ],
    )


def _members(cur: psycopg.Cursor) -> dict[str, list[str]]:
    """The names of the parks in each neighborhood that has any."""
    rows = cur.execute(
        f"{COUNTED_SQL} SELECT place, array_agg(name) AS names"
        " FROM counted GROUP BY place"
    ).fetchall()
    return {row["place"]: row["names"] for row in rows}


def _miles(meters: float) -> float:
    return round(meters / METERS_PER_MILE, 2)


def _middle_of(name: str) -> str:
    return f"percentile_disc(0.5) WITHIN GROUP (ORDER BY {name})"


def _citywide(cur: psycopg.Cursor) -> Citywide | None:
    middle = ", ".join(
        f"{_middle_of(name)} AS {name}" for name in Measures.model_fields
    )
    row = cur.execute(
        f"""
        WITH sample AS MATERIALIZED (
            SELECT ST_Transform(location::geometry, {METRIC}) AS point
            FROM source_record WHERE dataset_key = 'addresses'
            ORDER BY md5(source_id) LIMIT {SAMPLE_SIZE}
        ), measured AS (
            SELECT counts.*, nearest_miles
            FROM sample CROSS JOIN LATERAL (
                SELECT {COUNTS_SQL} FROM park
                WHERE ST_DWithin(outline, point, {METERS})
            ) AS counts LEFT JOIN LATERAL (
                SELECT ST_Distance(outline, point) / {METERS_PER_MILE}
                    AS nearest_miles
                FROM park WHERE acres >= {SMALL_ACRES}
                ORDER BY outline <-> point LIMIT 1
            ) AS nearest ON true
        )
        SELECT
            count(*) AS addresses, {middle},
            round(({_middle_of("nearest_miles")})::numeric, 2)::float8 AS nearest_miles
        FROM measured
        """
    ).fetchone()
    if not row["addresses"]:
        return None
    return Citywide(**row)


def _areas(cur: psycopg.Cursor) -> dict[str, Any]:
    rows = cur.execute(
        f"""
        {COUNTED_SQL}, counts AS (
            SELECT place, {COUNTS_SQL} FROM counted GROUP BY place
        )
        SELECT
            place, coalesce(parks, 0) AS parks,
            coalesce(small_parks, 0) AS small_parks,
            coalesce(play_areas, 0) AS play_areas,
            coalesce(restrooms, 0) AS restrooms,
            coalesce((
                SELECT sum(inside) FROM shared WHERE shared.place = place.place
            ), 0) AS covered,
            ST_Area(area) AS area
        FROM place LEFT JOIN counts USING (place)
        ORDER BY place
        """
    ).fetchall()
    places = {
        row["place"]: AreaMeasures(
            **{name: row[name] for name in Measures.model_fields},
            share=round(row["covered"] / row["area"], 6),
        )
        for row in rows
    }
    return {
        "city_share": round(
            sum(row["covered"] for row in rows) / sum(row["area"] for row in rows), 6
        ),
        "middle": AreaMeasures(
            **{
                name: sorted(getattr(one, name) for one in places.values())[
                    (len(places) - 1) // 2
                ]
                for name in AreaMeasures.model_fields
            }
        ),
        "neighborhoods": places,
    }
