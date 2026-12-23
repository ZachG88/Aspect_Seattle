"""Every expected number here can be worked out by hand from PLACES.

The search point is (47.60, -122.33). One degree of latitude there is 111,176 m,
so 0.001 degrees is 111.2 m, or 0.0691 miles. Half a mile is 804.7 m: 0.0070
degrees is 778 m (inside) and 0.0075 is 834 m (outside).
"""

from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient

from api.main import app
from ingest.refresh import Record, refresh

client = TestClient(app)

UPDATED = datetime(2026, 12, 23, 8, tzinfo=UTC)
# Kind, name, latitude.
PLACES = [
    ("museums_and_sights", "Close Museum", 47.601),
    ("museums_and_sights", "Edge Museum", 47.607),
    ("museums_and_sights", "Outside Museum", 47.6075),
    ("viewpoints", "South View", 47.5965),
    ("libraries", "Far Library", 47.62),
]
OPEN = {"Close Museum": "Sundays", "Far Library": "Mondays"}
# The sampled addresses, by latitude.
ADDRESSES = {"a": 47.604, "b": 47.62, "c": 47.65}


def load(key, records, updated=UPDATED):
    with refresh(key) as r:
        r.save(records)
        r.covers_from = r.covers_to = r.source_updated_at = updated


@pytest.fixture
def places(conn):
    for key in {kind for kind, *_ in PLACES} | {"addresses"}:
        conn.execute(
            "INSERT INTO dataset (key, name, publisher, source_url)"
            " VALUES (%s, %s, 'Test', 'https://example.org')",
            [key, f"List of {key}"],
        )
    for key in {kind for kind, *_ in PLACES}:
        load(
            key,
            [
                Record(
                    name,
                    longitude=-122.33,
                    latitude=latitude,
                    attributes={
                        "name": name,
                        "address": "1 TEST ST",
                        "website": "https://example.org/visit",
                        "open": OPEN.get(name),
                    },
                )
                for kind, name, latitude in PLACES
                if kind == key
            ],
        )


@pytest.fixture
def addresses(places):
    load(
        "addresses",
        [
            Record(name, longitude=-122.33, latitude=latitude)
            for name, latitude in ADDRESSES.items()
        ],
    )


def get(**params):
    query = {"latitude": 47.60, "longitude": -122.33} | params
    return client.get("/v1/attractions", params=query)


def by_kind(body):
    return {kind["key"]: kind for kind in body["kinds"]}


def test_lists_the_places_nearby_closest_first(places):
    body = get().json()
    assert body["radius_miles"] == 0.5
    assert body["nearby"] == 3
    assert [(p["name"], p["kind"]) for p in body["places"]] == [
        ("Close Museum", "museums_and_sights"),
        ("South View", "viewpoints"),
        ("Edge Museum", "museums_and_sights"),
    ]
    assert body["places"][0] == {
        "kind": "museums_and_sights",
        "name": "Close Museum",
        "address": "1 TEST ST",
        "website": "https://example.org/visit",
        "open": "Sundays",
        "miles": pytest.approx(0.0691, abs=0.0002),
        "latitude": 47.601,
        "longitude": -122.33,
    }


def test_counts_each_kind_and_finds_the_nearest_however_far(places):
    kinds = by_kind(get().json())
    assert list(kinds) == ["museums_and_sights", "viewpoints", "libraries"]
    assert [kind["nearby"] for kind in kinds.values()] == [2, 1, 0]
    assert kinds["museums_and_sights"]["nearest"]["name"] == "Close Museum"
    assert kinds["viewpoints"]["nearest"]["open"] is None
    # 0.02 degrees of latitude is 2,224 m.
    assert kinds["libraries"]["nearest"] == {
        "name": "Far Library",
        # Too far to be listed, so this is the only place its days appear.
        "open": "Mondays",
        "miles": pytest.approx(1.382, abs=0.003),
    }


def test_compares_with_the_middle_sampled_address(addresses):
    body = get().json()
    # Nearby: a has the 3 museums, b has the library, c has nothing.
    assert body["citywide"] == {"nearby": 1, "addresses": 3}
    kinds = by_kind(body)
    # Closest museum: a 0.003 degrees, b 0.0125, c 0.0425. The middle is b's.
    assert kinds["museums_and_sights"]["citywide_nearest_miles"] == pytest.approx(
        0.8636, abs=0.002
    )
    # The one viewpoint: a 0.0075, b 0.0235, c 0.0535.
    assert kinds["viewpoints"]["citywide_nearest_miles"] == pytest.approx(
        1.6234, abs=0.004
    )
    # The one library: a 0.016, b 0, c 0.03.
    assert kinds["libraries"]["citywide_nearest_miles"] == pytest.approx(
        1.1054, abs=0.003
    )


def test_a_wider_circle_counts_more_here_and_across_the_city(addresses):
    body = get(radius_miles=2).json()
    assert body["nearby"] == 5
    # 2 miles is 0.02895 degrees. a has all 5, b has all 5, c has none: its
    # closest is the library, 0.03 degrees away.
    assert body["citywide"]["nearby"] == 5


def test_says_which_lists_are_missing(places):
    assert get().json()["not_loaded"] == ["farmers_markets"]


def test_gives_each_list_its_own_source(places):
    source = by_kind(get().json())["viewpoints"]["source"]
    assert source["name"] == "List of viewpoints"
    assert source["source_updated_at"] == "2026-12-23T08:00:00Z"
    assert source["last_attempt_failed"] is False


def test_leaves_the_comparison_out_until_addresses_are_loaded(places):
    body = get().json()
    assert body["citywide"] is None
    assert {k["citywide_nearest_miles"] for k in body["kinds"]} == {None}


def test_keeps_the_old_list_and_says_so_when_an_update_fails(places):
    with pytest.raises(RuntimeError), refresh("viewpoints"):
        raise RuntimeError("the source is down")
    body = get().json()
    assert by_kind(body)["viewpoints"]["source"]["last_attempt_failed"] is True
    assert body["nearby"] == 3


def test_answers_that_nothing_is_loaded(database_url):
    response = get()
    assert response.status_code == 503
    assert response.json()["detail"] == "Places to visit have not been loaded yet"


@pytest.mark.parametrize(
    "bad", [{"latitude": 91}, {"longitude": 181}, {"radius_miles": 3}]
)
def test_refuses_impossible_searches(database_url, bad):
    assert get(**bad).status_code == 422
