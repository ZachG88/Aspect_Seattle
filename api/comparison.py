"""Count a dataset's records near a point, across the city and in past years."""

from collections.abc import Callable, Iterator
from contextlib import contextmanager
from datetime import date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import psycopg
from fastapi import HTTPException
from psycopg.rows import dict_row
from pydantic import BaseModel

from db import connect

PACIFIC = ZoneInfo("America/Los_Angeles")
METERS_PER_MILE = 1609.344
PAST_YEARS = 5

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


class Source(BaseModel):
    name: str
    publisher: str
    url: str
    last_updated: datetime
    source_updated_at: datetime | None
    last_attempt_failed: bool


@contextmanager
def snapshot() -> Iterator[psycopg.Cursor]:
    """Read in one transaction, so a refresh cannot land between two queries."""
    try:
        with connect() as conn, conn.transaction():
            conn.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
            yield conn.cursor(row_factory=dict_row)
    except psycopg.Error as error:
        raise HTTPException(503, "Database unavailable") from error


def is_loaded(cur: psycopg.Cursor, key: str) -> bool:
    return (
        cur.execute(
            "SELECT 1 FROM dataset_status WHERE key = %s AND last_updated IS NOT NULL",
            [key],
        ).fetchone()
        is not None
    )


# Comparisons take about a second and change only when data is loaded, so the
# last ones are kept, with the load times of what they were made from.
_kept: dict[str, tuple[tuple[datetime | None, ...], Any]] = {}


def keep[Figures](
    cur: psycopg.Cursor,
    name: str,
    made_from: tuple[str, ...],
    make: Callable[[psycopg.Cursor], Figures],
) -> Figures:
    """What `make` returns, made again only when a dataset it uses is reloaded."""
    loaded = {
        row["key"]: row["last_updated"]
        for row in cur.execute(
            "SELECT key, last_updated FROM dataset_status WHERE key = ANY (%s)",
            [list(made_from)],
        ).fetchall()
    }
    version = tuple(loaded.get(key) for key in made_from)
    kept = _kept.get(name)
    if kept is None or kept[0] != version:
        kept = _kept[name] = (version, make(cur))
    return kept[1]


def known_neighborhood(cur: psycopg.Cursor, name: str) -> None:
    """Refuse a name that is not on the list."""
    if not is_loaded(cur, "neighborhoods"):
        raise HTTPException(503, "Neighborhoods have not been loaded yet")
    if not cur.execute("SELECT 1 FROM neighborhood WHERE name = %s", [name]).fetchone():
        raise HTTPException(404, "There is no neighborhood with this name")


def load_source(
    cur: psycopg.Cursor, key: str, not_loaded: str, days: int
) -> tuple[Source, Period, list[Period]]:
    """The dataset's source, its last `days` days and the same dates in past years.

    Past periods the source does not fully cover are left out.
    """
    row = cur.execute("SELECT * FROM dataset_status WHERE key = %s", [key]).fetchone()
    if row is None or row["last_updated"] is None:
        raise HTTPException(503, not_loaded)

    current, *past = covered_periods(row["covers_from"], row["covers_to"], days)
    source = Source(
        name=row["name"],
        publisher=row["publisher"],
        url=row["source_url"],
        last_updated=row["last_updated"],
        source_updated_at=row["source_updated_at"],
        last_attempt_failed=row["last_attempt_status"] == "failed",
    )
    return source, current, past


def area(latitude: float, longitude: float, radius_miles: float) -> dict[str, float]:
    """The parameters NEARBY_SQL needs."""
    return {
        "latitude": latitude,
        "longitude": longitude,
        "meters": radius_miles * METERS_PER_MILE,
    }


def covered_periods(
    covers_from: datetime, covers_to: datetime, days: int
) -> list[Period]:
    """The last `days` days, then the same dates in each fully covered past year."""
    covered_from = covers_from.astimezone(PACIFIC).date()
    end = covers_to.astimezone(PACIFIC).date()
    return [
        period
        for years in range(PAST_YEARS + 1)
        if (period := period_before(end, days, years)).first_day >= covered_from
    ]


def period_before(end: date, days: int, years_ago: int) -> Period:
    """The `days` days before `end`, moved back by whole years."""
    try:
        end = end.replace(year=end.year - years_ago)
    except ValueError:  # 29 February in a year without one
        end = end.replace(year=end.year - years_ago, day=28)
    return Period(
        first_day=end - timedelta(days=days), last_day=end - timedelta(days=1)
    )


def bounds(key: str, period: Period) -> dict[str, Any]:
    """The query parameters for one dataset's records in one period."""

    def midnight(day: date) -> datetime:
        return datetime(day.year, day.month, day.day, tzinfo=PACIFIC)

    return {
        "key": key,
        "start": midnight(period.first_day),
        "end": midnight(period.last_day + timedelta(days=1)),
    }


def count(
    cur: psycopg.Cursor, key: str, period: Period, where: str, params: dict[str, Any]
) -> int:
    return cur.execute(
        f"""
        SELECT count(*) AS n FROM source_record
        WHERE dataset_key = %(key)s
          AND occurred_at >= %(start)s AND occurred_at < %(end)s
          AND {where}
        """,
        params | bounds(key, period),
    ).fetchone()["n"]


def average(counts: list[int]) -> float | None:
    return round(sum(counts) / len(counts), 1) if counts else None
