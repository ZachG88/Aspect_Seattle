"""Squares are 0.001 degrees of latitude by 1/675 of longitude.

The first square's south-west corner is 47.600, -81000/675 = -120.
"""

import pytest
from fastapi.testclient import TestClient

from api.main import app
from ingest.refresh import Record, refresh
from tests.test_fire_calls_api import pacific

client = TestClient(app)
WIDTH = 1 / 675

# Time, squares north and east of the first, type. All are mid-square.
REQUESTS = [
    ("2026-12-01T10:00", 0, 0, "Graffiti"),
    ("2026-12-21T23:59", 0, 0, "Pothole"),
    ("2026-12-01T10:00", 0, 1, "Pothole"),
    ("2026-12-01T10:00", 2, 0, "Pothole"),
    # Before the 30 days.
    ("2026-11-21T23:59", 0, 0, "Graffiti"),
]


@pytest.fixture
def requests(conn):
    conn.execute(
        "INSERT INTO dataset (key, name, publisher, source_url) VALUES"
        " ('service_requests', 'Requests', 'Test', 'https://example.org')"
    )
    with refresh("service_requests") as r:
        r.covers_from, r.covers_to = pacific("2021-11-01"), pacific("2026-12-22")
        r.save(
            Record(
                str(n),
                occurred_at=pacific(when),
                latitude=47.6005 + north * 0.001,
                longitude=-120 + (east + 0.5) * WIDTH,
                attributes={"type": kind},
            )
            for n, (when, north, east, kind) in enumerate(REQUESTS)
        )


def get(south, west, north, east):
    params = {"south": south, "west": west, "north": north, "east": east, "days": 30}
    return client.get("/v1/street-squares", params=params)


def found(*view):
    return {
        (round((s["south"] - 47.6) * 1000), round((s["west"] + 120) / WIDTH)): s[
            "by_topic"
        ]
        for s in get(*view).json()["squares"]
    }


def test_a_square_counts_in_full_when_the_view_shows_part_of_it(requests):
    # A sliver of the first square, which holds neither of its requests' points.
    assert found(47.6001, -119.9999, 47.6002, -119.9998) == {
        (0, 0): {"graffiti": 1, "potholes": 1}
    }


def test_returns_every_square_in_view(requests):
    everything = found(47.6001, -119.9999, 47.6025, -119.9980)
    assert everything == {
        (0, 0): {"graffiti": 1, "potholes": 1},
        (0, 1): {"potholes": 1},
        (2, 0): {"potholes": 1},
    }
    # One square less at the top.
    assert (2, 0) not in found(47.6001, -119.9999, 47.6015, -119.9980)


def test_gives_the_source_and_period(requests):
    body = get(47.60, -120, 47.61, -119.99).json()
    assert body["source"]["name"] == "Requests"
    assert body["period"] == {"first_day": "2026-11-22", "last_day": "2026-12-21"}


@pytest.mark.parametrize(
    "view",
    [
        (47.60, -120, 47.67, -119.99),  # Too tall.
        (47.60, -120, 47.61, -119.89),  # Too wide.
        (47.61, -120, 47.60, -119.99),  # Upside down.
        (47.60, -119.99, 47.61, -120),
    ],
)
def test_refuses_a_view_that_is_too_large_or_backwards(requests, view):
    assert get(*view).status_code == 422


def test_accepts_the_largest_view(requests):
    # In decimals, 47.61 - 47.55 comes out just above 0.06.
    assert get(47.55, -120.1, 47.61, -120.0).status_code == 200


def test_unavailable_before_the_first_load(database_url):
    assert get(47.60, -120, 47.61, -119.99).status_code == 503
