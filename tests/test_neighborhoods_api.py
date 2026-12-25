"""Uses the two made-up neighborhoods, West and East, of test_neighborhoods.py.

The 30 days are 22 November to 21 December 2026. Counts can be made by hand.
"""

import pytest
from fastapi.testclient import TestClient

from api.main import app
from ingest import neighborhoods
from ingest.neighborhoods import run, save_counts
from ingest.refresh import Record, refresh
from tests.test_fire_calls_api import pacific
from tests.test_neighborhoods import EAST, IN_EAST, IN_WEST, NOWHERE, WEST, source

client = TestClient(app)


@pytest.fixture
def datasets(conn, monkeypatch):
    monkeypatch.setattr(neighborhoods, "NEIGHBORHOODS", 2)
    for key in ("fire_calls", "service_requests", "transit"):
        conn.execute(
            "INSERT INTO dataset (key, name, publisher, source_url) VALUES"
            " (%s, %s, 'Test', 'https://example.org')",
            [key, key],
        )
    return conn


@pytest.fixture
def city(datasets):
    run(source(WEST, EAST))
    return datasets


def load(key, field, groups):
    """`groups`: year, longitude, kind, how many, and the day if not 1 December."""
    with refresh(key) as r:
        r.covers_from, r.covers_to = pacific("2024-11-01"), pacific("2026-12-22")
        r.save(
            Record(
                f"{n}-{i}",
                occurred_at=pacific(f"{year}-{day[0] if day else '12-01'}T10:00"),
                longitude=longitude,
                latitude=None if longitude is None else 47.605,
                attributes={field: kind},
            )
            for n, (year, longitude, kind, records, *day) in enumerate(groups)
            for i in range(records)
        )
        save_counts(r.conn, key, r.covers_from, r.covers_to)


REQUESTS = [
    (2026, IN_WEST, "Graffiti", 12),
    (2026, IN_WEST, "Street Sign Maintenance", 2),
    (2026, IN_WEST, "Traffic Signal Maintenance", 1),
    (2026, IN_EAST, "Pothole", 3),
    (2026, NOWHERE, "Pothole", 1),
    (2026, None, "Pothole", 1),
    (2025, IN_WEST, "Graffiti", 8),
    (2024, IN_WEST, "Graffiti", 12),
]


# Before the 30 days but within the 60, so that the two are never close enough for
# the shorter one to be hidden.
EARLIER = [
    (year, longitude, kind, 100, "11-10")
    for year in (2024, 2025, 2026)
    for longitude in (IN_WEST, IN_EAST)
    for kind in ("medical", "fire", "other")
]


def layer(days=30):
    response = client.get("/v1/neighborhoods/counts", params={"days": days})
    assert response.status_code == 200
    (found,) = response.json()["layers"]
    return found


def test_counts_each_neighborhood(city):
    load("service_requests", "type", REQUESTS)
    found = layer()
    assert found["key"] == "service_requests"
    assert found["period"] == {"first_day": "2026-11-22", "last_day": "2026-12-21"}
    assert [p["last_day"] for p in found["past_periods"]] == [
        "2025-12-21",
        "2024-12-21",
    ]
    west, east = found["neighborhoods"]["West"], found["neighborhoods"]["East"]
    assert west["count"] == 15
    assert west["past"] == [8, 12]
    assert west["past_average"] == 10
    assert west["change"] == 0.5  # 15 against 10
    # 15 in 0.323 square miles.
    assert west["per_square_mile"] == pytest.approx(46.5, abs=0.2)
    assert west["by_kind"]["graffiti"] == {
        "count": 12,
        "past": [8, 12],
        "past_average": 10,
        "change": pytest.approx(0.2),
    }
    assert west["by_kind"]["signs_and_signals"]["count"] == 3
    assert west["by_kind"]["potholes"]["count"] == 0
    # Small counts of street requests are shown, but too small to judge a change.
    assert (east["count"], east["past"], east["change"]) == (3, [0, 0], None)


def test_citywide_counts_every_record(city):
    load("service_requests", "type", REQUESTS)
    citywide = layer()["citywide"]
    assert citywide["count"] == 20
    assert citywide["past"] == [8, 12]
    assert citywide["by_kind"]["potholes"]["count"] == 5


def test_past_years_the_source_does_not_cover_are_left_out(city):
    load("service_requests", "type", REQUESTS)
    west = layer(days=365)["neighborhoods"]["West"]
    # 365 days one year back reach 22 December 2024, and two years back too far.
    assert (west["count"], west["past"]) == (15, [8])


def test_small_fire_and_medical_totals_are_null(city):
    calls = [
        (2026, IN_WEST, "medical", 60),
        (2026, IN_WEST, "fire", 19),
        (2026, IN_WEST, "other", 30),
        (2026, IN_EAST, "medical", 100),
        (2026, IN_EAST, "fire", 100),
        (2026, IN_EAST, "other", 100),
        *((2025, x, k, 50) for x in (IN_WEST, IN_EAST) for k in ("medical", "fire")),
        *((2025, x, "other", 50) for x in (IN_WEST, IN_EAST)),
        *((2024, x, "medical", 5) for x in (IN_WEST, IN_EAST)),
        *EARLIER,
    ]
    load("fire_calls", "group", calls)
    west = layer()["neighborhoods"]["West"]
    assert west["count"] == 109
    kinds = west["by_kind"]
    # Fire is under 20. Other, the next smallest, would give it away.
    assert [kinds[k]["count"] for k in ("medical", "fire", "other")] == [60, None, None]
    # 5 calls in 2024 are hidden, and so is what they would follow from.
    assert west["past"] == [150, None]
    assert west["past_average"] is None
    assert west["change"] is None
    assert kinds["medical"]["past"] == [50, None]
    assert kinds["medical"]["past_average"] is None


def test_a_hidden_total_has_no_rate(city):
    load("fire_calls", "group", [(2026, IN_WEST, "medical", 5)])
    west = layer()["neighborhoods"]["West"]
    assert (west["count"], west["per_square_mile"]) == (None, None)


def test_a_hidden_count_has_no_change_beside_a_past_average(city):
    load(
        "fire_calls",
        "group",
        [(year, x, "medical", 40) for year in (2025, 2024) for x in (IN_WEST, IN_EAST)]
        + [(2026, x, "medical", 5) for x in (IN_WEST, IN_EAST)]
        + EARLIER,
    )
    west = layer()["neighborhoods"]["West"]
    assert (west["count"], west["past_average"], west["change"]) == (None, 40, None)


def test_close_periods_do_not_give_away_the_calls_between_them(city):
    both = (IN_WEST, IN_EAST)
    calls = [(2026, x, "medical", 50) for x in both]
    calls += [(2026, x, "medical", 5, "11-10") for x in both]
    load("fire_calls", "group", calls)
    # 55 less 50 would show 5 calls from 23 October to 21 November.
    assert layer(days=30)["neighborhoods"]["West"]["count"] is None
    assert layer(days=365)["neighborhoods"]["West"]["count"] == 55


def test_says_which_layers_are_missing(city):
    load("service_requests", "type", REQUESTS)
    body = client.get("/v1/neighborhoods/counts").json()
    assert body["not_loaded"] == ["fire_calls", "building_permits"]


@pytest.mark.parametrize("path", ["", "/counts", "/transit"])
def test_unavailable_before_the_outlines_load(datasets, path):
    load("service_requests", "type", REQUESTS)
    assert client.get(f"/v1/neighborhoods{path}").status_code == 503


@pytest.mark.parametrize("path", ["/counts", "/transit"])
def test_unavailable_before_the_figures_load(city, path):
    assert client.get(f"/v1/neighborhoods{path}").status_code == 503


def test_only_the_measured_periods_are_accepted(city):
    load("service_requests", "type", REQUESTS)
    response = client.get("/v1/neighborhoods/counts", params={"days": 45})
    assert response.status_code == 422


def test_outlines(city):
    response = client.get("/v1/neighborhoods")
    assert "max-age" in response.headers["cache-control"]
    body = response.json()
    assert body["source"]["source_updated_at"].startswith("2025-03-04")
    east, west = body["neighborhoods"]
    assert (east["name"], west["name"]) == ("East", "West")
    assert (west["district"], west["other_names"]) == (
        "Middle",
        ["Old West", "Far Side"],
    )
    assert west["square_miles"] == pytest.approx(0.323, abs=0.001)
    assert -122.34 < west["label"]["longitude"] < -122.33
    assert 47.60 < west["label"]["latitude"] < 47.61
    assert west["outline"]["type"] == "MultiPolygon"
    corners = {tuple(point) for point in west["outline"]["coordinates"][0][0]}
    assert corners == {
        (-122.34, 47.6),
        (-122.33, 47.6),
        (-122.33, 47.61),
        (-122.34, 47.61),
    }


def test_transit(city):
    with refresh("transit") as r:
        r.covers_from, r.covers_to = pacific("2026-12-22"), pacific("2027-01-22")
        for n, (day, date) in enumerate(
            {"weekday": "01-06", "saturday": "01-09", "sunday": "01-10"}.items()
        ):
            r.conn.execute(
                "INSERT INTO transit_trip VALUES (%s, 'feed', %s, %s, %s, %s,"
                " 'Agency', '10', '10', 'bus', '0')",
                [n, str(n), day, f"2027-{date}", str(n)],
            )
        r.conn.execute("INSERT INTO transit_sample VALUES ('1', 9, 2, 4, 5, 1)")
        r.conn.execute(
            "INSERT INTO neighborhood_transit VALUES ('West', 300, 80, 210.5, 2, 15)"
        )
    body = client.get("/v1/neighborhoods/transit").json()
    assert body["neighborhoods"] == {
        "West": {
            "weekday": 300,
            "weekday_evening": 80,
            "weekend": 210.5,
            "frequent_routes": 2,
            "addresses": 15,
        }
    }
    assert body["citywide"]["weekday"] == 9
    assert body["typical_days"]["sunday"] == "2027-01-10"


def permits(**params):
    return client.get("/v1/neighborhoods/permits", params={"days": 30} | params)


def load_permits(conn, spots):
    conn.execute(
        "INSERT INTO dataset (key, name, publisher, source_url) VALUES"
        " ('building_permits', 'Permits', 'Test', 'https://example.org')"
    )
    with refresh("building_permits") as r:
        r.covers_from, r.covers_to = pacific("2024-11-01"), pacific("2026-12-22")
        r.save(
            Record(
                name,
                occurred_at=pacific(f"{day}T10:00"),
                longitude=longitude,
                latitude=latitude,
                attributes={
                    "permittypemapped": "Demolition",
                    "originaladdress1": "1 TEST ST",
                },
            )
            for name, day, longitude, latitude in spots
        )
        save_counts(r.conn, "building_permits", r.covers_from, r.covers_to)


def test_lists_the_permits_in_one_neighborhood(city):
    """West runs from -122.34 to the border at -122.33, and up to 47.61."""
    load_permits(
        city,
        [
            ("inside", "2026-12-01", -122.335, 47.605),
            ("newer", "2026-12-02", -122.335, 47.605),
            # 11 m north of West, and then 111 m.
            ("just-north", "2026-11-22", -122.335, 47.6101),
            ("too-far-north", "2026-12-01", -122.335, 47.611),
            # On the shared border, so the first name in the alphabet has it.
            ("border", "2026-12-01", -122.33, 47.605),
            ("too-early", "2026-11-21", -122.335, 47.605),
            ("nowhere", "2026-12-01", None, None),
        ],
    )
    body = permits(name="West").json()
    assert body["period"] == {"first_day": "2026-11-22", "last_day": "2026-12-21"}
    assert body["source"]["name"] == "Permits"
    assert [p["number"] for p in body["permits"]] == ["newer", "inside", "just-north"]
    assert body["permits"][0] == {
        "number": "newer",
        "issued_on": "2026-12-02",
        "kind": "demolition",
        "type": "Demolition",
        "status": None,
        "address": "1 TEST ST",
        "url": None,
        "latitude": 47.605,
        "longitude": -122.335,
    }
    assert [p["number"] for p in permits(name="East").json()["permits"]] == ["border"]
    # The same ones as are counted.
    layers = client.get("/v1/neighborhoods/counts", params={"days": 30}).json()
    [layer] = [one for one in layers["layers"] if one["key"] == "building_permits"]
    assert layer["neighborhoods"]["West"]["count"] == 3
    assert layer["neighborhoods"]["East"]["count"] == 1


def test_refuses_permits_it_cannot_place(city):
    assert permits(name="West").status_code == 503
    load_permits(city, [])
    assert permits(name="West").json()["permits"] == []
    assert permits(name="Atlantis").status_code == 404
    assert permits().status_code == 422
    assert permits(name="West", days=366).status_code == 422


def test_permits_need_the_outlines(datasets):
    load_permits(datasets, [])
    response = permits(name="West")
    assert response.status_code == 503
    assert response.json()["detail"] == "Neighborhoods have not been loaded yet"
