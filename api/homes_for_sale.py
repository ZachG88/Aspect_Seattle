"""Homes for sale in a place's zip code and across the city, by month.

The source counts whole zip codes, so these cannot be measured within a
distance.
"""

from datetime import datetime
from typing import Annotated

import psycopg
from fastapi import APIRouter, Query
from pydantic import BaseModel

from api.comparison import (
    METERS_PER_MILE,
    PACIFIC,
    PAST_YEARS,
    Source,
    load_source,
    snapshot,
)

router = APIRouter()

KEY = "homes_for_sale"
NOT_LOADED = "Homes for sale have not been loaded yet"
CITY = "Seattle"
# The city lists an address for nearly every building, so a point in Seattle is
# this close to one.
NEAREST_MILES = 0.5


class Month(BaseModel):
    year: int
    month: int
    homes: int | None
    """Listed for sale on at least one day of the month. Null when not given."""


class Zip(BaseModel):
    zip: str
    months: list[Month]


class HomesForSale(BaseModel):
    source: Source
    zip: Zip | None
    """The zip code of the nearest Seattle address, or null if none is near."""
    citywide: list[Month]
    """The latest month first, then the same month in up to five past years. The
    zip code's `months` match."""


@router.get("/homes-for-sale")
def homes_for_sale(
    latitude: Annotated[float, Query(ge=-90, le=90)],
    longitude: Annotated[float, Query(ge=-180, le=180)],
) -> HomesForSale:
    """Homes listed for sale in the latest month and the same month before."""
    with snapshot() as cur:
        source, _, _ = load_source(cur, KEY, NOT_LOADED, 0)
        starts, ends = (
            cur.execute(
                "SELECT covers_from, covers_to FROM dataset_status WHERE key = %s",
                [KEY],
            )
            .fetchone()
            .values()
        )
        months = _months(starts.astimezone(PACIFIC), ends.astimezone(PACIFIC))
        nearest = cur.execute(
            """
            SELECT attributes ->> 'zip' AS zip FROM source_record
            WHERE dataset_key = 'addresses' AND ST_DWithin(
                location,
                ST_SetSRID(ST_MakePoint(%(longitude)s, %(latitude)s), 4326)::geography,
                %(meters)s
            )
            ORDER BY location <-> ST_SetSRID(
                ST_MakePoint(%(longitude)s, %(latitude)s), 4326
            )::geography
            LIMIT 1
            """,
            {
                "latitude": latitude,
                "longitude": longitude,
                "meters": NEAREST_MILES * METERS_PER_MILE,
            },
        ).fetchone()
        code = nearest and nearest["zip"]
        return HomesForSale(
            source=source,
            zip=Zip(zip=code, months=_counts(cur, code, months)) if code else None,
            citywide=_counts(cur, CITY, months),
        )


def _months(starts: datetime, ends: datetime) -> list[datetime]:
    """The last covered month, then the same one in each covered past year."""
    last = (
        ends.replace(year=ends.year - 1, month=12)
        if ends.month == 1
        else ends.replace(month=ends.month - 1)
    )
    past = (last.replace(year=last.year - ago) for ago in range(PAST_YEARS + 1))
    return [month for month in past if month >= starts]


def _counts(cur: psycopg.Cursor, area: str, months: list[datetime]) -> list[Month]:
    rows = cur.execute(
        """
        SELECT occurred_at, (attributes ->> 'homes')::int AS homes
        FROM source_record
        WHERE dataset_key = %s AND source_id = ANY (%s)
        """,
        [KEY, [f"{area} {month:%Y-%m}" for month in months]],
    ).fetchall()
    found = {row["occurred_at"].astimezone(PACIFIC): row["homes"] for row in rows}
    return [
        Month(year=month.year, month=month.month, homes=found.get(month))
        for month in months
    ]
