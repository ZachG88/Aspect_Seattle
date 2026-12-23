"""Every expected number here can be counted by hand from TRIPS.

The search point is (47.60, -122.33). Half a mile is 804.7 m: 0.0070 degrees of
latitude is 778 m (inside) and 0.0075 is 834 m (outside).
"""

import os
from datetime import date, datetime, timedelta

import psycopg
import pytest
from fastapi.testclient import TestClient

from api.comparison import PACIFIC
from api.main import app
from ingest.refresh import refresh

client = TestClient(app)

# ID, name, latitude.
STOPS = [(1, "Close", 47.601), (2, "Edge", 47.607), (3, "Outside", 47.6075)]
DAYS = {
    "weekday": date(2027, 1, 6),
    "saturday": date(2027, 1, 9),
    "sunday": date(2027, 1, 10),
}
# Vehicle trip, day, route, mode, then each stop and hour. All times are whole
# hours, so no route here comes near the 52 departures that make it frequent.
TRIPS = [
    ("w1", "weekday", "10", "bus", {1: 8, 2: 9}),  # One trip, two stops.
    ("w2", "weekday", "10", "bus", {2: 19}),
    ("w3", "weekday", "1 Line", "light rail", {1: 20}),
    ("w4", "weekday", "10", "bus", {3: 9}),  # Never counted: too far.
    ("s1", "saturday", "10", "bus", {1: 9}),
    # One sailing, listed under both of its destinations.
    ("boat", "sunday", "Pier - A", "ferry", {2: 9}),
    ("boat", "sunday", "Pier - B", "ferry", {2: 9}),
]
# Weekday, evening, Saturday, Sunday, frequent routes.
SAMPLE = [(1, 0, 1, 9, 0), (9, 2, 8, 2, 3), (4, 1, 3, 3, 1)]


@pytest.fixture
def dataset(conn):
    conn.execute(
        "INSERT INTO dataset (key, name, publisher, source_url, attribution) VALUES"
        " ('transit', 'Schedules', 'Test', 'https://example.org', 'Thanks')"
    )


def load(extra=(), first=date(2026, 12, 22), last=None):
    last = last or datetime.now(PACIFIC).date() + timedelta(days=30)
    with refresh("transit") as r:
        r.covers_from = _midnight(first)
        r.covers_to = _midnight(last + timedelta(days=1))
        for n, name, latitude in STOPS:
            r.conn.execute(
                "INSERT INTO transit_stop VALUES (%s, 'feed', %s, %s,"
                " ST_MakePoint(-122.33, %s))",
                [n, str(n), name, latitude],
            )
        for n, (vehicle, day, route, mode, stops) in enumerate([*TRIPS, *extra]):
            r.conn.execute(
                "INSERT INTO transit_trip VALUES"
                " (%s, 'feed', %s, %s, %s, %s, 'Agency', %s, %s, %s, '0')",
                [n, str(n), day, DAYS[day], vehicle, route, route, mode],
            )
            for sequence, (stop, hour) in enumerate(stops.items()):
                r.conn.execute(
                    "INSERT INTO transit_departure VALUES (%s, %s, %s, %s)",
                    [stop, n, sequence, int(hour * 3600)],
                )
        for n, values in enumerate(SAMPLE):
            r.conn.execute(
                "INSERT INTO transit_sample VALUES (%s, %s, %s, %s, %s, %s)",
                [str(n), *values],
            )


def _midnight(day):
    return datetime(day.year, day.month, day.day, tzinfo=PACIFIC)


def get(**params):
    query = {"latitude": 47.60, "longitude": -122.33} | params
    return client.get("/v1/transit", params=query)


def test_counts_nearby_trips_and_the_middle_of_the_sample(dataset):
    load()
    body = get().json()
    assert body["radius_miles"] == 0.5
    assert body["nearby"] == {
        "weekday": 3,
        "weekday_evening": 2,  # w2 at exactly 7 PM, and w3
        "weekend": 1,  # One trip on each day
        "frequent_routes": 0,
    }
    # The middle of 1, 4, 9, then 0, 1, 2, then 0, 1, 3. The weekend averages are
    # 5, 5 and 3, so the middle is 5. The middle Saturday and Sunday are both 3.
    assert body["citywide"] == {
        "addresses": 3,
        "weekday": 4,
        "weekday_evening": 1,
        "weekend": 5,
        "frequent_routes": 1,
    }


def test_lists_routes_with_the_most_weekday_trips_first(dataset):
    load()
    routes = get().json()["routes"]
    assert [r["name"] for r in routes] == ["10", "1 Line", "Pier - A", "Pier - B"]
    assert routes[0] == {
        "name": "10",
        "agency": "Agency",
        "mode": "bus",
        "frequent": False,
        "weekday": 2,
        "weekend": 0.5,
        "saturday": 1,
        "sunday": 0,
    }


def test_weekend_is_the_average_of_the_two_days(dataset):
    load([("s2", "saturday", "10", "bus", {1: 10})])
    # Two trips on Saturday and one sailing on Sunday.
    assert get().json()["nearby"]["weekend"] == 1.5


def test_counts_each_trip_in_the_hour_it_first_leaves_nearby(dataset):
    load(
        [
            ("late", "weekday", "10", "bus", {1: 23.9, 2: 24.1}),
            ("night", "weekday", "10", "bus", {1: 25.5}),  # 1:30 AM the next day.
            ("early", "weekday", "10", "bus", {1: 4}),
            ("s2", "saturday", "10", "bus", {1: 27.99}),  # 3:59 AM.
        ]
    )
    body = get().json()
    hours = body["hours"]
    assert [h["hour"] for h in hours] == [*range(4, 24), 0, 1, 2, 3]
    assert {h["hour"]: h["weekday"] for h in hours if h["weekday"]} == {
        4: 1,  # early
        8: 1,  # w1, which also leaves the other stop at 9
        19: 1,  # w2
        20: 1,  # w3
        23: 1,  # late, though it leaves the other stop after midnight
        1: 1,  # night
    }
    # At 9 there is one Saturday trip and one Sunday sailing listed twice. At 3
    # there is one Saturday trip, so half a trip per weekend day.
    assert {h["hour"]: h["weekend"] for h in hours if h["weekend"]} == {9: 1, 3: 0.5}
    assert sum(h["weekday"] for h in hours) == body["nearby"]["weekday"] == 6
    assert sum(h["weekend"] for h in hours) == body["nearby"]["weekend"] == 1.5


def test_marks_the_routes_it_counts_as_frequent(dataset):
    often = [
        (f"f{n}", "weekday", "Often", "bus", {1: 6 + n / 4, 2: 6 + n / 4})
        for n in range(52)
    ]
    load(often)
    body = get().json()
    assert body["nearby"]["frequent_routes"] == 1
    assert [r["name"] for r in body["routes"] if r["frequent"]] == ["Often"]


def test_lists_nearby_stops_closest_first(dataset):
    load()
    assert get().json()["stops"] == [
        {
            "name": "Close",
            "latitude": 47.601,
            "longitude": -122.33,
            "modes": ["bus", "light rail"],
            "routes": ["1 Line", "10"],
        },
        {
            "name": "Edge",
            "latitude": 47.607,
            "longitude": -122.33,
            "modes": ["bus", "ferry"],
            "routes": ["10", "Pier - A", "Pier - B"],
        },
    ]


def test_nowhere_near_a_stop_is_zero_and_not_an_error(dataset):
    load()
    body = get(latitude=47.0).json()
    assert set(body["nearby"].values()) == {0}
    assert body["routes"] == body["stops"] == []
    assert {h["weekday"] for h in body["hours"]} == {0}
    assert len(body["hours"]) == 24
    assert body["citywide"]["weekday"] == 4


def test_reports_the_source_and_the_dates_counted(dataset):
    last = datetime.now(PACIFIC).date()
    load(last=last)
    body = get().json()
    assert body["source"].pop("last_updated")
    assert body["source"] == {
        "name": "Schedules",
        "publisher": "Test",
        "url": "https://example.org",
        "attribution": "Thanks",
        "source_updated_at": None,
        "last_attempt_failed": False,
    }
    assert body["schedule"] == {"first_day": "2026-12-22", "last_day": str(last)}
    assert body["schedule_ended"] is False  # It ends today.
    assert body["typical_days"] == {
        "weekday": "2027-01-06",
        "saturday": "2027-01-09",
        "sunday": "2027-01-10",
    }


def test_says_when_the_schedule_has_ended(dataset):
    yesterday = datetime.now(PACIFIC).date() - timedelta(days=1)
    load(first=date(2026, 1, 1), last=yesterday)
    assert get().json()["schedule_ended"] is True


def test_failed_refresh_keeps_the_old_figures_and_says_so(dataset):
    load()
    before = get().json()
    with pytest.raises(ConnectionError), refresh("transit"):
        raise ConnectionError("source went away")
    after = get().json()
    assert after["source"].pop("last_attempt_failed") is True
    before["source"].pop("last_attempt_failed")
    assert after == before


def test_not_loaded_is_an_error_and_not_a_zero(dataset):
    response = get()
    assert response.status_code == 503
    assert response.json() == {"detail": "Transit schedules have not been loaded yet"}


def test_database_failure_is_a_503(empty_database_url, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", empty_database_url)
    assert get().status_code == 503


@pytest.mark.parametrize("params", [{"latitude": 91}, {"longitude": -181}])
def test_out_of_range_values_are_rejected(params):
    assert get(**params).status_code == 422


def test_lists_the_line_of_every_route(dataset):
    load()
    with psycopg.connect(os.environ["DATABASE_URL"]) as conn:
        for route_id, name, frequent in [("2", "40", True), ("1", "1 Line", False)]:
            conn.execute(
                "INSERT INTO transit_route VALUES ('feed', %s, %s, 'Agency', 'bus',"
                " %s, 'MULTILINESTRING((-122.33 47.6, -122.3300012 47.7))')",
                [route_id, name, frequent],
            )
    response = client.get("/v1/route-lines")
    assert "max-age" in response.headers["cache-control"]
    body = response.json()
    line = {
        "type": "MultiLineString",
        "coordinates": [[[-122.33, 47.6], [-122.33, 47.7]]],
    }
    common = {"agency": "Agency", "mode": "bus", "line": line}
    assert body["routes"] == [
        {"name": "1 Line", "frequent": False} | common,
        {"name": "40", "frequent": True} | common,
    ]
    assert body["source"]["attribution"] == "Thanks"
    assert body["schedule"]["first_day"] == "2026-12-22"


def test_lines_not_loaded_is_an_error(dataset):
    response = client.get("/v1/route-lines")
    assert response.status_code == 503
    assert response.json() == {"detail": "Transit schedules have not been loaded yet"}
