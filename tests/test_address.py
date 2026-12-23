import json
from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient

from api.main import app
from ingest.refresh import Record, refresh

client = TestClient(app)

# Made-up addresses in the form the city's list uses.
LISTED = [
    ("1 TEST ST", "98101"),
    ("5 NE TEST ST", "98105"),
    ("100 E PINE ST", "98122"),
    ("100 PINE ST", "98101"),
    ("158 22ND AVE", "98122"),
    ("158A 22ND AVE", "98122"),
    ("158B 22ND AVE", "98122"),
    ("160A 22ND AVE", "98122"),
    ("160B 22ND AVE", "98122"),
    ("158 E PINE ST", "98122"),
    ("159 E PIKE ST", "98122"),
    ("500 BROADWAY E", "98102"),
    ("520 14TH AVE E", "98112"),
    ("600 4TH AVE", "98104"),
    ("600 4TH AVE N", "98109"),
    ("600 W GREEN LAKE DR N", "98103"),
    ("700 S WASHINGTON ST", "98104"),
    ("1414 1ST AVE", "98101"),
    ("1414 1ST AVE W", "98119"),
    ("1500 N 45TH ST", "98103"),
    ("1500 NE 45TH ST", "98105"),
    ("4700 42ND AVE SW", "98116"),
    ("5000 35TH AVE NE", "98105"),
    ("9000 M L KING JR WAY S", "98118"),
    ("9100 S MOUNT BAKER BLVD", "98144"),
]


@pytest.fixture
def addresses(conn):
    conn.execute(
        "INSERT INTO dataset (key, name, publisher, source_url) VALUES"
        " ('addresses', 'Addresses', 'Test publisher', 'https://example.org')"
    )
    with refresh("addresses") as r:
        r.save(
            Record(
                source_id=str(i),
                longitude=-122.33,
                latitude=47.60,
                attributes={
                    "address": address,
                    "number": address.split()[0].rstrip("AB"),
                    "zip": zip_code,
                },
            )
            for i, (address, zip_code) in enumerate(LISTED)
        )
        r.covers_from = r.covers_to = datetime(2026, 12, 22, tzinfo=UTC)


def search(typed):
    return client.post(
        "/v1/address",
        content=json.dumps({"address": typed}),
        headers={"Content-Type": "application/json"},
    )


def found(typed):
    response = search(typed)
    assert response.status_code == 200, response.json()
    return [match["address"] for match in response.json()["matches"]]


def test_finds_a_seattle_address(addresses):
    assert search("1 Test St").json() == {
        "matches": [{"address": "1 TEST ST", "latitude": 47.60, "longitude": -122.33}]
    }


@pytest.mark.parametrize(
    ("typed", "listed"),
    [
        ("1 test street", "1 TEST ST"),
        ("1 Test St, Seattle", "1 TEST ST"),
        ("1 Test St Seattle WA 98101", "1 TEST ST"),
        ("1 Test St, Seattle, Washington 98101-1234, USA", "1 TEST ST"),
        ("1 Test St 98101", "1 TEST ST"),
        ("1 Test St WA", "1 TEST ST"),
        ("1 Test St Apt B", "1 TEST ST"),
        ("1 Test St #S, Seattle", "1 TEST ST"),
        ("1 Test St, 5th Floor", "1 TEST ST"),
        ("1 Tset St", "1 TEST ST"),
        ("5 Northeast Test St", "5 NE TEST ST"),
        ("5000 35 Ave NE", "5000 35TH AVE NE"),
        ("700 S Washington", "700 S WASHINGTON ST"),
        ("700 S Washington St, Seattle, Washington", "700 S WASHINGTON ST"),
        ("4700 42nd Ave SW, West Seattle, WA", "4700 42ND AVE SW"),
        ("4700 42nd Ave SW West Seattle", "4700 42ND AVE SW"),
        ("4700 42nd Avenue Southwest West Seattle", "4700 42ND AVE SW"),
        ("1414 1st Ave West Seattle", "1414 1ST AVE W"),
        ("1414 1st Ave West, Seattle", "1414 1ST AVE W"),
        ("500 Broadway Ave E", "500 BROADWAY E"),
        ("600 West Greenlake Dr N", "600 W GREEN LAKE DR N"),
        ("9000 MLK Jr Way S", "9000 M L KING JR WAY S"),
        ("9000 Martin Luther King Way South", "9000 M L KING JR WAY S"),
        ("9000 Martin Luther King Junior Way S", "9000 M L KING JR WAY S"),
        ("9100 S Mt Baker Boulevard", "9100 S MOUNT BAKER BLVD"),
        ("158 E Pine St", "158 E PINE ST"),
        ("158 B 22nd Ave", "158B 22ND AVE"),
        ("158-b 22nd Ave", "158B 22ND AVE"),
        ("1 Test St\ud800", "1 TEST ST"),
    ],
)
def test_accepts_other_ways_to_write_an_address(addresses, typed, listed):
    assert found(typed) == [listed]


@pytest.mark.parametrize(
    "typed",
    [
        "1 Test St Bellevue",
        "1 Test St, Bellevue, WA",
        "1 Test St, Bellevue, Seattle, WA",
        "1 Test St, Bellevue, WA 98101",
        "1 Test St Federal Way",
        "1 Test St 98004",
        "1 Test St, Seattle, WA 98199",
    ],
)
def test_never_swaps_another_city_or_zip_for_seattle(addresses, typed):
    assert search(typed).status_code == 404


@pytest.mark.parametrize(
    "typed",
    [
        "5000 NE 35th St",
        "5000 35th Ave NW",
        "5000 45th Ave NE",
        "5001 35th Ave NE",
        "520 14th Ave West Seattle",
        "600 4th Ave NW",
        "600 4th St",
        "5 N Test St",
        "1 Test St SW",
        "158C 22nd Ave",
        "1 Other St",
    ],
)
def test_never_changes_a_number_street_type_or_direction(addresses, typed):
    response = search(typed)
    assert response.status_code == 404
    assert "not in the city's list" in response.json()["detail"]


def test_lists_every_address_when_a_part_is_left_out(addresses):
    assert found("1500 45th St") == ["1500 N 45TH ST", "1500 NE 45TH ST"]
    assert found("1500 45th") == ["1500 N 45TH ST", "1500 NE 45TH ST"]
    assert found("1500 45th St 98105") == ["1500 NE 45TH ST"]


def test_word_for_word_match_comes_first(addresses):
    assert found("600 4th Ave") == ["600 4TH AVE", "600 4TH AVE N"]
    assert found("600 4th Ave N") == ["600 4TH AVE N"]
    # Here the exact match is second in alphabetical order.
    assert found("100 Pine St") == ["100 PINE ST", "100 E PINE ST"]


def test_lettered_buildings_are_offered_when_the_plain_number_is_not_listed(addresses):
    assert found("158 22nd Ave") == ["158 22ND AVE"]
    assert found("160 22nd Ave") == ["160A 22ND AVE", "160B 22ND AVE"]


def test_a_real_street_is_never_taken_for_a_misspelling(addresses):
    assert found("158 E Pien St") == ["158 E PINE ST"]
    assert search("158 E Pike St").status_code == 404


def test_spelling_is_not_checked_for_a_long_list_of_words(addresses, monkeypatch):
    def fail(words):
        raise AssertionError("checked the spelling of too many words")

    monkeypatch.setattr("api.address._used_in_addresses", fail)
    assert search("1 aa bb cc dd ee ff").status_code == 404
    with pytest.raises(AssertionError):
        search("1 aa bb cc dd ee")


def test_exact_spelling_beats_a_similar_one(addresses, conn):
    with refresh("addresses") as r:
        r.save(
            Record(
                source_id=name,
                longitude=-122.33,
                latitude=47.60,
                attributes={"address": f"9 {name} ST", "number": "9", "zip": "98101"},
            )
            for name in ("WARREN", "WARRENS")
        )
        r.covers_from = r.covers_to = datetime(2026, 12, 22, tzinfo=UTC)
    assert found("9 Warren St") == ["9 WARREN ST"]


@pytest.mark.parametrize(
    "typed", ["  ", ",", "Apt 5", "nowhere", "4th Ave and James St", "600"]
)
def test_asks_for_a_house_number_and_street(typed):
    response = search(typed)
    assert response.status_code == 422
    assert "house number and street" in response.json()["detail"]


def test_long_text_is_refused_before_any_pattern_runs(addresses, monkeypatch):
    class Fail:
        def sub(self, *_):
            raise AssertionError("a pattern ran on long text")

    monkeypatch.setattr("api.address.COUNTRY", Fail())
    for length in (101, 24_000):
        response = search("." * length)
        assert response.status_code == 422
        assert "too long" in response.json()["detail"]
    with pytest.raises(AssertionError):
        search("." * 100)


def test_missing_list_is_not_reported_as_no_match(database_url):
    response = search("1 Test St")
    assert response.status_code == 503
    assert "has not been loaded" in response.json()["detail"]


def test_database_failure_is_not_reported_as_no_match(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql://127.0.0.1:1/none")
    response = search("1 Test St")
    assert response.status_code == 503
    assert response.json() == {"detail": "Address lookup is unavailable"}


def test_address_is_not_accepted_in_the_url():
    params = {"q": "1 Test St", "address": "1 Test St"}
    assert client.get("/v1/address", params=params).status_code == 405
    assert client.post("/v1/address", params=params).status_code == 422
