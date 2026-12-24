"""Every expected number here can be worked out by hand from BUSINESSES.

The search point is (47.60, -122.33). One degree of latitude there is 111,176 m.
Half a mile is 804.7 m: 0.0070 degrees is 778 m (inside) and 0.0075 is 834 m
(outside).
"""

import pytest
from fastapi.testclient import TestClient

from api.main import app
from ingest.refresh import Record, refresh
from tests.test_attractions_api import UPDATED, load, save_areas

client = TestClient(app)

BUSINESSES = [
    ("restaurants", 47.600),
    ("restaurants", 47.607),
    ("restaurants", 47.6075),
    ("coffee_and_bakeries", 47.5965),
    ("shops", 47.601),
    ("shops", 47.62),
    ("bars", 47.62),
]
ADDRESSES = {"a": 47.604, "b": 47.62, "c": 47.65}


def save(conn, key, records):
    conn.execute(
        "INSERT INTO dataset (key, name, publisher, source_url)"
        " VALUES (%s, %s, 'Test', 'https://example.org') ON CONFLICT DO NOTHING",
        [key, f"List of {key}"],
    )
    load(key, records)


def licenses(businesses):
    return [
        Record(str(n), longitude=-122.33, latitude=y, attributes={"kind": kind})
        for n, (kind, y) in enumerate(businesses)
    ]


@pytest.fixture
def businesses(conn):
    save(conn, "businesses", licenses(BUSINESSES))


@pytest.fixture
def addresses(conn, businesses):
    save(
        conn,
        "addresses",
        [Record(name, longitude=-122.33, latitude=y) for name, y in ADDRESSES.items()],
    )


def get(**params):
    query = {"latitude": 47.60, "longitude": -122.33} | params
    return client.get("/v1/businesses", params=query)


def test_counts_each_kind_within_half_a_mile(businesses):
    body = get().json()
    assert body["radius_miles"] == 0.5
    assert body["nearby"] == 4
    assert body["kinds"] == {
        "restaurants": 2,
        "coffee_and_bakeries": 1,
        "bars": 0,
        "groceries": 0,
        "shops": 1,
    }
    assert body["citywide"] is None


def test_compares_with_the_middle_sampled_address(addresses):
    # Half a mile is 0.00724 degrees.
    # a (47.604): 3 restaurants and 1 shop; the cafe is 0.0075 away. In all, 4.
    # b (47.620): 1 shop and 1 bar. In all, 2.
    # c (47.650): nothing.
    assert get().json()["citywide"] == {
        "addresses": 3,
        "nearby": 2,
        "kinds": {
            "restaurants": 0,
            "coffee_and_bakeries": 0,
            "bars": 0,
            "groceries": 0,
            "shops": 1,
        },
    }


def test_the_comparison_changes_when_the_list_is_loaded_again(addresses):
    assert get().json()["citywide"]["nearby"] == 2
    # Now b has 3 and c has 1, so the middle of 3, 1 and 0 is 1.
    with refresh("businesses") as r:
        r.save(licenses([("bars", 47.62)] * 3 + [("bars", 47.65)]))
        r.delete_unseen()
        r.covers_from = r.covers_to = r.source_updated_at = UPDATED
    citywide = get().json()["citywide"]
    assert (citywide["nearby"], citywide["kinds"]["bars"]) == (1, 1)
    assert citywide["kinds"]["shops"] == 0


def test_gives_the_source_and_says_when_an_update_failed(businesses):
    with pytest.raises(RuntimeError), refresh("businesses"):
        raise RuntimeError("the source is down")
    body = get().json()
    assert body["source"]["name"] == "List of businesses"
    assert body["source"]["source_updated_at"] == "2026-12-23T08:00:00Z"
    assert body["source"]["last_attempt_failed"] is True
    assert body["nearby"] == 4


def test_answers_that_nothing_is_loaded(database_url):
    response = get()
    assert response.status_code == 503
    assert response.json()["detail"] == (
        "Shops and restaurants have not been loaded yet"
    )


@pytest.mark.parametrize("bad", [{"latitude": 91}, {"longitude": 181}])
def test_refuses_impossible_searches(database_url, bad):
    assert get(**bad).status_code == 422


def test_counts_each_neighborhood(conn):
    save_areas(conn, ("East", -122.33), ("West", -122.34), ("Far", -122.30))
    points = [
        ("restaurants", -122.325, 47.605),
        ("shops", -122.325, 47.605),
        # 11 m north of East, and then 56 m.
        ("shops", -122.325, 47.6101),
        ("bars", -122.325, 47.6105),
        # On the border that East and West share.
        ("bars", -122.33, 47.605),
        # Outside both, and closer to West.
        ("groceries", -122.3399, 47.5999),
    ]
    save(
        conn,
        "businesses",
        [
            Record(str(n), longitude=x, latitude=y, attributes={"kind": kind})
            for n, (kind, x, y) in enumerate(points)
        ],
    )
    body = client.get("/v1/neighborhoods/businesses").json()
    found = body["neighborhoods"]
    none = dict.fromkeys(
        ["restaurants", "coffee_and_bakeries", "bars", "groceries", "shops"], 0
    )
    assert {name: one["kinds"] for name, one in found.items()} == {
        "East": none | {"restaurants": 1, "shops": 2, "bars": 1},
        "Far": none,
        "West": none | {"groceries": 1},
    }
    assert [one["total"] for one in found.values()] == [4, 0, 1]
    # Each is 1,112 m by 752 m, or 0.323 square miles. 4 / 0.323 is 12.4.
    assert found["East"]["per_square_mile"] == pytest.approx(12.4, abs=0.1)
    # Sent unrounded, so that the site rounds only once.
    area = conn.execute(
        "SELECT square_miles FROM neighborhood WHERE name = 'East'"
    ).fetchone()["square_miles"]
    assert found["East"]["per_square_mile"] == pytest.approx(4 / area, rel=1e-9)
    assert found["Far"]["per_square_mile"] == 0
    # The middle of 4, 0 and 1, and of each kind.
    assert body["middle"]["total"] == 1
    assert body["middle"]["kinds"] == none
    assert body["middle"]["per_square_mile"] == pytest.approx(3.1, abs=0.1)
    assert body["source"]["name"] == "List of businesses"


def test_neighborhoods_need_both_the_outlines_and_the_list(conn):
    response = client.get("/v1/neighborhoods/businesses")
    assert response.status_code == 503
    assert response.json()["detail"] == "Neighborhoods have not been loaded yet"
    save_areas(conn, ("East", -122.33))
    response = client.get("/v1/neighborhoods/businesses")
    assert response.status_code == 503
    assert response.json()["detail"] == (
        "Shops and restaurants have not been loaded yet"
    )
