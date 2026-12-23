import pytest
from fastapi.testclient import TestClient

from api.address import get_geocode
from api.main import app

client = TestClient(app)


def match(geoid):
    """A made-up match in the shape the Census Geocoder returns."""
    return {
        "matchedAddress": "1 TEST ST, SEATTLE, WA, 98101",
        "coordinates": {"x": -122.33, "y": 47.60},
        "geographies": {"Incorporated Places": [{"GEOID": geoid}] if geoid else []},
    }


@pytest.fixture
def lookup():
    """Look up an address with the geocoder replaced; also records what it got."""
    asked = []

    def run(q, *matches, error=None):
        def geocode(text):
            asked.append(text)
            if error:
                raise error
            return {"result": {"addressMatches": list(matches)}}

        app.dependency_overrides[get_geocode] = lambda: geocode
        return client.get("/v1/address", params={"q": q})

    run.asked = asked
    yield run
    app.dependency_overrides.clear()


def test_finds_a_seattle_address(lookup):
    response = lookup("1 Test St", match("5363000"))
    assert response.status_code == 200
    assert response.json() == {
        "address": "1 TEST ST, SEATTLE, WA, 98101",
        "latitude": 47.60,
        "longitude": -122.33,
    }


def test_adds_the_city_only_when_it_is_missing(lookup):
    lookup("1 Test St", match("5363000"))
    lookup("1 Test St, seattle", match("5363000"))
    assert lookup.asked == ["1 Test St, Seattle, WA", "1 Test St, seattle"]


@pytest.mark.parametrize("geoid", ["5305210", None])
def test_rejects_addresses_outside_the_city_limits(lookup, geoid):
    response = lookup("1 Test St", match(geoid))
    assert response.status_code == 404
    assert "outside the Seattle city limits" in response.json()["detail"]


def test_no_match(lookup):
    response = lookup("nowhere")
    assert response.status_code == 404
    assert "No matching" in response.json()["detail"]


def test_geocoder_failure_is_not_reported_as_no_match(lookup):
    assert lookup("1 Test St", error=TimeoutError()).status_code == 503
