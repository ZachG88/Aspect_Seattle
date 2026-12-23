"""Fire and medical calls near a point, compared with the city and the past.

The source lists exact addresses beside medical call types, so this returns only
totals, never a single call, its address or its point. The map gets ranges for
large squares from api/fire_squares.py.
"""

from collections import Counter
from typing import Annotated, Any, Literal, get_args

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
from api.fire_squares import CallMap, call_map
from api.trend import Month, monthly_counts

router = APIRouter()

KEY = "fire_calls"

Group = Literal["medical", "fire", "other"]


class PastPeriod(Period):
    calls: int


class Counts(BaseModel):
    calls: int
    past: list[PastPeriod]
    past_average: float | None


class GroupCounts(BaseModel):
    calls: int
    past_average: float | None


class NearbyCounts(Counts):
    by_group: dict[Group, GroupCounts]


class FireCalls(BaseModel):
    source: Source
    period: Period
    radius_miles: float
    nearby: NearbyCounts
    citywide: Counts
    citywide_without_location: int
    months: list[Month]
    map: CallMap | None


@router.get("/fire-calls")
def fire_calls(
    latitude: Annotated[float, Query(ge=-90, le=90)],
    longitude: Annotated[float, Query(ge=-180, le=180)],
    radius_miles: Annotated[float, Query(ge=0.5, le=2)] = 0.5,
    days: Annotated[int, Query(ge=30, le=365)] = 90,
) -> FireCalls:
    """Fire Department dispatches in the last `days` days the source fully covers.

    `past` holds the same dates in each of the previous five years. The group
    `fire` includes fire alarms, and docs/data-sources.md lists all three groups.
    `citywide_without_location` calls cannot appear in any nearby count.
    `months` holds the last 60 full months and `map` covers the last 12,
    whatever `days` is. A square with null `calls` is blank on purpose. The
    smallest area and period are larger than for other layers, because a tiny
    circle and a single day could pick out one call.
    """
    with snapshot() as cur:
        source, current, past = load_source(
            cur, KEY, "Fire and medical calls have not been loaded yet", days
        )
        here = area(latitude, longitude, radius_miles)
        months = monthly_counts(cur, KEY, here)
        now = _by_group(cur, current, here)
        before = [_by_group(cur, period, here) for period in past]
        return FireCalls(
            source=source,
            period=current,
            radius_miles=radius_miles,
            nearby=NearbyCounts(
                **_counts(now.total(), past, [groups.total() for groups in before]),
                by_group={
                    group: GroupCounts(
                        calls=now[group],
                        past_average=average([groups[group] for groups in before]),
                    )
                    for group in get_args(Group)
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
            months=months,
            map=call_map(cur, KEY, here, months),
        )


def _counts(calls: int, past: list[Period], past_counts: list[int]) -> dict[str, Any]:
    return {
        "calls": calls,
        "past": [
            PastPeriod(**period.model_dump(), calls=n)
            for period, n in zip(past, past_counts, strict=True)
        ],
        "past_average": average(past_counts),
    }


def _by_group(
    cur: psycopg.Cursor, period: Period, here: dict[str, float]
) -> Counter[Group]:
    """Count the calls near a point in one period."""
    rows = cur.execute(
        f"""
        SELECT attributes ->> 'group' AS name, count(*) AS n
        FROM source_record
        WHERE dataset_key = %(key)s
          AND occurred_at >= %(start)s AND occurred_at < %(end)s
          AND {NEARBY_SQL}
        GROUP BY 1
        """,
        here | bounds(KEY, period),
    )
    return Counter({row["name"]: row["n"] for row in rows})
