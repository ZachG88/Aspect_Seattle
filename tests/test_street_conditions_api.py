"""Every expected number here can be counted by hand from REQUESTS.

The source covers up to 22 December 2026, so the 30 days are 22 November to
21 December. The search point is (47.6005, -122.3305) with a half-mile radius:
0.0070 degrees of latitude is 778 m (inside) and 0.0080 is 890 m (outside).
"""

from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient

from api.comparison import PACIFIC
from api.main import app
from api.street_conditions import TOPICS
from ingest.refresh import Record, refresh
from ingest.service_requests import CURRENT_TYPES, RETIRED_TYPES

client = TestClient(app)

HERE, INSIDE, OUTSIDE = 47.6005, 47.6075, 47.6085
VEHICLE = "Abandoned Vehicle/72hr Parking Ordinance"
OLD_SIGN = "Street Sign and Traffic Signal Maintenance"

# Number, time made, latitude, type.
REQUESTS = [
    # This year: 6 nearby, 8 citywide, 1 of them without a location.
    ("first-moment", "2026-11-22T00:00:00", HERE, "Graffiti"),
    ("same-square", "2026-12-01T09:00:00", HERE, "Graffiti"),
    ("vehicle", "2026-12-02T09:00:00", HERE, VEHICLE),
    ("sign", "2026-12-03T09:00:00", INSIDE, "Street Sign Maintenance"),
    ("signal", "2026-12-04T09:00:00", INSIDE, "Traffic Signal Maintenance"),
    ("last-moment", "2026-12-21T23:59:59", INSIDE, "Pothole"),
    ("far", "2026-12-05T09:00:00", OUTSIDE, "Pothole"),
    ("no-location", "2026-12-06T09:00:00", None, "Pothole"),
    # Never counted: a second too early and a second too late.
    ("too-early", "2026-11-21T23:59:59", HERE, "Graffiti"),
    ("too-late", "2026-12-22T00:00:00", HERE, "Graffiti"),
    # Same dates in 2025: 2 nearby, 3 citywide. In 2022: 1 and 1.
    ("2025-a", "2025-11-22T09:00:00", HERE, "Graffiti"),
    ("2025-b", "2025-12-21T09:00:00", INSIDE, "Pothole"),
    ("2025-far", "2025-12-01T09:00:00", OUTSIDE, "Graffiti"),
    ("2025-late", "2025-12-22T09:00:00", HERE, "Graffiti"),
    ("2022-sign", "2022-12-01T09:00:00", HERE, OLD_SIGN),
]


def pacific(text):
    return datetime.fromisoformat(text).replace(tzinfo=PACIFIC)


def record(number, made, latitude, kind):
    return Record(
        number,
        occurred_at=pacific(made),
        latitude=latitude,
        longitude=None if latitude is None else -122.3305,
        attributes={"type": kind},
    )


@pytest.fixture
def dataset(conn):
    conn.execute(
        "INSERT INTO dataset (key, name, publisher, source_url) VALUES"
        " ('service_requests', 'Requests', 'Test', 'https://example.org')"
    )


def load(covers_from="2021-11-01"):
    with refresh("service_requests") as r:
        r.covers_from, r.covers_to = pacific(covers_from), pacific("2026-12-22")
        r.source_updated_at = datetime(2026, 12, 22, 16, tzinfo=UTC)
        r.save(record(*request) for request in REQUESTS)


def get(**params):
    query = {"latitude": HERE, "longitude": -122.3305, "days": 30} | params
    return client.get("/v1/street-conditions", params=query)


def test_counts_nearby_citywide_and_past(dataset):
    load()
    body = get().json()

    assert body["period"] == {"first_day": "2026-11-22", "last_day": "2026-12-21"}
    assert body["nearby"]["requests"] == 6
    assert body["citywide"]["requests"] == 8
    assert body["citywide_without_location"] == 1

    # 2025, 2024, 2023, 2022 and 2021.
    assert [p["requests"] for p in body["nearby"]["past"]] == [2, 0, 0, 1, 0]
    assert [p["requests"] for p in body["citywide"]["past"]] == [3, 0, 0, 1, 0]
    assert body["nearby"]["past"][0] == {
        "first_day": "2025-11-22",
        "last_day": "2025-12-21",
        "requests": 2,
    }
    assert body["nearby"]["past_average"] == 0.6  # (2 + 1) / 5
    assert body["citywide"]["past_average"] == 0.8  # (3 + 1) / 5


def test_compares_each_topic_and_joins_split_types(dataset):
    load()
    none = {"requests": 0, "past_average": 0.0}
    assert get().json()["nearby"]["by_topic"] == {
        "dumping": none,
        "graffiti": {"requests": 2, "past_average": 0.2},  # 1 / 5
        "abandoned_vehicles": {"requests": 1, "past_average": 0.0},
        "potholes": {"requests": 1, "past_average": 0.2},
        "sidewalks": none,
        "storm_drains": none,
        # One sign and one signal now; the combined type in 2022.
        "signs_and_signals": {"requests": 2, "past_average": 0.2},
        "streetlights": none,
        "overgrown_plants": none,
    }


def test_gives_places_only_as_totals_per_square(dataset):
    load()
    body = get().json()
    west, east = -82574 / 675, -82573 / 675  # -122.3319 and -122.3304
    assert body["squares"] == [
        {
            "south": 47.6,
            "west": west,
            "north": 47.601,
            "east": east,
            "requests": 3,
            "by_topic": {"abandoned_vehicles": 1, "graffiti": 2},
        },
        {
            "south": 47.607,
            "west": west,
            "north": 47.608,
            "east": east,
            "requests": 3,
            "by_topic": {"potholes": 1, "signs_and_signals": 2},
        },
    ]
    for number, *_ in REQUESTS:
        assert f'"{number}"' not in get().text


def test_counts_every_full_month_the_source_covers(dataset):
    load()
    months = get().json()["months"]
    # November 2021 is before the last 60 months, and December 2026 is unfinished.
    assert len(months) == 60
    assert (months[0]["first_day"], months[-1]["first_day"]) == (
        "2021-12-01",
        "2026-11-01",
    )
    assert {
        m["first_day"]: (m["nearby"], m["citywide"]) for m in months if m["citywide"]
    } == {
        "2022-12-01": (1, 1),
        "2025-11-01": (1, 1),
        "2025-12-01": (2, 3),
        "2026-11-01": (2, 2),  # "first-moment" and "too-early"
    }


def test_every_stored_type_has_a_topic():
    assert set(TOPICS) == {*CURRENT_TYPES, *RETIRED_TYPES}


def test_default_is_90_days_and_half_a_mile(dataset):
    load()
    query = {"latitude": HERE, "longitude": -122.3305}
    body = client.get("/v1/street-conditions", params=query).json()
    # 90 days ending 21 December: 21 + 30 + 31 days back to 1 October, then 8 more.
    assert body["period"] == {"first_day": "2026-09-23", "last_day": "2026-12-21"}
    assert body["radius_miles"] == 0.5
    assert body["nearby"]["requests"] == 7  # the six above and "too-early"
    # The same dates in 2021 start before the data is comparable.
    assert len(body["nearby"]["past"]) == 4


def test_no_comparable_past_is_not_a_zero(dataset):
    load(covers_from="2026-01-01")
    nearby = get().json()["nearby"]
    assert nearby["past"] == []
    assert nearby["past_average"] is None
    assert nearby["by_topic"]["graffiti"] == {"requests": 2, "past_average": None}


def test_other_datasets_are_not_counted(dataset):
    load()
    before = get().json()
    with refresh("example") as r:
        r.covers_from, r.covers_to = pacific("2021-11-01"), pacific("2026-12-22")
        r.save(
            [
                record("other-now", "2026-12-10", HERE, "Graffiti"),
                record("other-past", "2025-12-10", HERE, "Graffiti"),
                record("other-no-location", "2026-12-10", None, "Graffiti"),
            ]
        )
    assert get().json() == before


def test_reports_the_source_and_when_it_was_updated(dataset):
    load()
    source = get().json()["source"]
    assert source.pop("last_updated")
    assert source == {
        "name": "Requests",
        "publisher": "Test",
        "url": "https://example.org",
        "source_updated_at": "2026-12-22T16:00:00Z",
        "last_attempt_failed": False,
    }


def test_not_loaded_is_an_error_and_not_a_zero(dataset):
    response = get()
    assert response.status_code == 503
    assert response.json() == {"detail": "Street requests have not been loaded yet"}


@pytest.mark.parametrize("params", [{"latitude": 91}, {"radius_miles": 3}, {"days": 0}])
def test_out_of_range_values_are_rejected(params):
    assert get(**params).status_code == 422
