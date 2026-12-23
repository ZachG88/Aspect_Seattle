"""Home sales in Seattle, from King County: python -m ingest.home_sales

The county's file lists every property sale since the 1980s, with the names of
buyers and sellers. We store only what the medians need: each home sale's number,
day, point, price and kind of home. Names are never stored.

The county's site asks for written permission before its content is published. So
figures from this file must not go on a public site until the county agrees. See
docs/data-sources.md.
"""

import csv
import io
import sys
import zipfile
from collections import defaultdict
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any
from urllib.parse import urlencode
from zoneinfo import ZoneInfo

from db import connect
from ingest.neighborhoods import lock, save_neighborhood_of_each
from ingest.refresh import Record, refresh
from ingest.source import Fetch, fetch_bytes, fetch_json

KEY = "home_sales"
SALES_URL = "https://aqua.kingcounty.gov/extranet/assessor/Real%20Property%20Sales.zip"
SALES_FILE = "EXTR_RPSale.csv"
PARCELS_URL = (
    "https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services"
    "/King_County_Tax_Parcel_Centroids_with_select_City_of_Seattle_geographic_overlays"
    "/FeatureServer/0/query"
)
PAGE_SIZE = 2000

PACIFIC = ZoneInfo("America/Los_Angeles")

# A year is compared with the five years before it, so older sales are not kept.
YEARS = 6

# Sales reach the file over several weeks, so the latest ones look too few.
DAYS_TO_ARRIVE = 28

# Cheaper sales are parking spaces, storage and shares of a home, as far as we
# can tell, and are not labeled.
LOWEST_PRICE = 100_000

# The county's codes. Its EXTR_LookUp.csv file gives their meanings.
CONDO_USE, HOUSE_USE = "2", "6"  # PrincipalUse
CONDO_CLASS, HOUSE_CLASS = "3", "8"  # PropertyClass
OTHER_CONDO_TYPE = "50"  # PropertyType: condominiums that are not homes
SEVERAL_HOMES_TYPES = {"12", "13"}  # PropertyType: buildings of 2 or more homes
QUIT_CLAIM = "15"  # SaleInstrument

# SaleReason: a settlement, a gift, a trade or a correction, not an open sale.
NOT_A_SALE = {"4", "9", "10", "11", "12", "13", "14", "15", "16", "17", "19"}

# SaleWarning: the price is not what one whole home sold for on the open market.
NOT_MARKET_PRICE = {
    "2",  # 1031 trade
    "5",  # Full sales price not reported
    "10",  # Tear down
    "11",  # Corporate affiliates
    "14",  # Sheriff or tax sale
    "15",  # No market exposure
    "16",  # Government to government
    "18",  # Quit claim deed
    "19",  # Seller's or purchaser's assignment
    "20",  # Correction deed
    "21",  # Trade
    "22",  # Partial interest
    "23",  # Forced sale
    "24",  # Easement or right-of-way
    "25",  # Fulfillment of contract deed
    "31",  # Exempt from excise tax
    "32",  # $1,000 sale or less
    "33",  # Lease or lease-hold
    "37",  # Securing of debt
    "38",  # Divorce
    "39",  # Assumption of mortgage
    "40",  # Relocation, sale to service, which then sells the home again
    "42",  # Development rights
    "43",  # Development rights
    "45",  # Multi-parcel sale
    "46",  # Non-representative sale
    "51",  # Related party, friend or neighbor
    "52",  # Statement to the Department of Revenue
    "53",  # Residual sale
    "54",  # Affordable housing sale
    "55",  # Shell
    "59",  # Bulk portfolio sale
}

# The city's land use code for each parcel.
DETACHED, TOWNHOUSE = {2, 6, 9}, 29


@dataclass(frozen=True)
class Parcel:
    land_use: int | None
    longitude: float
    latitude: float


def home(row: dict[str, str], land_use: int | None) -> str | None:
    """The kind of home a sale was for, or None if it was not one home."""
    use, kind = row["PrincipalUse"], row["PropertyClass"]
    if use == CONDO_USE and kind == CONDO_CLASS:
        return None if row["PropertyType"] == OTHER_CONDO_TYPE else "condo"
    if use == HOUSE_USE and kind == HOUSE_CLASS:
        if row["PropertyType"] in SEVERAL_HOMES_TYPES:
            return None
        if land_use == TOWNHOUSE:
            return "townhouse"
        if land_use in DETACHED:
            return "house"
    return None


def at_market_price(row: dict[str, str]) -> bool:
    return (
        int(row["SalePrice"]) >= LOWEST_PRICE
        and row["SaleInstrument"] != QUIT_CLAIM
        and row["SaleReason"] not in NOT_A_SALE
        and not NOT_MARKET_PRICE.intersection(row["SaleWarning"].split())
    )


def read_sales(archive: zipfile.ZipFile, first: date, end: date) -> Iterator[dict]:
    """The sales from `first` up to but not including `end`, with a `day`."""
    with archive.open(SALES_FILE) as file:
        for raw in csv.DictReader(io.TextIOWrapper(file, "latin-1", newline="")):
            text = raw["DocumentDate"].strip()
            # Most of the file is older, and reading whole dates is slow.
            if not text or int(text[-4:]) < first.year:
                continue
            day = datetime.strptime(text, "%m/%d/%Y").date()
            if first <= day < end:
                yield {
                    **{name: value.strip() for name, value in raw.items()},
                    "day": day,
                }


def to_records(sales: Iterator[dict], parcels: dict[str, Parcel]) -> list[Record]:
    """Keep the sales of one Seattle home each, at a market price."""
    kept: dict[str, Record] = {}
    sold: dict[str, set[str]] = defaultdict(set)
    for row in sales:
        number, pin = row["ExciseTaxNbr"], row["Major"] + row["Minor"]
        # The city maps a condo building, not each unit in it.
        parcel = parcels.get(pin) or parcels.get(f"{row['Major']}0000")
        # A new condo can be listed again under the lot it replaced, which is no
        # longer on the map. That is still the sale of one home.
        if parcel is None:
            continue
        sold[number].add(pin)
        kind = home(row, parcel.land_use)
        if kind is None or not at_market_price(row):
            continue
        kept[number] = Record(
            source_id=number,
            occurred_at=_midnight(row["day"]),
            longitude=parcel.longitude,
            latitude=parcel.latitude,
            attributes={"home": kind, "price": int(row["SalePrice"])},
        )
    # A sale of several parcels repeats its whole price on each of them.
    return [record for number, record in kept.items() if len(sold[number]) == 1]


def read_parcels(fetch: Fetch) -> dict[str, Parcel]:
    """Every parcel in Seattle, by the county's 10-digit number."""

    def ask(**more: Any) -> dict:
        query = {"where": "1=1", "f": "json"} | more
        return fetch(f"{PARCELS_URL}?{urlencode(query)}")

    expected = ask(returnCountOnly="true")["count"]
    parcels = {}
    for offset in range(0, expected, PAGE_SIZE):
        page = ask(
            outFields="PIN,LAND_USE_CODE,LAT,LON",
            returnGeometry="false",
            orderByFields="OBJECTID",
            resultOffset=offset,
            resultRecordCount=PAGE_SIZE,
        )
        for feature in page["features"]:
            row = feature["attributes"]
            parcels[row["PIN"]] = Parcel(row["LAND_USE_CODE"], row["LON"], row["LAT"])
    if not expected or len(parcels) != expected:
        raise ValueError(f"expected {expected} parcels but read {len(parcels)}")
    return parcels


def run(
    fetch: Fetch = fetch_json, download: Callable[[str], bytes] = fetch_bytes
) -> int:
    """Refresh the stored sales and return how many there are."""
    with connect() as conn:
        conn.execute(
            """
            INSERT INTO dataset (key, name, publisher, source_url)
            VALUES (%s, 'Real Property Sales', 'King County Department of Assessments',
                    'https://info.kingcounty.gov/assessor/DataDownload/default.aspx')
            ON CONFLICT (key) DO UPDATE SET
                name = excluded.name,
                publisher = excluded.publisher,
                source_url = excluded.source_url
            """,
            [KEY],
        )

    with refresh(KEY) as r:
        parcels = read_parcels(fetch)
        print(
            f"Read {len(parcels)} Seattle parcels. Downloading the sales, 150 MB.",
            flush=True,
        )
        with zipfile.ZipFile(io.BytesIO(download(SALES_URL))) as archive:
            made = datetime(*archive.getinfo(SALES_FILE).date_time, tzinfo=PACIFIC)
            end = made.date() - timedelta(days=DAYS_TO_ARRIVE)
            start = date(end.year - YEARS, 1, 1)
            records = to_records(read_sales(archive, start, end), parcels)
        # An old or cut-off file would leave the latest months nearly empty.
        newest = max((record.occurred_at.date() for record in records), default=None)
        if newest is None or newest < end - timedelta(days=DAYS_TO_ARRIVE):
            raise ValueError(f"the newest home sale is {newest}, in a file from {made}")

        # Loading the outlines changes these records too, so wait for it first.
        lock(r.conn, KEY)
        r.save(records)
        r.delete_unseen()
        r.covers_from, r.covers_to = _midnight(start), _midnight(end)
        r.source_updated_at = made
        if not save_neighborhood_of_each(r.conn, KEY):
            print("Load the neighborhoods to see prices for each one.", file=sys.stderr)
    return len(records)


def _midnight(day: date) -> datetime:
    return datetime(day.year, day.month, day.day, tzinfo=PACIFIC)


if __name__ == "__main__":
    print(f"Saved {run()} home sales.")
