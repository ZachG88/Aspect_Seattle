"""Scheduled transit near a point, compared with a sample of Seattle addresses.

docs/data-sources.md says how each measure is counted.
"""

import json
from datetime import date, datetime, timedelta
from typing import Annotated, Any

import psycopg
from fastapi import APIRouter, HTTPException, Query, Response
from pydantic import BaseModel

from api.comparison import METERS_PER_MILE, PACIFIC, Period, Source, snapshot
from db.transit import MEASURES_SQL, METERS, NEARBY_SQL

router = APIRouter()

KEY = "transit"
WEEKEND = "(saturday + sunday) / 2.0"


class TransitSource(Source):
    attribution: str | None


class TypicalDays(BaseModel):
    """The dates counted. Each stands for others of its kind."""

    weekday: date
    saturday: date
    sunday: date


class Measures(BaseModel):
    weekday: int
    weekday_evening: int
    weekend: float
    """Trips per weekend day: the average of the Saturday and the Sunday."""
    frequent_routes: int


class Citywide(Measures):
    """The middle value of each measure among the sampled addresses."""

    addresses: int


class Hour(BaseModel):
    """Trips by the clock hour in which each first leaves a nearby stop."""

    hour: int
    weekday: int
    weekend: float


class Route(BaseModel):
    """Saturday and Sunday are kept, because some routes differ a lot."""

    name: str
    agency: str
    mode: str
    frequent: bool
    weekday: int
    weekend: float
    saturday: int
    sunday: int


class Stop(BaseModel):
    name: str
    latitude: float
    longitude: float
    modes: list[str]
    routes: list[str]


class RouteLine(BaseModel):
    name: str
    agency: str
    mode: str
    frequent: bool
    """Whether it is frequent at any stop near a Seattle address."""
    line: dict[str, Any]
    """A GeoJSON MultiLineString with fewer points than the agency's."""


class Service(BaseModel):
    """The schedules that every figure comes from."""

    source: TransitSource
    schedule: Period
    schedule_ended: bool
    typical_days: TypicalDays


class Transit(Service):
    radius_miles: float
    nearby: Measures
    citywide: Citywide
    hours: list[Hour]
    routes: list[Route]
    stops: list[Stop]


class RouteLines(Service):
    routes: list[RouteLine]


@router.get("/transit")
def transit(
    latitude: Annotated[float, Query(ge=-90, le=90)],
    longitude: Annotated[float, Query(ge=-180, le=180)],
) -> Transit:
    """Trips someone can board within half a mile on typical days.

    The distance is fixed, because the citywide figures are worked out for it
    in advance. These are planned trips, not a record of what ran. `hours` runs
    from 4 AM to 3 AM and adds up to the weekday and weekend figures.
    """
    point = {"latitude": latitude, "longitude": longitude}
    with snapshot() as cur:
        return _report(cur, point)


@router.get("/route-lines")
def route_lines(response: Response) -> RouteLines:
    """Where every route that serves Seattle runs, including outside the city.

    A route is left out if its agency publishes no line for it.
    """
    with snapshot() as cur:
        lines = RouteLines(
            **service(cur).model_dump(),
            routes=[
                RouteLine(**row | {"line": json.loads(row["line"])})
                for row in cur.execute(
                    """
                    SELECT route_name AS name, agency, mode, frequent,
                           ST_AsGeoJSON(line, 5) AS line
                    FROM transit_route
                    ORDER BY route_name COLLATE "C", agency, feed, route_id
                    """
                )
            ],
        )
    response.headers["Cache-Control"] = "public, max-age=3600"
    return lines


def _report(cur: psycopg.Cursor, point: dict[str, float]) -> Transit:
    return Transit(
        **service(cur).model_dump(),
        radius_miles=METERS / METERS_PER_MILE,
        nearby=Measures(**_nearby(cur, point)),
        citywide=Citywide(**citywide(cur)),
        hours=[Hour(**row) for row in _hours(cur, point)],
        routes=[Route(**row) for row in _routes(cur, point)],
        stops=[Stop(**row) for row in _stops(cur, point)],
    )


def service(cur: psycopg.Cursor) -> Service:
    source = cur.execute(
        "SELECT * FROM dataset_status WHERE key = %s", [KEY]
    ).fetchone()
    if source is None or source["last_updated"] is None:
        raise HTTPException(503, "Transit schedules have not been loaded yet")

    schedule = Period(
        first_day=source["covers_from"].astimezone(PACIFIC).date(),
        last_day=source["covers_to"].astimezone(PACIFIC).date() - timedelta(days=1),
    )
    days = cur.execute(
        "SELECT DISTINCT day_type, service_date FROM transit_trip"
    ).fetchall()
    return Service(
        source=TransitSource(
            name=source["name"],
            publisher=source["publisher"],
            url=source["source_url"],
            attribution=source["attribution"],
            last_updated=source["last_updated"],
            source_updated_at=source["source_updated_at"],
            last_attempt_failed=source["last_attempt_status"] == "failed",
        ),
        schedule=schedule,
        schedule_ended=schedule.last_day < datetime.now(PACIFIC).date(),
        typical_days=TypicalDays(
            **{row["day_type"]: row["service_date"] for row in days}
        ),
    )


def _nearby(cur: psycopg.Cursor, point: dict[str, float]) -> dict[str, Any]:
    return cur.execute(
        f"SELECT *, {WEEKEND} AS weekend FROM ({MEASURES_SQL}) AS measures", point
    ).fetchone()


def citywide(cur: psycopg.Cursor) -> dict[str, Any]:
    """Each address's own weekend average comes first, then the middle one."""
    middle = ", ".join(
        f"percentile_disc(0.5) WITHIN GROUP (ORDER BY {name}) AS {name}"
        for name in Measures.model_fields
    )
    return cur.execute(
        f"""
        SELECT count(*) AS addresses, {middle}
        FROM (SELECT *, {WEEKEND} AS weekend FROM transit_sample) AS sample
        """
    ).fetchone()


def _hours(cur: psycopg.Cursor, point: dict[str, float]) -> list[dict[str, Any]]:
    """All 24 hours, starting at 4 AM so that the night is not split in two."""
    return cur.execute(
        f"""
        WITH {NEARBY_SQL}, trips AS (
            -- 25:10 on a service day is 1 AM on the clock.
            SELECT day_type, min(departs_at) / 3600 %% 24 AS hour
            FROM nearby
            GROUP BY day_type, feed, vehicle_trip
        ), counted AS (
            SELECT
                hour,
                count(*) FILTER (WHERE day_type = 'weekday') AS weekday,
                count(*) FILTER (WHERE day_type = 'saturday') AS saturday,
                count(*) FILTER (WHERE day_type = 'sunday') AS sunday
            FROM generate_series(0, 23) AS hour LEFT JOIN trips USING (hour)
            GROUP BY hour
        )
        SELECT *, {WEEKEND} AS weekend FROM counted
        ORDER BY (hour + 20) %% 24
        """,
        point,
    ).fetchall()


def _routes(cur: psycopg.Cursor, point: dict[str, float]) -> list[dict[str, Any]]:
    """Every route nearby, the most weekday trips first."""
    return cur.execute(
        f"""
        WITH {NEARBY_SQL}, trips AS (
            SELECT DISTINCT feed, route_id, day_type, vehicle_trip FROM nearby
        ), named AS (
            SELECT DISTINCT feed, route_id, route_name, agency, mode
            FROM transit_trip
        ), counted AS (
            SELECT
                route_name AS name, agency, mode,
                (feed, route_id) IN (SELECT feed, route_id FROM frequent) AS frequent,
                count(*) FILTER (WHERE day_type = 'weekday') AS weekday,
                count(*) FILTER (WHERE day_type = 'saturday') AS saturday,
                count(*) FILTER (WHERE day_type = 'sunday') AS sunday
            FROM trips JOIN named USING (feed, route_id)
            GROUP BY feed, route_id, route_name, agency, mode
        )
        SELECT *, {WEEKEND} AS weekend FROM counted
        ORDER BY weekday DESC, name COLLATE "C", agency
        """,
        point,
    ).fetchall()


def _stops(cur: psycopg.Cursor, point: dict[str, float]) -> list[dict[str, Any]]:
    """Every stop nearby, the closest first.

    COLLATE "C" gives the same order on every database.
    """
    return cur.execute(
        f"""
        WITH {NEARBY_SQL}, named AS (
            SELECT DISTINCT feed, route_id, route_name, mode FROM transit_trip
        ), served AS (
            SELECT stop_id,
                   array_agg(DISTINCT mode ORDER BY mode) AS modes,
                   array_agg(DISTINCT route_name COLLATE "C") AS routes
            FROM (SELECT DISTINCT stop_id, feed, route_id FROM nearby) AS n
            JOIN named USING (feed, route_id)
            GROUP BY stop_id
        )
        SELECT s.name, modes, routes,
               ST_Y(location::geometry) AS latitude,
               ST_X(location::geometry) AS longitude
        FROM served JOIN transit_stop AS s ON s.id = stop_id
        ORDER BY location <-> ST_SetSRID(
            ST_MakePoint(%(longitude)s, %(latitude)s), 4326
        )::geography, s.id
        """,
        point,
    ).fetchall()
