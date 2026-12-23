"""Apartment rents and vacancy in the census tract around a point.

The city gives one figure for each tract and year, so these cannot be measured
within a distance. docs/data-sources.md says what they cover.
"""

from typing import Annotated, Any

import psycopg
from fastapi import APIRouter, Query
from pydantic import BaseModel

from api.comparison import PAST_YEARS, Source, load_source, snapshot

router = APIRouter()

KEY = "rents"
NOT_LOADED = "Apartment rents have not been loaded yet"


class Rents(BaseModel):
    rent: int
    """Median monthly rent of an apartment in dollars, not adjusted for inflation."""
    rent_per_square_foot: float
    vacancy: float
    """The share of apartments that are empty, from 0 to 1."""


class TractRents(Rents):
    apartments: int
    """In the buildings the figures come from, each with 5 or more."""
    buildings: int


class CityRents(Rents):
    """The middle value of each measure among the tracts that have figures."""

    tracts: int


class TractYear(BaseModel):
    year: int
    figures: TractRents | None
    """Null when the city gives none for the tract."""


class CityYear(BaseModel):
    year: int
    figures: CityRents


class Tract(BaseModel):
    name: str
    years: list[TractYear]


class ApartmentRents(BaseModel):
    source: Source
    tract: Tract | None
    """Null when the point is in no Seattle census tract."""
    citywide: list[CityYear]
    """The latest year first, then up to five before it. A tract's `years` match."""


@router.get("/rents")
def rents(
    latitude: Annotated[float, Query(ge=-90, le=90)],
    longitude: Annotated[float, Query(ge=-180, le=180)],
) -> ApartmentRents:
    """Rent and vacancy in the point's census tract, beside the middle tract's.

    They cover buildings of 5 or more apartments, and are for a whole year.
    """
    with snapshot() as cur:
        source, _, _ = load_source(cur, KEY, NOT_LOADED, 0)
        citywide = _citywide(cur)
        tract = cur.execute(
            """
            SELECT geoid, name FROM census_tract
            WHERE ST_Covers(outline, ST_SetSRID(
                ST_MakePoint(%(longitude)s, %(latitude)s), 4326
            ))
            -- A point on a shared border is in both.
            ORDER BY geoid LIMIT 1
            """,
            {"latitude": latitude, "longitude": longitude},
        ).fetchone()
        found = tract and _years(cur, tract["geoid"])
    return ApartmentRents(
        source=source,
        tract=tract
        and Tract(
            name=tract["name"],
            years=[
                TractYear(year=city.year, figures=found.get(city.year))
                for city in citywide
            ],
        ),
        citywide=citywide,
    )


def _years(cur: psycopg.Cursor, geoid: str) -> dict[int, dict[str, Any]]:
    rows = cur.execute("SELECT * FROM apartment_rent WHERE geoid = %s", [geoid])
    return {row["year"]: row for row in rows}


def _citywide(cur: psycopg.Cursor) -> list[CityYear]:
    middle = ", ".join(
        f"percentile_disc(0.5) WITHIN GROUP (ORDER BY {name}) AS {name}"
        for name in Rents.model_fields
    )
    rows = cur.execute(
        f"""
        SELECT year, count(*) AS tracts, {middle}
        FROM apartment_rent GROUP BY year ORDER BY year DESC LIMIT %s
        """,
        [PAST_YEARS + 1],
    )
    return [CityYear(year=row["year"], figures=CityRents(**row)) for row in rows]
