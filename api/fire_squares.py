"""Fire and medical calls on the map: a range for each large, fixed square.

The squares are the same for everyone, whatever address or period was searched,
so comparing searches cannot narrow a square down. A square that could point to
one building or a handful of homes is left blank, without saying why.
docs/data-sources.md explains the rules, which Zach approved.
"""

import math
from datetime import timedelta
from fractions import Fraction
from typing import Any

import psycopg
from pydantic import BaseModel

from api.comparison import NEARBY_SQL, Period, bounds
from api.trend import Month

MONTHS = 12

# Each square is about 444 metres, or a quarter mile, on a side in Seattle.
SQUARES_PER_DEGREE_NORTH = 250
SQUARES_PER_DEGREE_EAST = 168.75
METERS_PER_DEGREE = 111_195
# At Seattle's latitude. Fixed, because distances that varied with the search
# could blank a square for one search and not for the next.
METERS_PER_DEGREE_EAST = METERS_PER_DEGREE * math.cos(math.radians(47.6))
# Longer than a square's diagonal, so it reaches the far corner of any square
# that touches the search area.
REACH_METERS = 700

RANGES = [(20, 49), (50, 99), (100, 199), (200, 499), (500, None)]

MIN_CALLS = RANGES[0][0]
MIN_PLACES = 10
MIN_ADDRESSES = 50
# One place is everything within this distance of a point, because one building
# can have several points.
PLACE_METERS = 40
MAX_PLACE_SHARE = Fraction(1, 3)  # of all calls, and of the medical ones
BLOCK_METERS = 100
MAX_BLOCK_SHARE = Fraction(1, 2)


class CallRange(BaseModel):
    at_least: int
    at_most: int | None


class CallSquare(BaseModel):
    """One fixed square. `calls` is null when the square must stay blank."""

    south: float
    west: float
    north: float
    east: float
    calls: CallRange | None


class CallMap(BaseModel):
    period: Period
    squares: list[CallSquare]


def call_map(
    cur: psycopg.Cursor, key: str, here: dict[str, float], months: list[Month]
) -> CallMap | None:
    """Every square that touches the area, over the last 12 full months.

    Each square counts all of its calls, also those outside the area. `months`
    comes from `monthly_counts`. Null if the source covers fewer than 12.
    """
    if len(months) < MONTHS:
        return None
    next_month = (months[-1].first_day + timedelta(days=31)).replace(day=1)
    period = Period(
        first_day=months[-MONTHS].first_day, last_day=next_month - timedelta(days=1)
    )
    params = here | bounds(key, period) | {"meters": here["meters"] + REACH_METERS}
    points = _points(cur, params)
    addresses = _addresses(cur, params)
    return CallMap(
        period=period,
        squares=[
            CallSquare(
                south=y / SQUARES_PER_DEGREE_NORTH,
                west=x / SQUARES_PER_DEGREE_EAST,
                north=(y + 1) / SQUARES_PER_DEGREE_NORTH,
                east=(x + 1) / SQUARES_PER_DEGREE_EAST,
                calls=_range(points.get((y, x), []), addresses.get((y, x), 0)),
            )
            for y, x in _touching(here)
        ],
    )


def _touching(here: dict[str, float]) -> list[tuple[int, int]]:
    """The squares that the search area overlaps."""
    latitude, longitude, meters = here["latitude"], here["longitude"], here["meters"]
    north, east = METERS_PER_DEGREE, METERS_PER_DEGREE_EAST

    def numbers(center: float, reach: float, per_degree: float) -> range:
        return range(
            math.floor((center - reach) * per_degree),
            math.floor((center + reach) * per_degree) + 1,
        )

    def gap(center: float, number: int, per_degree: float) -> float:
        low, high = number / per_degree, (number + 1) / per_degree
        return max(low - center, center - high, 0)

    return [
        (y, x)
        for y in numbers(latitude, meters / north, SQUARES_PER_DEGREE_NORTH)
        for x in numbers(longitude, meters / east, SQUARES_PER_DEGREE_EAST)
        if math.hypot(
            gap(latitude, y, SQUARES_PER_DEGREE_NORTH) * north,
            gap(longitude, x, SQUARES_PER_DEGREE_EAST) * east,
        )
        < meters
    ]


SQUARE_SQL = f"""
    floor(ST_Y(location::geometry) * {SQUARES_PER_DEGREE_NORTH})::int AS y,
    floor(ST_X(location::geometry) * {SQUARES_PER_DEGREE_EAST})::int AS x
"""


def _points(
    cur: psycopg.Cursor, params: dict[str, Any]
) -> dict[tuple[int, int], list[dict[str, Any]]]:
    """Calls at each point, with those close by in the same square."""
    rows = cur.execute(
        f"""
        WITH point AS MATERIALIZED (
            SELECT
                {SQUARE_SQL},
                ST_Y(location::geometry) * {METERS_PER_DEGREE} AS north,
                ST_X(location::geometry) * {METERS_PER_DEGREE_EAST} AS east,
                count(*) AS calls,
                count(*) FILTER (WHERE attributes ->> 'group' = 'medical') AS medical
            FROM source_record
            WHERE dataset_key = %(key)s
              AND occurred_at >= %(start)s AND occurred_at < %(end)s
              AND {NEARBY_SQL}
            GROUP BY 1, 2, 3, 4
        )
        SELECT
            here.*,
            sum(other.calls) FILTER (WHERE away <= {PLACE_METERS})::int AS place_calls,
            sum(other.medical) FILTER (WHERE away <= {PLACE_METERS})::int
                AS place_medical,
            sum(other.calls)::int AS block_calls
        FROM point AS here
        JOIN point AS other USING (y, x)
        CROSS JOIN LATERAL (
            SELECT sqrt((here.north - other.north) ^ 2 + (here.east - other.east) ^ 2)
                AS away
        ) AS distance
        WHERE away <= {BLOCK_METERS}
        GROUP BY here.y, here.x, here.north, here.east, here.calls, here.medical
        """,
        params,
    )
    squares: dict[tuple[int, int], list[dict[str, Any]]] = {}
    for row in rows:
        squares.setdefault((row["y"], row["x"]), []).append(row)
    return squares


def _addresses(
    cur: psycopg.Cursor, params: dict[str, Any]
) -> dict[tuple[int, int], int]:
    """Addresses in each square. Without the address list, every square is blank."""
    rows = cur.execute(
        f"""
        SELECT {SQUARE_SQL}, count(*) AS n
        FROM source_record
        WHERE dataset_key = 'addresses' AND {NEARBY_SQL}
        GROUP BY 1, 2
        """,
        params,
    )
    return {(row["y"], row["x"]): row["n"] for row in rows}


def _range(points: list[dict[str, Any]], addresses: int) -> CallRange | None:
    """The square's calls as a range, or None if they could point to one place."""
    calls = sum(point["calls"] for point in points)
    medical = sum(point["medical"] for point in points)
    if (
        calls < MIN_CALLS
        or addresses < MIN_ADDRESSES
        or max(p["place_calls"] for p in points) > calls * MAX_PLACE_SHARE
        or max(p["place_medical"] for p in points) > medical * MAX_PLACE_SHARE
        or max(p["block_calls"] for p in points) > calls * MAX_BLOCK_SHARE
        or not _has_enough_places(points)
    ):
        return None
    low, high = next(r for r in reversed(RANGES) if calls >= r[0])
    return CallRange(at_least=low, at_most=high)


def _has_enough_places(points: list[dict[str, Any]]) -> bool:
    """Whether the calls came from enough places, counting the busiest first."""
    left = sorted(points, key=lambda p: (-p["calls"], p["north"], p["east"]))
    for _ in range(MIN_PLACES):
        if not left:
            return False
        first = left[0]
        left = [
            p
            for p in left
            if math.dist((p["north"], p["east"]), (first["north"], first["east"]))
            > PLACE_METERS
        ]
    return True
