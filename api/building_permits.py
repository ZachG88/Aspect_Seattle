"""Building permits issued near a point, compared with the city and the past."""

from datetime import date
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

KEY = "building_permits"
NOT_LOADED = "Building permits have not been loaded yet"

Kind = Literal["new_building", "alteration", "demolition", "other"]

KIND_SQL = """
    CASE
        WHEN attributes ->> 'permittypemapped' = 'Demolition' THEN 'demolition'
        WHEN attributes ->> 'permittypemapped' = 'Building'
             AND attributes ->> 'permittypedesc' = 'New' THEN 'new_building'
        -- The source spells it "Improvment".
        WHEN attributes ->> 'permittypemapped' = 'Building'
             AND attributes ->> 'permittypedesc'
                 IN ('Addition/Alteration', 'Tenant Improvment') THEN 'alteration'
        ELSE 'other'
    END
"""


# What the site shows for each permit.
PERMIT_SQL = f"""
    source_id AS number,
    (occurred_at AT TIME ZONE 'America/Los_Angeles')::date AS issued_on,
    {KIND_SQL} AS kind,
    coalesce(attributes ->> 'permittypedesc',
             attributes ->> 'permittypemapped') AS type,
    attributes ->> 'statuscurrent' AS status,
    attributes ->> 'originaladdress1' AS address,
    attributes ->> 'link' AS url,
    ST_Y(location::geometry) AS latitude,
    ST_X(location::geometry) AS longitude
"""


class PastPeriod(Period):
    issued: int


class Counts(BaseModel):
    issued: int
    past: list[PastPeriod]
    past_average: float | None


class NearbyCounts(Counts):
    by_kind: dict[Kind, int]


class Permit(BaseModel):
    number: str
    issued_on: date
    kind: Kind
    type: str | None
    status: str | None
    address: str | None
    url: str | None
    latitude: float
    longitude: float


class BuildingPermits(BaseModel):
    source: Source
    period: Period
    radius_miles: float
    nearby: NearbyCounts
    citywide: Counts
    citywide_without_location: int
    months: list[Month]
    permits: list[Permit]


@router.get("/building-permits")
def building_permits(
    latitude: Annotated[float, Query(ge=-90, le=90)],
    longitude: Annotated[float, Query(ge=-180, le=180)],
    radius_miles: Annotated[float, Query(ge=0.1, le=2)] = 0.5,
    days: Annotated[int, Query(ge=1, le=365)] = 90,
) -> BuildingPermits:
    """Permits issued in the last `days` days the source fully covers.

    `past` holds the same dates in each of the previous five years.
    `citywide_without_location` permits cannot appear in any nearby count.
    `months` holds the last 60 full months, whatever `days` is.
    """
    with snapshot() as cur:
        return _report(cur, latitude, longitude, radius_miles, days)


def _report(
    cur: psycopg.Cursor,
    latitude: float,
    longitude: float,
    radius_miles: float,
    days: int,
) -> BuildingPermits:
    source, current, past = load_source(cur, KEY, NOT_LOADED, days)
    here = area(latitude, longitude, radius_miles)

    permits = cur.execute(
        f"""
        SELECT {PERMIT_SQL}
        FROM source_record
        WHERE dataset_key = %(key)s
          AND occurred_at >= %(start)s AND occurred_at < %(end)s
          AND {NEARBY_SQL}
        ORDER BY occurred_at DESC, source_id
        """,
        here | bounds(KEY, current),
    ).fetchall()

    by_kind: dict[Kind, int] = {
        "new_building": 0,
        "alteration": 0,
        "demolition": 0,
        "other": 0,
    }
    for permit in permits:
        by_kind[permit["kind"]] += 1

    return BuildingPermits(
        source=source,
        period=current,
        radius_miles=radius_miles,
        nearby=NearbyCounts(
            issued=len(permits),
            by_kind=by_kind,
            **_past(cur, past, NEARBY_SQL, here),
        ),
        citywide=Counts(
            issued=count(cur, KEY, current, "true", {}),
            **_past(cur, past, "true", {}),
        ),
        citywide_without_location=count(cur, KEY, current, "location IS NULL", {}),
        months=monthly_counts(cur, KEY, here),
        permits=[Permit(**permit) for permit in permits],
    )


def _past(
    cur: psycopg.Cursor, periods: list[Period], where: str, params: dict[str, Any]
) -> dict[str, Any]:
    past = [
        PastPeriod(**p.model_dump(), issued=count(cur, KEY, p, where, params))
        for p in periods
    ]
    return {"past": past, "past_average": average([p.issued for p in past])}
