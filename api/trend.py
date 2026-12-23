"""Monthly counts for the last five years, for the trend chart on each card."""

from datetime import date, datetime
from typing import Any
from zoneinfo import ZoneInfo

import psycopg
from pydantic import BaseModel

PACIFIC = ZoneInfo("America/Los_Angeles")
MONTHS = 60


class Month(BaseModel):
    first_day: date
    nearby: int
    citywide: int


def monthly_counts(
    cur: psycopg.Cursor,
    key: str,
    covered_from: date,
    covered_to: date,
    nearby_sql: str,
    area: dict[str, Any],
    where: str = "true",
) -> list[Month]:
    """The last 60 calendar months, oldest first, that the source fully covers.

    `covered_to` is the first day not covered, so the month it falls in is left
    out. A covered month with no records is a real zero. `where` limits which of
    the dataset's records count, and `cur` must return rows as dictionaries.
    """
    end = covered_to.replace(day=1)
    months = [
        month
        for back in range(MONTHS, 0, -1)
        if (month := _months_before(end, back)) >= covered_from
    ]
    if not months:
        return []
    rows = cur.execute(
        f"""
        SELECT
            date_trunc('month', occurred_at AT TIME ZONE 'America/Los_Angeles')::date
                AS first_day,
            count(*) AS citywide,
            count(*) FILTER (WHERE {nearby_sql}) AS nearby
        FROM source_record
        WHERE dataset_key = %(key)s
          AND occurred_at >= %(start)s AND occurred_at < %(end)s
          AND {where}
        GROUP BY 1
        """,
        area | {"key": key, "start": _midnight(months[0]), "end": _midnight(end)},
    ).fetchall()
    counted = {row["first_day"]: Month(**row) for row in rows}
    return [
        counted.get(month, Month(first_day=month, nearby=0, citywide=0))
        for month in months
    ]


def _months_before(month: date, count: int) -> date:
    years, index = divmod(month.year * 12 + month.month - 1 - count, 12)
    return date(years, index + 1, 1)


def _midnight(day: date) -> datetime:
    return datetime(day.year, day.month, day.day, tzinfo=PACIFIC)
