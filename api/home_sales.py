"""Median home prices near a point, in each neighborhood and across the city.

A median needs a year of sales, so the period is fixed. Single sales are never
returned, and a median of only a few is null.
"""

from collections import defaultdict
from typing import Annotated, Any, Literal, get_args

import psycopg
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from api.comparison import (
    NEARBY_SQL,
    Period,
    Source,
    area,
    bounds,
    load_source,
    snapshot,
)

router = APIRouter()

KEY = "home_sales"
NOT_LOADED = "Home sales have not been loaded yet"
DAYS = 365

# With fewer sales than this, the median is close to the price of a single home.
MIN_SALES = 10

Home = Literal["house", "townhouse", "condo"]


class Sales(BaseModel):
    sales: int
    median_price: int | None
    """In dollars, not adjusted for inflation. Null with fewer than 10 sales."""


class PastSales(Period, Sales):
    pass


class Prices(Sales):
    past: list[PastSales]
    """The same dates in each past year the source covers, newest first."""


class HomePrices(Prices):
    by_home: dict[Home, Prices]


class HomeSales(BaseModel):
    source: Source
    period: Period
    radius_miles: float
    nearby: HomePrices
    citywide: HomePrices


class NeighborhoodHomeSales(BaseModel):
    source: Source
    period: Period
    citywide: HomePrices
    """Includes homes in no neighborhood."""
    neighborhoods: dict[str, HomePrices]


@router.get("/home-sales")
def home_sales(
    latitude: Annotated[float, Query(ge=-90, le=90)],
    longitude: Annotated[float, Query(ge=-180, le=180)],
    radius_miles: Annotated[float, Query(ge=0.5, le=2)] = 0.5,
) -> HomeSales:
    """Homes sold in the last year the source fully covers, and their median price.

    `past` holds the same dates in each of the previous five years. The mix of
    homes sold differs between places and years, so compare one kind of home.
    """
    here = area(latitude, longitude, radius_miles)
    with snapshot() as cur:
        source, *periods = _periods(cur)
        return HomeSales(
            source=source,
            period=periods[0],
            radius_miles=radius_miles,
            nearby=_prices(cur, periods, NEARBY_SQL, here)[None],
            citywide=_prices(cur, periods, "true", {})[None],
        )


@router.get("/neighborhoods/home-sales")
def neighborhood_home_sales() -> NeighborhoodHomeSales:
    """The same figures for every neighborhood, for the main map."""
    with snapshot() as cur:
        source, *periods = _periods(cur)
        names = [
            row["name"]
            for row in cur.execute(
                "SELECT name FROM neighborhood ORDER BY name"
            ).fetchall()
        ]
        if not names:
            raise HTTPException(503, "Neighborhoods have not been loaded yet")
        found = _prices(cur, periods, "true", {})
        return NeighborhoodHomeSales(
            source=source,
            period=periods[0],
            citywide=found[None],
            neighborhoods={name: found[name] for name in names},
        )


def _periods(cur: psycopg.Cursor) -> tuple[Any, ...]:
    source, current, past = load_source(cur, KEY, NOT_LOADED, DAYS)
    return source, current, *past


def _prices(
    cur: psycopg.Cursor, periods: list[Period], where: str, params: dict[str, Any]
) -> dict[str | None, HomePrices]:
    """The prices in each neighborhood, and in all of them together (None)."""
    limits = [bounds(KEY, period) for period in periods]
    rows = cur.execute(
        f"""
        SELECT
            n, name, home, count(*) AS sales,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY price) AS median,
            grouping(name) = 1 AS every_name, grouping(home) = 1 AS every_home
        FROM (
            SELECT
                n,
                attributes ->> 'neighborhood' AS name,
                attributes ->> 'home' AS home,
                (attributes ->> 'price')::int AS price
            FROM source_record
            JOIN unnest(%(starts)s::timestamptz[], %(ends)s::timestamptz[])
                WITH ORDINALITY AS period (first_moment, end_moment, n)
              ON occurred_at >= first_moment AND occurred_at < end_moment
            WHERE dataset_key = %(key)s AND {where}
        ) AS sale
        GROUP BY GROUPING SETS ((n), (n, home), (n, name), (n, name, home))
        """,
        params
        | {
            "key": KEY,
            "starts": [limit["start"] for limit in limits],
            "ends": [limit["end"] for limit in limits],
        },
    )
    none = Sales(sales=0, median_price=None)
    cells: dict[tuple, Sales] = defaultdict(lambda: none)
    names: set[str | None] = {None}
    for row in rows:
        if row["name"] is None and not row["every_name"]:
            continue  # In no neighborhood.
        names.add(row["name"])
        cells[row["name"], row["home"], row["n"] - 1] = Sales(
            sales=row["sales"],
            median_price=round(row["median"]) if row["sales"] >= MIN_SALES else None,
        )

    def prices(name: str | None, home: Home | None) -> Prices:
        now, *past = (cells[name, home, n] for n in range(len(periods)))
        return Prices(
            **now.model_dump(),
            past=[
                PastSales(**period.model_dump(), **sales.model_dump())
                for period, sales in zip(periods[1:], past, strict=True)
            ],
        )

    def place(name: str | None) -> HomePrices:
        return HomePrices(
            **prices(name, None).model_dump(),
            by_home={home: prices(name, home) for home in get_args(Home)},
        )

    found = defaultdict(lambda: place(""))
    found.update({name: place(name) for name in names})
    return found
