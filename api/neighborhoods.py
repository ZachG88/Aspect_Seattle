"""Figures for each neighborhood, for the main map.

Ingestion works the counts out in advance (ingest/neighborhoods.py). Small totals
of fire and medical calls are hidden here, by api/hiding.py.
"""

import json
from collections import defaultdict
from typing import Annotated, Any

import psycopg
from fastapi import APIRouter, HTTPException, Query, Response
from pydantic import AfterValidator, BaseModel

from api import building_permits
from api.building_permits import Permit
from api.changes import LAYERS, PERIOD_DAYS, LayerKey, relative_change
from api.comparison import (
    PAST_YEARS,
    Period,
    Source,
    average,
    bounds,
    is_loaded,
    known_neighborhood,
    load_source,
    snapshot,
)
from api.hiding import Cell, hidden_cells
from api.transit import Citywide, Measures, Service, citywide, service
from ingest.neighborhoods import EDGE_METERS, METRIC

router = APIRouter(prefix="/neighborhoods")

KEY = "neighborhoods"
NOT_LOADED = "Neighborhoods have not been loaded yet"
# Fire and medical calls are the only layer that could point to a person.
SENSITIVE: LayerKey = "fire_calls"


class Point(BaseModel):
    latitude: float
    longitude: float


class Neighborhood(BaseModel):
    name: str
    """Unique, and what the other neighborhood figures are listed under."""
    district: str
    other_names: list[str]
    square_miles: float
    """The whole outline, including any lake inside it."""
    label: Point
    """A point well inside the outline."""
    outline: dict[str, Any]
    """A GeoJSON MultiPolygon with fewer points than the city's."""


class Neighborhoods(BaseModel):
    source: Source
    neighborhoods: list[Neighborhood]


class Figures(BaseModel):
    """Null in `count` or `past` means hidden, because the total is small.

    A real zero is 0. Averages and changes that would give a hidden total away
    are null too.
    """

    count: int | None
    past: list[int | None]
    """The same dates in each past year the source covers, newest first."""
    past_average: float | None
    change: float | None
    """The change from the past average: -0.5 means half as many. Null when that
    average is hidden, missing or too small to judge."""


class Total(Figures):
    by_kind: dict[str, Figures]


class NeighborhoodTotal(Total):
    per_square_mile: float | None


class LayerCounts(BaseModel):
    key: LayerKey
    source: Source
    period: Period
    past_periods: list[Period]
    citywide: Total
    """Every record, including those in no neighborhood or without a location."""
    neighborhoods: dict[str, NeighborhoodTotal]


class Counts(BaseModel):
    layers: list[LayerCounts]
    not_loaded: list[LayerKey]


class NeighborhoodTransit(Measures):
    addresses: int


class Transit(Service):
    citywide: Citywide
    neighborhoods: dict[str, NeighborhoodTransit]


class PermitsInArea(BaseModel):
    source: Source
    period: Period
    permits: list[Permit]


def _known_period(days: int) -> int:
    if days not in PERIOD_DAYS:
        raise ValueError(f"must be one of {', '.join(map(str, PERIOD_DAYS))}")
    return days


@router.get("")
def neighborhoods(response: Response) -> Neighborhoods:
    """The outlines, which rarely change. The city says they are not official."""
    with snapshot() as cur:
        source, _, _ = load_source(cur, KEY, NOT_LOADED, 0)
        rows = cur.execute(
            """
            SELECT
                name, district, other_names, square_miles,
                ST_AsGeoJSON(map_outline, 5) AS outline,
                ST_Y(center) AS latitude, ST_X(center) AS longitude
            FROM neighborhood
            CROSS JOIN LATERAL (
                SELECT center FROM ST_MaximumInscribedCircle(map_outline::geometry)
            ) AS circle
            ORDER BY name
            """
        ).fetchall()
    response.headers["Cache-Control"] = "public, max-age=3600"
    return Neighborhoods(
        source=source,
        neighborhoods=[
            Neighborhood(
                name=row["name"],
                district=row["district"],
                other_names=row["other_names"],
                square_miles=round(row["square_miles"], 3),
                label=Point(latitude=row["latitude"], longitude=row["longitude"]),
                outline=json.loads(row["outline"]),
            )
            for row in rows
        ],
    )


@router.get("/counts")
def counts(
    days: Annotated[int, Query(), AfterValidator(_known_period)] = 90,
) -> Counts:
    """Counts in every neighborhood over 30, 60, 90 or 365 days, and past years.

    Fire and medical totals under 20 are null, and so are any others that would
    let someone work them out.
    """
    layers: list[LayerCounts] = []
    not_loaded: list[LayerKey] = []
    with snapshot() as cur:
        areas = _areas(cur)
        for key in LAYERS:
            if is_loaded(cur, key):
                layers.append(_layer(cur, key, days, areas))
            else:
                not_loaded.append(key)
    if not layers:
        raise HTTPException(503, "No data has been loaded yet")
    return Counts(layers=layers, not_loaded=not_loaded)


@router.get("/transit")
def transit() -> Transit:
    """Planned trips near a typical address in each neighborhood.

    Each figure is the middle one among `addresses` addresses, for trips within
    half a mile of each. `citywide` is the middle of a sample of all addresses.
    """
    with snapshot() as cur:
        _areas(cur)
        return Transit(
            **service(cur).model_dump(),
            citywide=Citywide(**citywide(cur)),
            neighborhoods={
                row.pop("neighborhood"): NeighborhoodTransit(**row)
                for row in cur.execute(
                    "SELECT * FROM neighborhood_transit ORDER BY neighborhood"
                ).fetchall()
            },
        )


@router.get("/permits")
def permits(
    name: Annotated[str, Query()],
    days: Annotated[int, Query(ge=1, le=365)] = 90,
) -> PermitsInArea:
    """The permits that count in one neighborhood, the newest first.

    One just outside every outline counts in the nearest neighborhood. On a
    shared border, it counts for the first name in the alphabet.
    """
    with snapshot() as cur:
        known_neighborhood(cur, name)
        source, period, _ = load_source(
            cur, building_permits.KEY, building_permits.NOT_LOADED, days
        )
        # Compiling this query takes longer than running it.
        cur.execute("SET LOCAL jit = off")
        rows = cur.execute(
            f"""
            WITH area AS MATERIALIZED (
                SELECT name, ST_Transform(outline::geometry, {METRIC}) AS outline
                FROM neighborhood
            ), permit AS MATERIALIZED (
                SELECT *, ST_Transform(location::geometry, {METRIC}) AS spot
                FROM source_record
                WHERE dataset_key = %(key)s AND location IS NOT NULL
                  AND occurred_at >= %(start)s AND occurred_at < %(end)s
            ), close_by AS MATERIALIZED (
                SELECT permit.* FROM permit JOIN area ON name = %(name)s
                WHERE ST_DWithin(outline, spot, {EDGE_METERS})
            )
            SELECT {building_permits.PERMIT_SQL}
            FROM close_by
            WHERE %(name)s = (
                SELECT name FROM area WHERE ST_DWithin(outline, spot, {EDGE_METERS})
                ORDER BY ST_Distance(outline, spot), name LIMIT 1
            )
            ORDER BY occurred_at DESC, source_id
            """,
            {"name": name} | bounds(building_permits.KEY, period),
        ).fetchall()
    return PermitsInArea(
        source=source, period=period, permits=[Permit(**row) for row in rows]
    )


def _areas(cur: psycopg.Cursor) -> dict[str, float]:
    """Each neighborhood's square miles."""
    rows = cur.execute(
        "SELECT name, square_miles FROM neighborhood ORDER BY name"
    ).fetchall()
    if not rows:
        raise HTTPException(503, NOT_LOADED)
    return {row["name"]: row["square_miles"] for row in rows}


def _layer(
    cur: psycopg.Cursor, key: LayerKey, days: int, areas: dict[str, float]
) -> LayerCounts:
    source, current, past = load_source(cur, key, "Not loaded", days)
    kinds = list(dict.fromkeys(LAYERS[key].kinds.values()))
    stored = _stored(cur, key, kinds, areas)
    hidden = hidden_cells(stored) if key == SENSITIVE else set()
    city = _citywide(cur, key, kinds, [current, *past])

    def figures(name: str, kind: str | None) -> Figures:
        cells = [Cell(name, year, days, kind) for year in range(1 + len(past))]
        return _figures([None if cell in hidden else stored[cell] for cell in cells])

    def place(name: str) -> NeighborhoodTotal:
        total = figures(name, None)
        return NeighborhoodTotal(
            **total.model_dump(),
            by_kind={kind: figures(name, kind) for kind in kinds},
            per_square_mile=None
            if total.count is None
            else round(total.count / areas[name], 1),
        )

    return LayerCounts(
        key=key,
        source=source,
        period=current,
        past_periods=past,
        citywide=Total(
            **_figures(city[None]).model_dump(),
            by_kind={kind: _figures(city[kind]) for kind in kinds},
        ),
        neighborhoods={name: place(name) for name in areas},
    )


def _figures(counts: list[int | None]) -> Figures:
    count, *past = counts
    known = None not in past
    return Figures(
        count=count,
        past=past,
        past_average=average(past) if known else None,
        change=relative_change(count, past) if known and count is not None else None,
    )


def _stored(
    cur: psycopg.Cursor, key: LayerKey, kinds: list[str], areas: dict[str, float]
) -> dict[Cell, int]:
    """Every count in every period, by kind and in total (None), zeros included."""
    counts = {
        Cell(name, year, days, kind): 0
        for name in areas
        for year in range(PAST_YEARS + 1)
        for days in PERIOD_DAYS
        for kind in (None, *kinds)
    }
    for row in cur.execute(
        "SELECT neighborhood, years_ago, days, kind, records FROM neighborhood_count"
        " WHERE dataset_key = %s",
        [key],
    ):
        cell = Cell(row["neighborhood"], row["years_ago"], row["days"], row["kind"])
        counts[cell] += row["records"]
        counts[cell._replace(kind=None)] += row["records"]
    return counts


def _citywide(
    cur: psycopg.Cursor, key: LayerKey, kinds: list[str], periods: list[Period]
) -> dict[str | None, list[int]]:
    """Counts in each period, by kind and in total (None)."""
    counts: dict[str | None, list[int]] = defaultdict(lambda: [0] * len(periods))
    for n, period in enumerate(periods):
        for row in cur.execute(
            f"""
            SELECT {LAYERS[key].kind_sql} AS kind, count(*) AS records
            FROM source_record
            WHERE dataset_key = %(key)s
              AND occurred_at >= %(start)s AND occurred_at < %(end)s
            GROUP BY 1
            """,
            bounds(key, period),
        ).fetchall():
            counts[LAYERS[key].kinds[row["kind"]]][n] += row["records"]
            counts[None][n] += row["records"]
    return counts
