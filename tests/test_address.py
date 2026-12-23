from http.client import BadStatusLine, IncompleteRead

import pytest
from fastapi.testclient import TestClient

from api.address import get_geocode
from api.main import app

client = TestClient(app)

SEATTLE, OTHER_CITY = "5363000", "5305210"


def match(address="1 TEST ST, SEATTLE, WA, 98101", geoid=SEATTLE):
    """A made-up match in the shape the Census Geocoder returns."""
    return {
        "matchedAddress": address,
        "coordinates": {"x": -122.33, "y": 47.60},
        "geographies": {"Incorporated Places": [{"GEOID": geoid}] if geoid else []},
    }


@pytest.fixture
def lookup():
    """Look up an address with the geocoder replaced; also records what it got."""
    asked = []

    def run(typed, *matches, reply=None, error=None):
        def geocode(text):
            asked.append(text)
            if error:
                raise error
            return reply or {"result": {"addressMatches": list(matches)}}

        app.dependency_overrides[get_geocode] = lambda: geocode
        return client.post("/v1/address", json={"address": typed})

    run.asked = asked
    yield run
    app.dependency_overrides.clear()


def test_finds_a_seattle_address(lookup):
    response = lookup("1 Test St", match())
    assert response.status_code == 200
    assert response.json() == {
        "matches": [
            {
                "address": "1 TEST ST, SEATTLE, WA, 98101",
                "latitude": 47.60,
                "longitude": -122.33,
            }
        ]
    }


@pytest.mark.parametrize("typed", ["1 Test St", "12345 Test St", "1 Washington St"])
def test_adds_seattle_when_no_place_is_named(lookup, typed):
    lookup(typed)
    assert lookup.asked == [f"{typed}, Seattle, WA"]


@pytest.mark.parametrize(
    "typed",
    [
        "1 Test St, seattle",
        "1 Test St Seattle WA 98101",
        "1 Test St 98101",
        "747 Market St, Tacoma, WA",
        "747 Market St, Tacoma",
        "747 Market St Tacoma WA",
        "100 Main St, Bellevue, WA 98004",
    ],
)
def test_sends_a_named_place_exactly_as_typed(lookup, typed):
    lookup(typed)
    assert lookup.asked == [typed]


@pytest.mark.parametrize(
    "typed",
    [
        "1 Test St Bellevue",
        "1 Test St, Bellevue, WA",
        "1 Test St, Bellevue, WA 98101",
        "1 Test St Federal Way",
        "1 Test St 98004",
        "1 Test St, Seattle, WA 98199",
    ],
)
def test_never_swaps_another_city_or_zip_for_seattle(lookup, typed):
    response = lookup(typed, match())
    assert response.status_code == 404
    assert "No matching" in response.json()["detail"]


@pytest.mark.parametrize(
    "typed",
    [
        "1 test street",
        "1 Test St Apt B",
        "1 Test St #S, Seattle",
        "1 Test St 98101-1234",
        "1 Tset St, Seattle",
    ],
)
def test_accepts_other_ways_to_write_the_same_address(lookup, typed):
    assert lookup(typed, match()).status_code == 200


def test_never_drops_or_changes_a_typed_direction(lookup):
    northeast = match("1 NE TEST ST, SEATTLE, WA, 98105")
    assert lookup("1 Northeast Test St", northeast).status_code == 200
    assert lookup("1 N Test St", northeast).status_code == 404
    assert lookup("1 Test St SW, Seattle", match()).status_code == 404


def test_returns_every_distinct_seattle_match(lookup):
    north = "1500 N 45TH ST, SEATTLE, WA, 98103"
    northeast = "1500 NE 45TH ST, SEATTLE, WA, 98105"
    response = lookup(
        "1500 45th St",
        match(north),
        match(northeast),
        match(north),
        match("1500 45TH ST, ELSEWHERE, WA, 98000", OTHER_CITY),
    )
    found = [m["address"] for m in response.json()["matches"]]
    assert found == [north, northeast]


@pytest.mark.parametrize("geoid", [OTHER_CITY, None])
def test_rejects_addresses_outside_the_city_limits(lookup, geoid):
    response = lookup("1 Test St", match(geoid=geoid))
    assert response.status_code == 404
    assert "outside the Seattle city limits" in response.json()["detail"]


def test_no_match(lookup):
    response = lookup("nowhere")
    assert response.status_code == 404
    assert "No matching" in response.json()["detail"]


def test_length_limit_counts_the_added_city(lookup):
    # ", Seattle, WA" is 13 characters and the geocoder allows 100.
    assert lookup("1" * 87).status_code == 404
    assert len(lookup.asked[0]) == 100
    assert lookup("1" * 88).status_code == 422
    assert lookup("1" * 91 + ", Seattle").status_code == 404
    response = lookup("1" * 92 + ", Seattle")
    assert response.status_code == 422
    assert "too long" in response.json()["detail"]
    assert len(lookup.asked) == 2


def test_blank_address_is_not_looked_up(lookup):
    assert lookup("  ").status_code == 422
    assert lookup.asked == []


@pytest.mark.parametrize(
    "error", [TimeoutError(), IncompleteRead(b""), BadStatusLine(""), ValueError()]
)
def test_geocoder_failure_is_not_reported_as_no_match(lookup, error):
    response = lookup("1 Test St", error=error)
    assert response.status_code == 503
    assert response.json() == {"detail": "Address lookup is unavailable"}


@pytest.mark.parametrize(
    "reply",
    [
        ["unexpected"],
        {"result": None},
        {"result": {"addressMatches": None}},
        {"result": {"addressMatches": [{"matchedAddress": "1 TEST ST"}]}},
    ],
)
def test_unexpected_reply_is_reported_as_unavailable(lookup, reply):
    assert lookup("1 Test St", reply=reply).status_code == 503


def test_address_is_not_accepted_in_the_url(lookup):
    lookup("1 Test St", match())
    params = {"q": "1 Test St", "address": "1 Test St"}
    assert client.get("/v1/address", params=params).status_code == 405
    assert client.post("/v1/address", params=params).status_code == 422
    assert len(lookup.asked) == 1
