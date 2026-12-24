import json
import re
from datetime import UTC, datetime
from urllib.parse import parse_qs, urlparse

import pytest

from ingest.businesses import is_home, kind_of, run, to_license

# 2026-12-22 13:51:57 UTC, in the source's milliseconds.
UPDATED = 1797947517000
END_OF = {2024: 1735603200000, 2025: 1767139200000, 2026: 1798675200000}

SINGLE = "Single Family(Res Use/Zone)"


def license(number, code, name="Test", year=2026, unit="", x=-122.33, y=47.6):
    return {
        "attributes": {
            "BUSLIC_LOCATION_ID": number,
            "BUSLIC_TRADE_NAME": name,
            "BUSLIC_NAICS_CODE": code,
            "BUSLIC_EXPIRATION_DATE": END_OF[year],
            "BUSLIC_LOCATION_ADRS_TEXT": f"1 TEST ST{unit}, SEATTLE, WA 98104",
        },
        "geometry": {"x": x, "y": y},
    }


def lot(pin, use, category, west, south):
    """A lot 0.001 degrees wide and high."""
    east, north = west + 0.001, south + 0.001
    ring = [[west, south], [east, south], [east, north], [west, north], [west, south]]
    return {
        "type": "Feature",
        "properties": {"PIN": pin, "PRES_USE": use, "USE_CATEGORY": category},
        "geometry": {"type": "Polygon", "coordinates": [ring]},
    }


HOUSE = lot("1", SINGLE, "R", -122.40, 47.60)
# One of each kind.
ONE_EACH = [
    license(1, "722511"),
    license(2, "722515"),
    license(3, "722410"),
    license(4, "445110"),
    license(5, "458110"),
]


def matches(lot, where):
    """Whether the source would return this lot. It reads only what we ask."""
    for clause in where.split(" OR "):
        field, exact, start = re.fullmatch(
            r"(\w+) (?:= '(.*)'|LIKE '(.*)%')", clause
        ).groups()
        value = lot["properties"][field]
        if value == exact if start is None else value.startswith(start):
            return True
    return False


def source(licenses, lots=(HOUSE,), updates=(UPDATED, UPDATED), count=None, **reply):
    edits = iter(updates)

    def fetch(url):
        if url.endswith("?f=json"):
            return {"editingInfo": {"dataLastEditDate": next(edits)}}
        query = {key: value[0] for key, value in parse_qs(urlparse(url).query).items()}
        assert query["outSR"] == "4326"
        if "Land_Use" in url:
            assert json.loads(query["geometry"])["points"]
            found = [one for one in lots if matches(one, query["where"])]
            return {"features": found} | reply
        if "returnCountOnly" in query:
            return {"count": len(licenses) if count is None else count}
        start = int(query["resultOffset"])
        return {"features": licenses[start : start + int(query["resultRecordCount"])]}

    return fetch


def stored(conn):
    return conn.execute(
        "SELECT source_id, attributes FROM source_record"
        " WHERE dataset_key = 'businesses' ORDER BY source_id::int"
    ).fetchall()


@pytest.mark.parametrize(
    ("code", "kind"),
    [
        ("722511", "restaurants"),
        ("722513 ", "restaurants"),
        ("722515", "coffee_and_bakeries"),
        ("311811", "coffee_and_bakeries"),
        ("445291", "coffee_and_bakeries"),
        ("722410", "bars"),
        ("445131", "groceries"),
        ("457110", "groceries"),
        ("455211", "groceries"),
        ("445320", "shops"),
        ("459210", "shops"),
        ("722330", None),  # food trucks
        ("722320", None),  # caterers
        ("441110", None),  # car dealers
        ("445132", None),  # vending machines
        ("454110", None),  # online sellers, in the older codes
        ("457120", None),  # fuel alone
        ("541511", None),
        (None, None),
    ],
)
def test_sorts_businesses_by_industry_code(code, kind):
    assert kind_of(code) == kind


@pytest.mark.parametrize(
    ("use", "category", "unit", "home"),
    [
        (SINGLE, "R", None, True),
        ("Townhouse Plat", "R", None, True),
        # Homes wherever they are, and then a house on land that is not for homes.
        ("Houseboat", "NB", None, True),
        ("Mobile Home", "MR", None, True),
        ("Duplex", "NR", None, False),
        # A business in a former house.
        ("Single Family(C/I Use)", "NR", None, False),
        # A shop under flats, and then a flat.
        ("Apartment", "R", None, False),
        ("Apartment", "R", "3", True),
        ("Apartment(Mixed Use)", "MU", "105", False),
        ("Apartment(Mixed Use)", "MU", "B229", True),
        ("Apartment(Mixed Use)", "MU", "A", False),
        # Pacific Place, a shopping center.
        ("Condominium(Mixed Use)", "MU", "403", False),
        ("Condominium(Residential)", "MU", "403", True),
    ],
)
def test_tells_homes_from_shopfronts(use, category, unit, home):
    assert is_home(use, category, unit) is home


def test_stores_only_the_kind_and_the_point(conn):
    counts = run(
        source([*ONE_EACH, license(6, "722513", "Other"), license(7, "722330")])
    )
    assert counts == {
        "restaurants": 2,
        "coffee_and_bakeries": 1,
        "bars": 1,
        "groceries": 1,
        "shops": 1,
    }
    assert stored(conn)[0] == ("1", {"kind": "restaurants"})
    assert [number for number, _ in stored(conn)] == ["1", "2", "3", "4", "5", "6"]


def test_leaves_out_licenses_at_homes(conn):
    flats = lot("2", "Apartment", "R", -122.42, 47.60)
    run(
        source(
            [
                *ONE_EACH,
                license(6, "458110", x=-122.3995, y=47.6005),
                license(7, "458110", x=-122.3985, y=47.6005),  # beside the house
                license(8, "722511", x=-122.4195, y=47.6005),  # under the flats
                license(9, "722511", x=-122.4195, y=47.6005, unit=" # 12"),
            ],
            [HOUSE, flats],
        )
    )
    assert [number for number, _ in stored(conn)] == ["1", "2", "3", "4", "5", "7", "8"]


def test_asks_for_every_home_whatever_its_land_is_for(conn):
    lots = [
        HOUSE,
        lot("2", "Houseboat", "NB", -122.42, 47.60),
        lot("3", "Mobile Home", "MR", -122.44, 47.60),
        lot("4", "Apartment(Mixed Use)", "MU", -122.46, 47.60),
        lot("5", "Condominium(Residential)", "MU", -122.48, 47.60),
        # A shop in a former house.
        lot("6", "Triplex", "NR", -122.50, 47.60),
    ]
    flat = " # APT 422"
    run(
        source(
            [
                *ONE_EACH,
                license(6, "458110", x=-122.4195, y=47.6005),
                license(7, "458110", x=-122.4395, y=47.6005),
                license(8, "458110", x=-122.4595, y=47.6005, unit=flat),
                license(9, "458110", x=-122.4795, y=47.6005, unit=flat),
                license(10, "458110", x=-122.4995, y=47.6005),
            ],
            lots,
        )
    )
    assert [number for number, _ in stored(conn)] == ["1", "2", "3", "4", "5", "10"]


@pytest.mark.parametrize(
    ("written", "unit"),
    [(" # 12", "12"), (" #B229", "B229"), (" # APT 422", "422"), (" # STE702", "702")],
)
def test_reads_a_unit_however_it_is_written(written, unit):
    row = license(1, "722511", unit=written)
    assert to_license(row, datetime(2026, 12, 22, tzinfo=UTC)).unit == unit


def test_leaves_out_old_licenses_and_repeats(conn):
    run(
        source(
            [
                *ONE_EACH,
                license(6, "722511", "Late", 2025),  # expired under a year before
                license(7, "722511", "Closed", 2024),
                license(8, "722511", " test "),  # the same as 1
                license(9, "722410", "Test", unit=" # A"),  # the same as 3
                license(10, "722511", "Test", y=47.61),
            ]
        )
    )
    assert [number for number, _ in stored(conn)] == [
        "1",
        "2",
        "3",
        "4",
        "5",
        "6",
        "10",
    ]


def test_running_twice_adds_nothing_and_drops_what_the_city_dropped(conn):
    run(source([*ONE_EACH, license(6, "722511", "Gone")]))
    run(source(ONE_EACH))
    run(source(ONE_EACH))
    assert len(stored(conn)) == 5


@pytest.mark.parametrize(
    ("broken", "problem"),
    [
        (source(ONE_EACH, count=6), "expected 6 licenses but read 5"),
        (source(ONE_EACH, updates=(UPDATED, UPDATED + 1)), "changed while"),
        (source(ONE_EACH, lots=()), "no homes"),
        (source(ONE_EACH, exceededTransferLimit=True), "every lot"),
        (
            source(ONE_EACH, properties={"exceededTransferLimit": True}),
            "every lot",
        ),
        (source(ONE_EACH[:4]), "only"),
    ],
)
def test_a_bad_read_keeps_the_old_list(conn, broken, problem):
    run(source([*ONE_EACH, license(6, "722511", "Another")]))
    with pytest.raises(ValueError, match=problem):
        run(broken)
    assert len(stored(conn)) == 6
