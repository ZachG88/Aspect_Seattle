"""Street requests made near a point, compared with the city and the past."""

import math
from collections import Counter
from typing import Annotated, Any, Literal

import psycopg
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from api.comparison import (
    NEARBY_SQL,
    Period,
    Source,
    area,
    average,
    bounds,
    count,
    load_source,
    snapshot,
)
from api.trend import Month, monthly_counts

router = APIRouter()

KEY = "service_requests"

Topic = Literal[
    "dumping",
    "graffiti",
    "abandoned_vehicles",
    "potholes",
    "sidewalks",
    "storm_drains",
    "signs_and_signals",
    "streetlights",
    "overgrown_plants",
]

# docs/data-sources.md explains the choice of types.
TOPICS: dict[str, Topic] = {
    "Illegal Dumping / Needles": "dumping",
    "Graffiti": "graffiti",
    "Abandoned Vehicle/72hr Parking Ordinance": "abandoned_vehicles",
    "Pothole": "potholes",
    "Damaged Sidewalk": "sidewalks",
    "Clogged Storm Drain": "storm_drains",
    "Street Sign and Traffic Signal Maintenance": "signs_and_signals",
    "Street Sign Maintenance": "signs_and_signals",
    "Traffic Signal Maintenance": "signs_and_signals",
    "Streetlight Maintenance": "streetlights",
    "Overgrown Vegetation": "overgrown_plants",
}

# Each square is about 111 metres on a side in Seattle, roughly a city block.
SQUARES_PER_DEGREE_NORTH = 1000
SQUARES_PER_DEGREE_EAST = 675
ROW_SQL = f"floor(ST_Y(location::geometry) * {SQUARES_PER_DEGREE_NORTH})::int"
COLUMN_SQL = f"floor(ST_X(location::geometry) * {SQUARES_PER_DEGREE_EAST})::int"

# About 4 miles by 5, more than a large screen shows when blocks are readable.
MAX_VIEW_NORTH = 0.06
MAX_VIEW_EAST = 0.1
# The box comes from the location index and reaches one square further, because
# its edges curve on a globe. The exact test follows.
IN_VIEW = f"""
    location && ST_MakeEnvelope(
        (%(left)s - 1) / {SQUARES_PER_DEGREE_EAST}.0,
        (%(bottom)s - 1) / {SQUARES_PER_DEGREE_NORTH}.0,
        (%(right)s + 2) / {SQUARES_PER_DEGREE_EAST}.0,
        (%(top)s + 2) / {SQUARES_PER_DEGREE_NORTH}.0,
        4326
    )::geography
    AND {ROW_SQL} BETWEEN %(bottom)s AND %(top)s
    AND {COLUMN_SQL} BETWEEN %(left)s AND %(right)s
"""


class PastPeriod(Period):
    requests: int


class Counts(BaseModel):
    requests: int
    past: list[PastPeriod]
    past_average: float | None


class TopicCounts(BaseModel):
    requests: int
    past_average: float | None


class NearbyCounts(Counts):
    by_topic: dict[Topic, TopicCounts]


class Square(BaseModel):
    """Requests in one block-sized square.

    In a search around a point, only those inside the area count.
    """

    south: float
    west: float
    north: float
    east: float
    requests: int
    by_topic: dict[Topic, int]


class StreetConditions(BaseModel):
    source: Source
    period: Period
    radius_miles: float
    nearby: NearbyCounts
    citywide: Counts
    citywide_without_location: int
    months: list[Month]
    squares: list[Square]


class StreetSquares(BaseModel):
    source: Source
    period: Period
    squares: list[Square]


@router.get("/street-conditions")
def street_conditions(
    latitude: Annotated[float, Query(ge=-90, le=90)],
    longitude: Annotated[float, Query(ge=-180, le=180)],
    radius_miles: Annotated[float, Query(ge=0.1, le=2)] = 0.5,
    days: Annotated[int, Query(ge=1, le=365)] = 90,
) -> StreetConditions:
    """Requests made in the last `days` days the source fully covers.

    `past` holds the same dates in up to five previous years, as far back as the
    source is comparable. `squares` gives places as totals only, never a single
    request's point or address. `citywide_without_location` requests cannot
    appear in any nearby count. `months` holds up to 60 full months, whatever
    `days` is.
    """
    with snapshot() as cur:
        return _report(cur, latitude, longitude, radius_miles, days)


def _report(
    cur: psycopg.Cursor,
    latitude: float,
    longitude: float,
    radius_miles: float,
    days: int,
) -> StreetConditions:
    source, current, past = load_source(
        cur, KEY, "Street requests have not been loaded yet", days
    )
    here = area(latitude, longitude, radius_miles)

    squares = _squares(cur, current, NEARBY_SQL, here)
    topics: Counter[Topic] = Counter()
    for square in squares:
        topics.update(square.by_topic)
    past_topics = [_nearby_topics(cur, period, here) for period in past]

    return StreetConditions(
        source=source,
        period=current,
        radius_miles=radius_miles,
        nearby=NearbyCounts(
            **_counts(topics.total(), past, [c.total() for c in past_topics]),
            by_topic={
                topic: TopicCounts(
                    requests=topics[topic],
                    past_average=average([c[topic] for c in past_topics]),
                )
                for topic in dict.fromkeys(TOPICS.values())
            },
        ),
        citywide=Counts(
            **_counts(
                count(cur, KEY, current, "true", {}),
                past,
                [count(cur, KEY, period, "true", {}) for period in past],
            )
        ),
        citywide_without_location=count(cur, KEY, current, "location IS NULL", {}),
        months=monthly_counts(cur, KEY, here),
        squares=squares,
    )


def _counts(requests: int, past: list[Period], past_counts: list[int]) -> dict:
    return {
        "requests": requests,
        "past": [
            PastPeriod(**period.model_dump(), requests=n)
            for period, n in zip(past, past_counts, strict=True)
        ],
        "past_average": average(past_counts),
    }


def _nearby_topics(
    cur: psycopg.Cursor, period: Period, here: dict[str, Any]
) -> Counter[Topic]:
    rows = cur.execute(
        f"""
        SELECT attributes ->> 'type' AS type, count(*) AS n
        FROM source_record
        WHERE dataset_key = %(key)s
          AND occurred_at >= %(start)s AND occurred_at < %(end)s
          AND {NEARBY_SQL}
        GROUP BY 1
        """,
        here | bounds(KEY, period),
    )
    topics: Counter[Topic] = Counter()
    for row in rows:
        topics[TOPICS[row["type"]]] += row["n"]
    return topics


def _squares(
    cur: psycopg.Cursor, period: Period, where: str, params: dict[str, Any]
) -> list[Square]:
    rows = cur.execute(
        f"""
        SELECT
            {ROW_SQL} AS y,
            {COLUMN_SQL} AS x,
            attributes ->> 'type' AS type,
            count(*) AS n
        FROM source_record
        WHERE dataset_key = %(key)s
          AND occurred_at >= %(start)s AND occurred_at < %(end)s
          AND {where}
        GROUP BY 1, 2, 3
        ORDER BY 1, 2, 3
        """,
        params | bounds(KEY, period),
    )
    squares: dict[tuple[int, int], Counter[Topic]] = {}
    for row in rows:
        topics = squares.setdefault((row["y"], row["x"]), Counter())
        topics[TOPICS[row["type"]]] += row["n"]
    return [
        Square(
            south=y / SQUARES_PER_DEGREE_NORTH,
            west=x / SQUARES_PER_DEGREE_EAST,
            north=(y + 1) / SQUARES_PER_DEGREE_NORTH,
            east=(x + 1) / SQUARES_PER_DEGREE_EAST,
            requests=topics.total(),
            by_topic=dict(topics),
        )
        for (y, x), topics in squares.items()
    ]


@router.get("/street-squares")
def street_squares(
    south: Annotated[float, Query(ge=-90, le=90)],
    west: Annotated[float, Query(ge=-180, le=180)],
    north: Annotated[float, Query(ge=-90, le=90)],
    east: Annotated[float, Query(ge=-180, le=180)],
    days: Annotated[int, Query(ge=1, le=365)] = 90,
) -> StreetSquares:
    """Requests in every block-sized square that touches a map view.

    Each square counts all of its requests, so it stays the same as the map
    moves. Squares without any are left out.
    """
    # Rounded, because 47.61 - 47.55 comes out just above 0.06.
    height, width = round(north - south, 9), round(east - west, 9)
    if not 0 < height <= MAX_VIEW_NORTH or not 0 < width <= MAX_VIEW_EAST:
        raise HTTPException(
            422,
            f"The view must be at most {MAX_VIEW_NORTH} degrees from south to north"
            f" and {MAX_VIEW_EAST} from west to east",
        )
    with snapshot() as cur:
        source, period, _ = load_source(
            cur, KEY, "Street requests have not been loaded yet", days
        )
        view = {
            "bottom": math.floor(south * SQUARES_PER_DEGREE_NORTH),
            "left": math.floor(west * SQUARES_PER_DEGREE_EAST),
            "top": math.floor(north * SQUARES_PER_DEGREE_NORTH),
            "right": math.floor(east * SQUARES_PER_DEGREE_EAST),
        }
        return StreetSquares(
            source=source, period=period, squares=_squares(cur, period, IN_VIEW, view)
        )
