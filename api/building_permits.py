"""Building permits issued near a point, compared with the city and the past."""

from datetime import date, datetime, timedelta
from typing import Annotated, Any, Literal
from zoneinfo import ZoneInfo

import psycopg
from fastapi import APIRouter, HTTPException, Query
from psycopg.rows import dict_row
from pydantic import BaseModel

from api.trend import Month, monthly_counts
from db import connect

router = APIRouter()

KEY = "building_permits"
PACIFIC = ZoneInfo("America/Los_Angeles")
METERS_PER_MILE = 1609.344
PAST_YEARS = 5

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

NEARBY_SQL = """
    ST_DWithin(
        location,
        ST_SetSRID(ST_MakePoint(%(longitude)s, %(latitude)s), 4326)::geography,
        %(meters)s
    )
"""


class Period(BaseModel):
    """Whole days in Seattle, including both the first and the last."""

    first_day: date
    last_day: date


class PastPeriod(Period):
    issued: int


class Counts(BaseModel):
    issued: int
    past: list[PastPeriod]
    past_average: float | None


class NearbyCounts(Counts):
    by_kind: dict[Kind, int]


class Source(BaseModel):
    name: str
    publisher: str
    url: str
    last_updated: datetime
    source_updated_at: datetime | None
    last_attempt_failed: bool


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
    try:
        # One transaction, so a refresh cannot land between two queries.
        with connect() as conn, conn.transaction():
            conn.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
            return _report(conn, latitude, longitude, radius_miles, days)
    except psycopg.Error as error:
        raise HTTPException(503, "Database unavailable") from error


def _report(
    conn: psycopg.Connection,
    latitude: float,
    longitude: float,
    radius_miles: float,
    days: int,
) -> BuildingPermits:
    cur = conn.cursor(row_factory=dict_row)
    source = cur.execute(
        "SELECT * FROM dataset_status WHERE key = %s", [KEY]
    ).fetchone()
    if source is None or source["last_updated"] is None:
        raise HTTPException(503, "Building permits have not been loaded yet")

    covered_from = source["covers_from"].astimezone(PACIFIC).date()
    end = source["covers_to"].astimezone(PACIFIC).date()
    current, *past = [
        period
        for years in range(PAST_YEARS + 1)
        if (period := _period(end, days, years)).first_day >= covered_from
    ]
    area = {
        "latitude": latitude,
        "longitude": longitude,
        "meters": radius_miles * METERS_PER_MILE,
    }

    permits = cur.execute(
        f"""
        SELECT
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
        FROM source_record
        WHERE dataset_key = %(key)s
          AND occurred_at >= %(start)s AND occurred_at < %(end)s
          AND {NEARBY_SQL}
        ORDER BY occurred_at DESC, source_id
        """,
        area | _bounds(current),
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
        source=Source(
            name=source["name"],
            publisher=source["publisher"],
            url=source["source_url"],
            last_updated=source["last_updated"],
            source_updated_at=source["source_updated_at"],
            last_attempt_failed=source["last_attempt_status"] == "failed",
        ),
        period=current,
        radius_miles=radius_miles,
        nearby=NearbyCounts(
            issued=len(permits),
            by_kind=by_kind,
            **_past(cur, past, NEARBY_SQL, area),
        ),
        citywide=Counts(
            issued=_count(cur, current, "true", {}),
            **_past(cur, past, "true", {}),
        ),
        citywide_without_location=_count(cur, current, "location IS NULL", {}),
        months=monthly_counts(cur, KEY, covered_from, end, NEARBY_SQL, area),
        permits=[Permit(**permit) for permit in permits],
    )


def _period(end: date, days: int, years_ago: int) -> Period:
    """The `days` days before `end`, moved back by whole years."""
    try:
        end = end.replace(year=end.year - years_ago)
    except ValueError:  # 29 February in a year without one
        end = end.replace(year=end.year - years_ago, day=28)
    return Period(
        first_day=end - timedelta(days=days), last_day=end - timedelta(days=1)
    )


def _bounds(period: Period) -> dict[str, Any]:
    def midnight(day: date) -> datetime:
        return datetime(day.year, day.month, day.day, tzinfo=PACIFIC)

    return {
        "key": KEY,
        "start": midnight(period.first_day),
        "end": midnight(period.last_day + timedelta(days=1)),
    }


def _count(
    cur: psycopg.Cursor, period: Period, where: str, params: dict[str, Any]
) -> int:
    return cur.execute(
        f"""
        SELECT count(*) AS n FROM source_record
        WHERE dataset_key = %(key)s
          AND occurred_at >= %(start)s AND occurred_at < %(end)s
          AND {where}
        """,
        params | _bounds(period),
    ).fetchone()["n"]


def _past(
    cur: psycopg.Cursor, periods: list[Period], where: str, params: dict[str, Any]
) -> dict[str, Any]:
    past = [
        PastPeriod(**p.model_dump(), issued=_count(cur, p, where, params))
        for p in periods
    ]
    average = round(sum(p.issued for p in past) / len(past), 1) if past else None
    return {"past": past, "past_average": average}
