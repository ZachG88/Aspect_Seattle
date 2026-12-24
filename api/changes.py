"""What changed near a point, and whether that is unusual for Seattle.

docs/data-sources.md gives the rule. Transit is left out, because schedules have
no past to compare with.
"""

from collections import Counter
from dataclasses import dataclass
from typing import Annotated, Literal

import psycopg
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from api import building_permits, street_conditions
from api.comparison import (
    NEARBY_SQL,
    Period,
    Source,
    area,
    average,
    bounds,
    is_loaded,
    load_source,
    snapshot,
)

router = APIRouter()

PERIOD_DAYS = (30, 60, 90, 365)
# The stored citywide ranges are measured at this distance, so it is fixed.
RADIUS_MILES = 0.5
# With fewer than this in a usual year, a few records look like a big change.
MIN_USUAL = 10

LayerKey = Literal["building_permits", "service_requests", "fire_calls"]
Verdict = Literal["unusual_rise", "unusual_drop", "typical", "too_few"]


@dataclass(frozen=True)
class Layer:
    kind_sql: str
    """What each record is, in the source's or our own words."""
    kinds: dict[str, str]
    """The name to report for each kind, in the order that breaks ties."""


LAYERS: dict[LayerKey, Layer] = {
    "service_requests": Layer("attributes ->> 'type'", dict(street_conditions.TOPICS)),
    "fire_calls": Layer(
        "attributes ->> 'group'", {k: k for k in ("medical", "fire", "other")}
    ),
    "building_permits": Layer(
        building_permits.KIND_SQL,
        {k: k for k in ("new_building", "alteration", "demolition", "other")},
    ),
}


class Kind(BaseModel):
    """The kind of record whose count is furthest from its past average."""

    name: str
    count: int
    past_average: float
    tied: bool
    """Whether another kind is exactly as far from its average, the same way."""


class CitywideRange(BaseModel):
    """Changes at a sample of Seattle addresses: 8 in 10 are from low to high."""

    low: float
    middle: float
    high: float
    addresses: int


class Change(BaseModel):
    days: int
    period: Period
    count: int
    past: list[int]
    """The same dates in each past year the source covers, newest first."""
    past_average: float | None
    change: float | None
    """The change from the past average: -0.5 means half as many."""
    citywide: CitywideRange | None
    verdict: Verdict | None
    """None when there is no citywide range to judge by."""
    biggest_difference: Kind | None


class LayerChanges(BaseModel):
    key: LayerKey
    source: Source
    periods: list[Change]


class Changes(BaseModel):
    radius_miles: float
    layers: list[LayerChanges]
    not_loaded: list[LayerKey]


@router.get("/changes")
def changes(
    latitude: Annotated[float, Query(ge=-90, le=90)],
    longitude: Annotated[float, Query(ge=-180, le=180)],
) -> Changes:
    """Counts within half a mile over 30, 60, 90 and 365 days, against past years.

    `citywide` and `verdict` compare the change with a sample of Seattle
    addresses. Transit is not here, because schedules have no past.
    """
    here = area(latitude, longitude, RADIUS_MILES)
    layers: list[LayerChanges] = []
    not_loaded: list[LayerKey] = []
    with snapshot() as cur:
        for key in LAYERS:
            if is_loaded(cur, key):
                layers.append(_layer(cur, key, here))
            else:
                not_loaded.append(key)
    if not layers:
        raise HTTPException(503, "No data has been loaded yet")
    return Changes(radius_miles=RADIUS_MILES, layers=layers, not_loaded=not_loaded)


def relative_change(count: int, past: list[int]) -> float | None:
    """The change from the past average, or None if that is too small to judge."""
    if not past or sum(past) / len(past) < MIN_USUAL:
        return None
    return count / (sum(past) / len(past)) - 1


def judge(
    count: int, past: list[int], citywide: CitywideRange | None
) -> Verdict | None:
    """Unusual means outside every past year, and beyond 9 in 10 addresses."""
    change = relative_change(count, past)
    if change is None:
        return "too_few"
    if citywide is None:
        return None
    if count > max(past) and change > 0 and change >= citywide.high:
        return "unusual_rise"
    if count < min(past) and change < 0 and change <= citywide.low:
        return "unusual_drop"
    return "typical"


def _layer(cur: psycopg.Cursor, key: LayerKey, here: dict[str, float]) -> LayerChanges:
    ranges = {
        row.pop("days"): CitywideRange(**row)
        for row in cur.execute(
            "SELECT days, low, middle, high, addresses FROM change_range"
            " WHERE dataset_key = %s",
            [key],
        ).fetchall()
    }
    changes = []
    for days in PERIOD_DAYS:
        source, current, past = load_source(cur, key, "Not loaded", days)
        now, *before = _by_kind(cur, key, [current, *past], here)
        past_counts = [kinds.total() for kinds in before]
        change = relative_change(now.total(), past_counts)
        citywide = ranges.get(days)
        changes.append(
            Change(
                days=days,
                period=current,
                count=now.total(),
                past=past_counts,
                past_average=average(past_counts),
                change=change,
                citywide=citywide,
                verdict=judge(now.total(), past_counts, citywide),
                biggest_difference=_biggest(key, now, before),
            )
        )
    return LayerChanges(key=key, source=source, periods=changes)


def _by_kind(
    cur: psycopg.Cursor, key: LayerKey, periods: list[Period], here: dict[str, float]
) -> list[Counter[str]]:
    """Count the records near a point in each period, by kind."""
    limits = [bounds(key, period) for period in periods]
    rows = cur.execute(
        f"""
        SELECT n, {LAYERS[key].kind_sql} AS kind, count(*) AS records
        FROM source_record
        JOIN unnest(%(starts)s::timestamptz[], %(ends)s::timestamptz[])
            WITH ORDINALITY AS period (first_moment, end_moment, n)
          ON occurred_at >= first_moment AND occurred_at < end_moment
        WHERE dataset_key = %(key)s AND {NEARBY_SQL}
        GROUP BY 1, 2
        """,
        here
        | {
            "key": key,
            "starts": [limit["start"] for limit in limits],
            "ends": [limit["end"] for limit in limits],
        },
    )
    counts: list[Counter[str]] = [Counter() for _ in periods]
    for row in rows:
        counts[row["n"] - 1][LAYERS[key].kinds[row["kind"]]] += row["records"]
    return counts


def _biggest(
    key: LayerKey, now: Counter[str], before: list[Counter[str]]
) -> Kind | None:
    if not before:
        return None
    averages = {
        kind: sum(kinds[kind] for kinds in before) / len(before)
        for kind in LAYERS[key].kinds.values()
    }
    kind = max(averages, key=lambda k: abs(now[k] - averages[k]))
    if now[kind] == averages[kind]:
        return None
    # In whole records over all the past years, so rounding cannot hide a tie.
    moves = {
        k: now[k] * len(before) - sum(kinds[k] for kinds in before) for k in averages
    }
    return Kind(
        name=kind,
        count=now[kind],
        past_average=round(averages[kind], 1),
        tied=list(moves.values()).count(moves[kind]) > 1,
    )
