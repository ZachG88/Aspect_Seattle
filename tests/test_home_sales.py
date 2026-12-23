"""Every expected number here can be counted by hand from the made-up sales.

No row is from the county's file. The file is dated 18 December 2026, so it is
complete up to 20 November, and sales from 1 January 2020 are kept.
"""

import csv
import io
import zipfile
from urllib.parse import parse_qs, urlparse

import psycopg
import pytest

from db import connect
from ingest import neighborhoods
from ingest.home_sales import (
    NOT_MARKET_PRICE,
    PARCELS_URL,
    SALES_FILE,
    SALES_URL,
    at_market_price,
    home,
    run,
)
from ingest.neighborhoods import lock, save_neighborhood_of_each, save_outlines
from ingest.refresh import Refresh
from ingest.source import DownloadError
from tests.test_fire_calls_api import pacific
from tests.test_neighborhoods import EAST, IN_EAST, IN_WEST, NOWHERE, WEST, source

HOUSE = {"PrincipalUse": "6", "PropertyClass": "8", "PropertyType": "11"}
CONDO = {"PrincipalUse": "2", "PropertyClass": "3", "PropertyType": "14"}

# Number, land use, longitude. The last is a condo building, sold by the unit.
PARCELS = [
    ("1111110010", 2, IN_WEST),
    ("1111110020", 29, IN_EAST),
    ("1111110030", 3, IN_EAST),
    ("2222220000", 20, NOWHERE),
]


def sale(number, pin="1111110010", day="11/19/2026", price="900000", **more):
    return {
        "ExciseTaxNbr": number,
        "Major": pin[:6],
        "Minor": pin[6:],
        "DocumentDate": day,
        "SalePrice": price,
        "SellerName": "SECRET SELLER      ",
        "BuyerName": "SECRET BUYER é     ",
        **HOUSE,
        "SaleInstrument": "3",
        "SaleReason": "1",
        "SaleWarning": " ",
        **more,
    }


def archive(*sales, made=(2026, 12, 18, 16, 53, 0)):
    text = io.StringIO()
    writer = csv.DictWriter(text, sale("0"), quoting=csv.QUOTE_ALL)
    writer.writeheader()
    writer.writerows(sales)
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as file:
        file.writestr(
            zipfile.ZipInfo(SALES_FILE, made), text.getvalue().encode("latin-1")
        )
    return out.getvalue()


def load(*sales, parcels=PARCELS, expected=None, dropped=None, **more):
    def fetch(url):
        assert url.startswith(f"{PARCELS_URL}?")
        query = parse_qs(urlparse(url).query)
        if "returnCountOnly" in query:
            return {"count": len(parcels) if expected is None else expected}
        first = int(query["resultOffset"][0])
        return {
            "features": [
                {
                    "attributes": {
                        "PIN": pin,
                        "LAND_USE_CODE": use,
                        "LAT": 47.605,
                        "LON": longitude,
                    }
                }
                for pin, use, longitude in parcels[first : first + 2000]
            ]
        }

    def download(url):
        assert url == SALES_URL
        if dropped:
            raise dropped
        return archive(*sales, **more)

    return run(fetch, download)


def stored(conn):
    return dict(
        conn.execute(
            "SELECT source_id, attributes FROM source_record"
            " WHERE dataset_key = 'home_sales'"
        ).fetchall()
    )


def test_stores_the_kind_price_day_and_point_of_each_home(conn):
    count = load(
        sale("1"),
        sale("2", "1111110020", price="750000"),
        # A unit in the condo building, found by the building's parcel.
        sale("3", "2222220150", price="500000", **CONDO),
    )
    assert count == 3
    assert stored(conn) == {
        "1": {"home": "house", "price": 900000},
        "2": {"home": "townhouse", "price": 750000},
        "3": {"home": "condo", "price": 500000},
    }
    assert conn.execute(
        "SELECT occurred_at, ST_X(location::geometry), ST_Y(location::geometry)"
        " FROM source_record WHERE source_id = '1'"
    ).fetchone() == (pacific("2026-11-19"), IN_WEST, 47.605)


def test_never_stores_a_name(conn):
    load(sale("1"))
    row = conn.execute("SELECT source_record::text FROM source_record").fetchone()[0]
    assert "SECRET" not in row


def test_keeps_only_days_the_file_fully_covers(conn):
    load(
        sale("first day", day="01/01/2020"),
        sale("day before", day="12/31/2019"),
        sale("last day", day="11/19/2026"),
        sale("still arriving", day="11/20/2026"),
        sale("no day", day=""),
    )
    assert set(stored(conn)) == {"first day", "last day"}
    assert conn.execute(
        "SELECT covers_from, covers_to, source_updated_at FROM dataset_status"
        " WHERE key = 'home_sales'"
    ).fetchone() == (
        pacific("2020-01-01"),
        pacific("2026-11-20"),
        pacific("2026-12-18T16:53"),
    )


def test_leaves_out_homes_outside_seattle_and_sales_of_several_parcels(conn):
    load(
        sale("1"),
        sale("elsewhere", "9999990010"),
        sale("both", "1111110010"),
        sale("both", "1111110020"),
        # The second parcel is not a home, but the price covers it.
        sale("home and more", "1111110010"),
        sale("home and more", "1111110030", price="0"),
        # The second parcel is not on the city's map, so it was replaced.
        sale("new condo", "2222220150", **CONDO),
        sale("new condo", "9999990010", **CONDO),
        # The same parcel listed twice is still one home.
        sale("twice"),
        sale("twice"),
    )
    assert set(stored(conn)) == {"1", "new condo", "twice"}


@pytest.mark.parametrize(
    ("row", "land_use", "expected"),
    [
        (HOUSE, 2, "house"),
        (HOUSE, 6, "house"),
        (HOUSE, 9, "house"),
        (HOUSE, 29, "townhouse"),
        (CONDO, 20, "condo"),
        (CONDO, 2, "condo"),
        # A duplex, vacant land, and a parcel with no code.
        (HOUSE, 3, None),
        (HOUSE, 300, None),
        (HOUSE, None, None),
        (HOUSE | {"PropertyClass": "7"}, 2, None),
        (HOUSE | {"PropertyType": "12"}, 2, None),
        (HOUSE | {"PrincipalUse": "7"}, 2, None),
        (CONDO | {"PropertyType": "50"}, 20, None),
        (CONDO | {"PropertyClass": "2"}, 20, None),
    ],
)
def test_kind_of_home(row, land_use, expected):
    assert home(row, land_use) == expected


@pytest.mark.parametrize(
    ("more", "expected"),
    [
        ({}, True),
        ({"price": "100000"}, True),
        ({"price": "99999"}, False),
        ({"price": "0"}, False),
        ({"SaleInstrument": "15"}, False),
        ({"SaleReason": "18"}, True),
        ({"SaleReason": "11"}, False),
        # Sold by an estate, or changed since: still a market price.
        ({"SaleWarning": "12 26"}, True),
        ({"SaleWarning": "51"}, False),
        ({"SaleWarning": "12 45"}, False),
        # 5 is on the list, but 56 is a sale by a builder.
        ({"SaleWarning": "56"}, True),
    ],
)
def test_market_price(more, expected):
    assert at_market_price(sale("1", **more)) is expected


def test_loading_again_adds_nothing_and_drops_withdrawn_sales(conn):
    load(sale("1"), sale("2"))
    load(sale("1", price="950000"))
    assert stored(conn) == {"1": {"home": "house", "price": 950000}}


@pytest.mark.parametrize(
    ("sales", "more", "message"),
    [
        ([], {}, "newest home sale is None"),
        ([sale("1", day="10/22/2026")], {}, "newest home sale is 2026-10-22"),
        ([sale("1")], {"expected": 5}, "expected 5 parcels but read 4"),
        ([sale("1")], {"parcels": []}, "expected 0 parcels"),
    ],
)
def test_a_bad_source_keeps_the_old_sales(conn, sales, more, message):
    load(sale("old"))
    with pytest.raises(ValueError, match=message):
        load(*sales, **more)
    assert set(stored(conn)) == {"old"}


def test_a_dropped_download_keeps_the_old_sales(conn):
    load(sale("old"))
    with pytest.raises(DownloadError):
        load(sale("new"), dropped=DownloadError("Gave up after 5 tries."))
    assert set(stored(conn)) == {"old"}
    runs = conn.execute(
        "SELECT status, error FROM ingest_run WHERE dataset_key = 'home_sales'"
        " ORDER BY id"
    ).fetchall()
    assert runs == [
        ("succeeded", None),
        ("failed", "DownloadError: Gave up after 5 tries."),
    ]


def test_a_sale_ten_days_before_the_end_is_recent_enough(conn):
    assert load(sale("1", day="11/10/2026")) == 1


def test_each_sale_gets_its_neighborhood_whichever_loads_first(conn, capsys):
    load(sale("1"), sale("2", "1111110020"), sale("3", "2222220150", **CONDO))
    assert "Load the neighborhoods" in capsys.readouterr().err
    assert "neighborhood" not in stored(conn)["1"]

    save_outlines(conn, [WEST, EAST])
    with conn.transaction():
        assert save_neighborhood_of_each(conn, "home_sales")
    expected = {"1": "West", "2": "East", "3": None}
    names = {key: value["neighborhood"] for key, value in stored(conn).items()}
    assert names == expected

    load(sale("1"), sale("2", "1111110020"), sale("3", "2222220150", **CONDO))
    names = {key: value["neighborhood"] for key, value in stored(conn).items()}
    assert names == expected


def test_loading_the_outlines_updates_each_sale(conn, monkeypatch):
    monkeypatch.setattr(neighborhoods, "NEIGHBORHOODS", 2)
    load(sale("1"), sale("2", "1111110020"), sale("3", "2222220150", **CONDO))
    neighborhoods.run(source(WEST, EAST))
    names = {key: value["neighborhood"] for key, value in stored(conn).items()}
    assert names == {"1": "West", "2": "East", "3": None}


def test_waits_for_the_outlines_before_writing_any_sale(conn, monkeypatch):
    """Otherwise each load could hold what the other needs."""
    load(sale("1"))
    written = []
    monkeypatch.setattr(Refresh, "save", lambda self, records: written.append(records))
    monkeypatch.setenv("PGOPTIONS", "-c lock_timeout=200ms")
    with connect() as other, other.transaction():
        # As when the outlines are loading, before they change the sales.
        lock(other, "home_sales")
        with pytest.raises(psycopg.errors.LockNotAvailable):
            load(sale("1", price="950000"))
    assert written == []


def test_reads_every_page_of_parcels(conn):
    others = [(f"333333{n:04}", 2, IN_EAST) for n in range(2000)]
    assert load(sale("1"), parcels=[*others, *PARCELS]) == 1


def test_the_warnings_that_leave_a_sale_out():
    assert NOT_MARKET_PRICE == set(
        "2 5 10 11 14 15 16 18 19 20 21 22 23 24 25 31 32 33 37 38 39 40 42 43"
        " 45 46 51 52 53 54 55 59".split()
    )
