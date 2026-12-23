"""Monthly counts for the last five years, for the trend chart on each card."""

from datetime import date, timedelta
from typing import Any

import psycopg
from pydantic import BaseModel

from api.comparison import NEARBY_SQL, PACIFIC, Period, bounds

MONTHS = 60


class Month(BaseModel):
    first_day: date
    nearby: int
    citywide: int


def monthly_counts(
    cur: psycopg.Cursor, key: str, here: dict[str, float], where: str = "true"
) -> list[Month]:
    """The last 60 calendar months, oldest first, that the source fully covers.

    The unfinished month is left out. A covered month with no records is a real
    zero. `here` comes from `area`, `where` limits which of the dataset's
    records count, and `cur` must return rows as dictionaries.
    """
    covered = cur.execute(
        "SELECT covers_from, covers_to FROM dataset_status WHERE key = %s", [key]
    ).fetchone()
    covered_from = covered["covers_from"].astimezone(PACIFIC).date()
    # covers_to is the first moment not covered, so its month is unfinished.
    end = covered["covers_to"].astimezone(PACIFIC).date().replace(day=1)
    months = [
        month
        for back in range(MONTHS, 0, -1)
        if (month := _months_before(end, back)) >= covered_from
    ]
    if not months:
        return []
    period = Period(first_day=months[0], last_day=end - timedelta(days=1))
    params = here | bounds(key, period)
    citywide = _by_month(cur, where, params)
    # A query of its own, so the location index saves measuring every distance.
    nearby = _by_month(cur, f"({where}) AND {NEARBY_SQL}", params)
    return [
        Month(
            first_day=month,
            nearby=nearby.get(month, 0),
            citywide=citywide.get(month, 0),
        )
        for month in months
    ]


def _by_month(
    cur: psycopg.Cursor, where: str, params: dict[str, Any]
) -> dict[date, int]:
    rows = cur.execute(
        f"""
        SELECT
            date_trunc('month', occurred_at AT TIME ZONE 'America/Los_Angeles')::date
                AS first_day,
            count(*) AS n
        FROM source_record
        WHERE dataset_key = %(key)s
          AND occurred_at >= %(start)s AND occurred_at < %(end)s
          AND ({where})
        GROUP BY 1
        """,
        params,
    ).fetchall()
    return {row["first_day"]: row["n"] for row in rows}


def _months_before(month: date, count: int) -> date:
    years, index = divmod(month.year * 12 + month.month - 1 - count, 12)
    return date(years, index + 1, 1)
