"""Every expected number here can be counted by hand from CALLS.

The data covers calls through 21 December 2026, so the 30 days are 22 November to
21 December. The search point is (47.60, -122.33) with a half-mile radius:
0.0070 degrees of latitude is 778 m (inside) and 0.0075 is 834 m (outside).
"""

import json
from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient

from api.comparison import PACIFIC
from api.main import app
from ingest.refresh import Record, refresh

client = TestClient(app)

INSIDE, OUTSIDE = 47.6070, 47.6075

# Number, time, latitude, group.
CALLS = [
    # This year: 6 nearby, 8 citywide, 1 of them without a location.
    ("SECRET-1", "2026-11-22T00:00", INSIDE, "medical"),
    ("SECRET-2", "2026-12-01T10:00", INSIDE, "medical"),
    ("SECRET-3", "2026-12-01T10:00", INSIDE, "medical"),
    ("SECRET-4", "2026-12-02T10:00", INSIDE, "fire"),
    ("SECRET-5", "2026-12-03T10:00", INSIDE, "fire"),
    ("SECRET-6", "2026-12-21T23:59", INSIDE, "other"),
    ("far", "2026-12-04T10:00", OUTSIDE, "medical"),
    ("no-location", "2026-12-05T10:00", None, "medical"),
    # Never counted: a minute too early and a day too late.
    ("too-early", "2026-11-21T23:59", INSIDE, "medical"),
    ("too-late", "2026-12-22T00:00", INSIDE, "medical"),
    # Same dates in 2025: 2 nearby, 3 citywide. In 2024: 1 and 1.
    ("2025-a", "2025-11-22T00:00", INSIDE, "medical"),
    ("2025-b", "2025-12-21T23:59", INSIDE, "fire"),
    ("2025-far", "2025-12-01T10:00", OUTSIDE, "medical"),
    ("2025-late", "2025-12-22T00:00", INSIDE, "medical"),
    ("2024-a", "2024-12-01T10:00", INSIDE, "other"),
]


def pacific(text):
    return datetime.fromisoformat(text).replace(tzinfo=PACIFIC)


def record(number, when, latitude, group):
    return Record(
        number,
        occurred_at=pacific(when),
        latitude=latitude,
        longitude=None if latitude is None else -122.33,
        attributes={"group": group},
    )


@pytest.fixture
def dataset(conn):
    conn.execute(
        "INSERT INTO dataset (key, name, publisher, source_url) VALUES"
        " ('fire_calls', 'Fire Calls', 'Test', 'https://example.org')"
    )


def load(covers_from="2020-01-01", calls=CALLS):
    with refresh("fire_calls") as r:
        r.covers_from, r.covers_to = pacific(covers_from), pacific("2026-12-22")
        r.source_updated_at = datetime(2026, 12, 22, 20, tzinfo=UTC)
        r.save(record(*call) for call in calls)


def get(**params):
    query = {"latitude": 47.60, "longitude": -122.33, "days": 30} | params
    return client.get("/v1/fire-calls", params=query)


def test_counts_nearby_citywide_and_past(dataset):
    load()
    body = get().json()

    assert body["period"] == {"first_day": "2026-11-22", "last_day": "2026-12-21"}
    assert body["nearby"]["calls"] == 6
    # In 2025, 1 medical and 1 fire. In 2024, 1 other.
    assert body["nearby"]["by_group"] == {
        "medical": {"calls": 3, "past_average": 0.2},  # 1 / 5
        "fire": {"calls": 2, "past_average": 0.2},
        "other": {"calls": 1, "past_average": 0.2},
    }
    assert body["citywide"]["calls"] == 8
    assert body["citywide_without_location"] == 1

    assert [p["calls"] for p in body["nearby"]["past"]] == [2, 1, 0, 0, 0]
    assert [p["calls"] for p in body["citywide"]["past"]] == [3, 1, 0, 0, 0]
    assert body["nearby"]["past"][0] == {
        "first_day": "2025-11-22",
        "last_day": "2025-12-21",
        "calls": 2,
    }
    assert body["nearby"]["past_average"] == 0.6  # (2 + 1) / 5
    assert body["citywide"]["past_average"] == 0.8  # (3 + 1) / 5


def test_returns_totals_and_nothing_about_a_single_call(dataset):
    load()
    body = get().json()
    assert set(body) == {
        "source",
        "period",
        "radius_miles",
        "nearby",
        "citywide",
        "citywide_without_location",
        "months",
    }
    assert all(set(m) == {"first_day", "nearby", "citywide"} for m in body["months"])
    assert set(body["nearby"]) == {"calls", "past", "past_average", "by_group"}
    # Without the source, whose refresh time could match by chance.
    text = json.dumps(body | {"source": None})
    for detail in ["SECRET", "47.6", "122.33", "10:00"]:
        assert detail not in text


def test_groups_with_no_calls_are_zero(dataset):
    load(calls=[])
    nearby = get().json()["nearby"]
    assert nearby["calls"] == 0
    zero = {"calls": 0, "past_average": 0.0}
    assert nearby["by_group"] == {"medical": zero, "fire": zero, "other": zero}


def test_defaults_and_wider_radius(dataset):
    load()
    query = {"latitude": 47.60, "longitude": -122.33}
    body = client.get("/v1/fire-calls", params=query).json()
    # 90 days ending 21 December: 21 + 30 + 31 days back to 1 October, then 8 more.
    assert body["period"] == {"first_day": "2026-09-23", "last_day": "2026-12-21"}
    assert body["radius_miles"] == 0.5
    assert body["nearby"]["calls"] == 7  # the six above and "too-early"
    assert get(radius_miles=1).json()["nearby"]["calls"] == 7  # and "far"


def test_years_before_the_data_starts_are_left_out(dataset):
    load(covers_from="2026-01-01")
    nearby = get().json()["nearby"]
    assert nearby["past"] == []
    assert nearby["past_average"] is None
    assert nearby["by_group"]["medical"] == {"calls": 3, "past_average": None}


def test_six_years_of_calls_allow_a_year_and_five_before_it(dataset):
    load(covers_from="2020-01-01")
    assert len(get(days=365).json()["nearby"]["past"]) == 5


def test_counts_the_last_60_full_months(dataset):
    load()
    months = {m["first_day"]: m for m in get().json()["months"]}
    assert len(months) == 60
    # December 2026 is not over, so November is last: SECRET-1 and "too-early".
    assert max(months) == "2026-11-01"
    assert min(months) == "2021-12-01"
    assert (months["2026-11-01"]["nearby"], months["2026-11-01"]["citywide"]) == (2, 2)
    # In December 2025: 2025-b, 2025-late and 2025-far, which is not nearby.
    assert (months["2025-12-01"]["nearby"], months["2025-12-01"]["citywide"]) == (2, 3)
    assert (months["2025-06-01"]["nearby"], months["2025-06-01"]["citywide"]) == (0, 0)


def test_other_datasets_are_not_counted(dataset):
    load()
    before = get().json()
    with refresh("example") as r:
        r.covers_from, r.covers_to = pacific("2020-01-01"), pacific("2026-12-22")
        r.save([record("other", "2026-12-10T10:00", INSIDE, "fire")])
    assert get().json() == before


def test_reports_the_source_and_a_failed_refresh(dataset):
    load()
    source = get().json()["source"]
    assert source.pop("last_updated")
    assert source == {
        "name": "Fire Calls",
        "publisher": "Test",
        "url": "https://example.org",
        "source_updated_at": "2026-12-22T20:00:00Z",
        "last_attempt_failed": False,
    }
    with pytest.raises(ConnectionError), refresh("fire_calls"):
        raise ConnectionError("source went away")
    assert get().json()["source"]["last_attempt_failed"] is True
    assert get().json()["nearby"]["calls"] == 6


def test_not_loaded_is_an_error_and_not_a_zero(dataset):
    response = get()
    assert response.status_code == 503
    assert response.json() == {
        "detail": "Fire and medical calls have not been loaded yet"
    }


@pytest.mark.parametrize(
    "params",
    [
        {"latitude": 91},
        {"radius_miles": 3},
        {"radius_miles": 0.4},
        {"days": 29},
        {"days": 366},
    ],
)
def test_out_of_range_values_are_rejected(params):
    assert get(**params).status_code == 422
