"""Every expected median here can be found by hand from the made-up sales.

The data covers sales through 19 November 2026, so the year is 20 November 2025
to 19 November 2026. The search point is (47.60, -122.33) with a half-mile
radius: 0.0070 degrees of latitude is inside and 0.0075 is outside.
"""

import pytest
from fastapi.testclient import TestClient

from api.main import app
from ingest.neighborhoods import save_outlines
from ingest.refresh import Record, refresh
from tests.test_fire_calls_api import pacific
from tests.test_neighborhoods import EAST, WEST

client = TestClient(app)

INSIDE, OUTSIDE = 47.6070, 47.6075
HERE = {"latitude": 47.60, "longitude": -122.33}


def sales(prices, day="2026-06-01", latitude=INSIDE, home="house", name="West"):
    """One sale for each price, in thousands of dollars."""
    return [(price * 1000, day, latitude, home, name) for price in prices]


# 100, 200 ... 1,000 thousand: ten sales, whose middle two are 500 and 600.
TEN = range(100, 1001, 100)

SALES = [
    *sales(TEN),
    # Nine townhouses are too few for a median of their own.
    *sales([2000] * 9, home="townhouse"),
    # Outside the circle, and in the other neighborhood.
    *sales([300] * 11, latitude=OUTSIDE, home="condo", name="East"),
    # In no neighborhood.
    *sales([5000], latitude=OUTSIDE, name=None),
    # The first and last days of the year before, and a day too late.
    *sales([700] * 5, "2024-11-20"),
    *sales([900] * 5, "2025-11-19"),
    *sales([9000], "2026-11-20"),
]


def load(rows=SALES, covers_from="2023-01-01"):
    with refresh("home_sales") as r:
        r.covers_from, r.covers_to = pacific(covers_from), pacific("2026-11-20")
        r.save(
            Record(
                f"SECRET-{n}",
                occurred_at=pacific(day),
                latitude=latitude,
                longitude=-122.33,
                attributes={"home": home, "price": price, "neighborhood": name},
            )
            for n, (price, day, latitude, home, name) in enumerate(rows)
        )


@pytest.fixture
def dataset(conn):
    conn.execute(
        "INSERT INTO dataset (key, name, publisher, source_url) VALUES"
        " ('home_sales', 'Home Sales', 'Test', 'https://example.org')"
    )
    return conn


def get(**params):
    return client.get("/v1/home-sales", params=HERE | params)


def figures(prices):
    return prices["sales"], prices["median_price"]


def test_medians_nearby_and_citywide(dataset):
    load()
    body = get().json()
    assert body["period"] == {"first_day": "2025-11-20", "last_day": "2026-11-19"}
    nearby, citywide = body["nearby"], body["citywide"]
    # 19 sales: the tenth from the bottom is 1,000 thousand.
    assert figures(nearby) == (19, 1_000_000)
    assert figures(nearby["by_home"]["house"]) == (10, 550_000)
    assert figures(nearby["by_home"]["townhouse"]) == (9, None)
    assert figures(nearby["by_home"]["condo"]) == (0, None)
    # 31 sales. In order: 100, 200, twelve of 300, then 400 at the 15th and 500.
    assert figures(citywide) == (31, 500_000)
    assert figures(citywide["by_home"]["condo"]) == (11, 300_000)
    # The 11 houses add one of 5,000 thousand, so the middle one is 600.
    assert figures(citywide["by_home"]["house"]) == (11, 600_000)


def test_past_years_use_the_same_dates(dataset):
    load()
    past = get().json()["nearby"]["by_home"]["house"]["past"]
    # The source starts in January 2023, so three years back is not covered.
    assert past == [
        {
            "first_day": "2024-11-20",
            "last_day": "2025-11-19",
            "sales": 10,
            "median_price": 800_000,
        },
        {
            "first_day": "2023-11-21",
            "last_day": "2024-11-19",
            "sales": 0,
            "median_price": None,
        },
    ]


def test_a_wider_circle_reaches_more_homes(dataset):
    load()
    assert get(radius_miles=1).json()["nearby"]["sales"] == 31


def test_never_returns_a_single_sale(dataset):
    load()
    assert "SECRET" not in get().text
    # One home of 5,000 thousand is in no neighborhood.
    assert "5000000" not in get().text


@pytest.mark.parametrize(
    "params", [{"latitude": 91}, {"radius_miles": 0.1}, {"longitude": "x"}]
)
def test_refuses_bad_input(dataset, params):
    assert get(**params).status_code == 422


@pytest.mark.parametrize("path", ["/v1/home-sales", "/v1/neighborhoods/home-sales"])
def test_says_so_when_nothing_is_loaded(conn, path):
    reply = client.get(path, params=HERE)
    assert reply.status_code == 503
    assert reply.json()["detail"] == "Home sales have not been loaded yet"


def test_medians_in_each_neighborhood(dataset):
    save_outlines(dataset, [WEST, EAST])
    load()
    body = client.get("/v1/neighborhoods/home-sales").json()
    assert figures(body["citywide"]) == (31, 500_000)
    west, east = body["neighborhoods"]["West"], body["neighborhoods"]["East"]
    assert figures(west) == (19, 1_000_000)
    assert figures(west["by_home"]["house"]) == (10, 550_000)
    assert figures(west["past"][0]) == (10, 800_000)
    assert figures(east) == (11, 300_000)
    assert figures(east["by_home"]["house"]) == (0, None)


def test_a_neighborhood_with_no_sales_is_still_listed(dataset):
    save_outlines(dataset, [WEST, EAST])
    load(sales(TEN))
    body = client.get("/v1/neighborhoods/home-sales").json()
    assert figures(body["neighborhoods"]["East"]) == (0, None)
    assert list(body["neighborhoods"]) == ["East", "West"]


def test_neighborhoods_must_be_loaded_for_their_figures(dataset):
    load()
    reply = client.get("/v1/neighborhoods/home-sales")
    assert reply.status_code == 503
    assert reply.json()["detail"] == "Neighborhoods have not been loaded yet"
