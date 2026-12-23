"""Street requests made near a point, compared with the city and the past."""

from collections import Counter
from typing import Annotated, Any, Literal

import psycopg
from fastapi import APIRouter, Query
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
    """Requests in one block-sized square. Only those inside the area count."""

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

    squares = _squares(cur, current, here)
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


def _squares(cur: psycopg.Cursor, period: Period, here: dict[str, Any]) -> list[Square]:
    rows = cur.execute(
        f"""
        SELECT
            floor(ST_Y(location::geometry) * {SQUARES_PER_DEGREE_NORTH})::int AS y,
            floor(ST_X(location::geometry) * {SQUARES_PER_DEGREE_EAST})::int AS x,
            attributes ->> 'type' AS type,
            count(*) AS n
        FROM source_record
        WHERE dataset_key = %(key)s
          AND occurred_at >= %(start)s AND occurred_at < %(end)s
          AND {NEARBY_SQL}
        GROUP BY 1, 2, 3
        ORDER BY 1, 2, 3
        """,
        here | bounds(KEY, period),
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
