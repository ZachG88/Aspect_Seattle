from datetime import UTC, datetime
from urllib.parse import parse_qs, urlparse

import pytest

from db import connect
from ingest import attractions
from ingest.attractions import (
    farmers_market,
    library,
    load_checked_list,
    load_city_list,
    run,
    viewpoint,
)
from ingest.source import Fetch

# 2026-12-22 13:51:57 UTC, in the source's milliseconds.
UPDATED = 1797947517000
HEADER = "name,address,latitude,longitude,website,open,checked\n"


def feature(number, name, **values):
    """A made-up row with every column the city lists have."""
    row = {
        "OBJECTID": number,
        "NAME": name,
        "ADDRESS": "1 Test St",
        "LOCATION": "Test Ave / Pine St",
        "SPECIAL": " ",
        "ACTIVEDAY": "Sunday",
        "MONTHS": "June - October",
        "WEBSITE": "https://example.org",
    }
    return {"attributes": row | values, "geometry": {"x": -122.33, "y": 47.6}}


def source(*features, updates=(UPDATED, UPDATED), **reply) -> Fetch:
    edits = iter(updates * 3)

    def fetch(url):
        if url.endswith("?f=json"):
            return {"editingInfo": {"dataLastEditDate": next(edits)}}
        assert parse_qs(urlparse(url).query)["outSR"] == ["4326"]
        return {"features": features} | reply

    return fetch


def stored(conn, key):
    return [
        name
        for (name,) in conn.execute(
            "SELECT attributes ->> 'name' FROM source_record"
            " WHERE dataset_key = %s ORDER BY source_id",
            [key],
        )
    ]


def test_reads_each_kind_of_city_list():
    assert viewpoint(feature(1, " Kerry  Park ")).attributes == {
        "name": "Kerry Park",
        "address": "1 Test St",
        "website": None,
        "open": None,
    }
    assert farmers_market(feature(1, "Test Market")).attributes == {
        "name": "Test Market",
        "address": "Test Ave / Pine St",
        "website": "https://example.org",
        "open": "Sunday (June - October)",
    }
    record = library(feature(7, "INTL. DISTRICT / CHINATOWN"))
    assert record.attributes["name"] == "Intl. District / Chinatown Library"
    assert (record.source_id, record.longitude, record.latitude) == ("7", -122.33, 47.6)
    assert (
        library(feature(1, "DOUGLASS-TRUTH")).attributes["name"]
        == "Douglass-Truth Library"
    )


@pytest.mark.parametrize(
    ("days", "months", "expected"),
    [
        (
            "Sunday, Tuesday",
            "Year Round, June - September",
            "Sunday (Year Round), Tuesday (June - September)",
        ),
        ("Sunday, Tuesday", "Year Round", "Sunday, Tuesday (Year Round)"),
        ("Daily", " ", "Daily"),
        (" ", None, None),
    ],
)
def test_gives_each_market_day_its_own_months(days, months, expected):
    market = feature(1, "Test Market", ACTIVEDAY=days, MONTHS=months)
    assert farmers_market(market).attributes["open"] == expected


def test_leaves_out_the_mobile_library():
    assert library(feature(1, "MOBILE SERVICES", SPECIAL="X")) is None


def test_links_only_to_web_addresses():
    market = feature(1, "Test Market", WEBSITE="javascript:alert(1)")
    assert farmers_market(market).attributes["website"] is None


def test_a_second_load_replaces_the_list(conn):
    load_city_list("viewpoints", source(feature(1, "A"), feature(2, "B")))
    assert load_city_list("viewpoints", source(feature(2, "B2"), feature(3, "C"))) == 2
    assert stored(conn, "viewpoints") == ["B2", "C"]
    assert (
        conn.execute(
            "SELECT source_updated_at, covers_from, covers_to FROM dataset_status"
            " WHERE key = 'viewpoints'"
        ).fetchone()
        == (datetime(2026, 12, 22, 13, 51, 57, tzinfo=UTC),) * 3
    )


@pytest.mark.parametrize(
    "broken",
    [
        source(),
        source(feature(1, "A")),  # Fewer than half of the three stored.
        source(*[feature(n, "A") for n in range(3)], exceededTransferLimit=True),
        source(*[feature(n, "A") for n in range(3)], updates=(UPDATED, UPDATED + 1)),
        source(feature(1, "A"), feature(1, "B"), feature(2, "C")),
        source(feature(1, "A"), feature(2, " "), feature(3, "C")),
    ],
    ids=["empty", "shrunk", "cut short", "changed", "repeated ID", "no name"],
)
def test_keeps_the_old_list_when_the_new_one_looks_wrong(conn, broken):
    old = source(feature(1, "A"), feature(2, "B"), feature(3, "C"))
    load_city_list("viewpoints", old)
    with pytest.raises(ValueError):
        load_city_list("viewpoints", broken)
    assert stored(conn, "viewpoints") == ["A", "B", "C"]


def test_one_failed_list_does_not_stop_the_others(conn):
    def fetch(url):
        if "/Viewpoints/" in url:
            raise OSError("down")
        return source(feature(1, "A"))(url)

    with pytest.raises(ExceptionGroup):
        run(fetch)
    assert stored(conn, "viewpoints") == []
    assert stored(conn, "libraries") == ["A Library"]
    assert stored(conn, "farmers_markets") == ["A"]


def test_the_checked_list_is_as_old_as_its_oldest_check(conn, tmp_path):
    path = tmp_path / "list.csv"
    path.write_text(
        HEADER + "A,1 Test St,47.6,-122.3,https://a.org,Sundays,2026-12-23\n"
        "B,2 Test St,47.6,-122.3,https://b.org,,2026-11-01\n"
    )
    assert load_checked_list(path) == 2
    # Clocks go back later that day, so midnight in Seattle is still 7 AM UTC.
    assert conn.execute(
        "SELECT source_updated_at FROM dataset_status WHERE key = %s",
        [attractions.SIGHTS],
    ).fetchone() == (datetime(2026, 11, 1, 7, tzinfo=UTC),)


def test_every_row_of_the_real_checked_list_is_complete(database_url):
    """Points outside this box, or a missing value, mean a typing mistake."""
    places = load_checked_list()
    with connect() as conn:
        complete = conn.execute(
            """
            SELECT count(*) FROM source_record
            WHERE dataset_key = %s
              AND ST_X(location::geometry) BETWEEN -122.44 AND -122.23
              AND ST_Y(location::geometry) BETWEEN 47.49 AND 47.74
              AND attributes ->> 'address' ~ '^[0-9]+ '
              AND attributes ->> 'website' LIKE 'https://%%'
            """,
            [attractions.SIGHTS],
        ).fetchone()[0]
    assert places == complete > 0
