"""Every expected number here can be counted by hand from PERMITS.

The source was updated on 21 December 2026, so the 30 days are 21 November to
20 December. The search point is (47.60, -122.33) with a half-mile radius:
0.0070 degrees of latitude is 778 m (inside) and 0.0075 is 834 m (outside).
"""

from datetime import UTC, date, datetime

import pytest
from fastapi.testclient import TestClient

from api.comparison import PACIFIC, period_before
from api.main import app
from ingest.refresh import Record, refresh

client = TestClient(app)

INSIDE, OUTSIDE = 47.6070, 47.6075
NEW = ("Building", "New")
ALTERATION = ("Building", "Addition/Alteration")
TENANT = ("Building", "Tenant Improvment")
DEMOLITION = ("Demolition", None)
ROOF = ("Roof", None)

# Number, issue date, latitude, type.
PERMITS = [
    # This year: 5 nearby, 8 citywide, 1 of them without a location.
    ("first-day", "2026-11-21", INSIDE, NEW),
    ("alteration", "2026-12-01", INSIDE, ALTERATION),
    ("tenant", "2026-12-02", INSIDE, TENANT),
    ("demolition", "2026-12-03", INSIDE, DEMOLITION),
    ("last-day", "2026-12-20", INSIDE, ROOF),
    ("far-1", "2026-12-04", OUTSIDE, NEW),
    ("far-2", "2026-12-05", OUTSIDE, NEW),
    ("no-location", "2026-12-06", None, NEW),
    # Never counted: a day too early, a day too late, and not issued.
    ("too-early", "2026-11-20", INSIDE, NEW),
    ("too-late", "2026-12-21", INSIDE, NEW),
    ("not-issued", None, INSIDE, NEW),
    # Same dates in 2025: 2 nearby, 3 citywide. In 2024: 1 and 1.
    ("2025-a", "2025-11-21", INSIDE, NEW),
    ("2025-b", "2025-12-20", INSIDE, NEW),
    ("2025-far", "2025-12-01", OUTSIDE, NEW),
    ("2025-late", "2025-12-21", INSIDE, NEW),
    ("2024-a", "2024-12-01", INSIDE, NEW),
]


def pacific(text):
    return datetime.fromisoformat(text).replace(tzinfo=PACIFIC)


def record(number, issued, latitude, kind):
    mapped, desc = kind
    attributes = {"permittypemapped": mapped, "originaladdress1": "1 TEST ST"}
    if desc:
        attributes["permittypedesc"] = desc
    return Record(
        number,
        occurred_at=pacific(issued) if issued else None,
        latitude=latitude,
        longitude=None if latitude is None else -122.33,
        attributes=attributes,
    )


@pytest.fixture
def dataset(conn):
    conn.execute(
        "INSERT INTO dataset (key, name, publisher, source_url) VALUES"
        " ('building_permits', 'Building Permits', 'Test', 'https://example.org')"
    )


def load(*extra, covers_from="2006-01-01"):
    with refresh("building_permits") as r:
        r.covers_from, r.covers_to = pacific(covers_from), pacific("2026-12-21")
        r.source_updated_at = datetime(2026, 12, 22, 2, tzinfo=UTC)
        r.save([*(record(*permit) for permit in PERMITS), *extra])


def get(**params):
    query = {"latitude": 47.60, "longitude": -122.33, "days": 30} | params
    return client.get("/v1/building-permits", params=query)


def test_counts_nearby_citywide_and_past(dataset):
    load()
    body = get().json()

    assert body["period"] == {"first_day": "2026-11-21", "last_day": "2026-12-20"}
    assert body["nearby"]["issued"] == 5
    assert body["nearby"]["by_kind"] == {
        "new_building": 1,
        "alteration": 2,
        "demolition": 1,
        "other": 1,
    }
    assert body["citywide"]["issued"] == 8
    assert body["citywide_without_location"] == 1

    assert [p["issued"] for p in body["nearby"]["past"]] == [2, 1, 0, 0, 0]
    assert [p["issued"] for p in body["citywide"]["past"]] == [3, 1, 0, 0, 0]
    assert body["nearby"]["past"][0] == {
        "first_day": "2025-11-21",
        "last_day": "2025-12-20",
        "issued": 2,
    }
    assert body["nearby"]["past_average"] == 0.6  # (2 + 1) / 5
    assert body["citywide"]["past_average"] == 0.8  # (3 + 1) / 5


def test_lists_the_nearby_permits_newest_first(dataset):
    load()
    permits = get().json()["permits"]
    assert [p["number"] for p in permits] == [
        "last-day",
        "demolition",
        "tenant",
        "alteration",
        "first-day",
    ]
    # The detailed type is preferred to the broad one, "Building".
    assert permits[-1]["type"] == "New"
    assert permits[0] == {
        "number": "last-day",
        "issued_on": "2026-12-20",
        "kind": "other",
        "type": "Roof",
        "status": None,
        "address": "1 TEST ST",
        "url": None,
        "latitude": INSIDE,
        "longitude": -122.33,
    }


def test_returns_the_status_and_link_the_city_gives(dataset):
    load(
        Record(
            "linked",
            occurred_at=pacific("2026-12-10"),
            latitude=INSIDE,
            longitude=-122.33,
            attributes={
                "statuscurrent": "Completed",
                "link": "https://example.org/linked",
            },
        )
    )
    (permit,) = [p for p in get().json()["permits"] if p["number"] == "linked"]
    assert permit["status"] == "Completed"
    assert permit["url"] == "https://example.org/linked"


@pytest.mark.parametrize("subtype", ["Demolition", "Deconstruction", None])
def test_every_demolition_subtype_counts_as_a_demolition(dataset, subtype):
    kind = ("Demolition", subtype)
    load(record("another", "2026-12-10", INSIDE, kind))
    assert get().json()["nearby"]["by_kind"]["demolition"] == 2


def test_other_datasets_are_not_counted(dataset):
    load()
    before = get().json()
    with refresh("example") as r:
        r.covers_from, r.covers_to = pacific("2006-01-01"), pacific("2026-12-21")
        r.save(
            [
                record("other-now", "2026-12-10", INSIDE, NEW),
                record("other-past", "2025-12-10", INSIDE, NEW),
                record("other-no-location", "2026-12-10", None, NEW),
            ]
        )
    assert get().json() == before


def test_default_is_90_days_and_half_a_mile(dataset):
    load()
    query = {"latitude": 47.60, "longitude": -122.33}
    body = client.get("/v1/building-permits", params=query).json()
    # 90 days ending 20 December: 20 + 30 + 31 days back to 1 October, then 9 more.
    assert body["period"] == {"first_day": "2026-09-22", "last_day": "2026-12-20"}
    assert body["radius_miles"] == 0.5
    assert body["nearby"]["issued"] == 6  # the five above and "too-early"


def test_reports_the_source_and_when_it_was_updated(dataset):
    load()
    source = get().json()["source"]
    assert source.pop("last_updated")
    assert source == {
        "name": "Building Permits",
        "publisher": "Test",
        "url": "https://example.org",
        "source_updated_at": "2026-12-22T02:00:00Z",
        "last_attempt_failed": False,
    }


def test_database_failure_is_a_503(empty_database_url, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", empty_database_url)
    response = get()
    assert response.status_code == 503
    assert response.json() == {"detail": "Database unavailable"}


def test_wider_radius_finds_more(dataset):
    load()
    assert get(radius_miles=1).json()["nearby"]["issued"] == 7


def test_years_before_the_data_is_complete_are_left_out(dataset):
    load(covers_from="2025-01-01")
    nearby = get().json()["nearby"]
    assert [p["issued"] for p in nearby["past"]] == [2]
    assert nearby["past_average"] == 2.0


def test_failed_refresh_is_reported_with_the_age_of_the_old_data(dataset):
    load()
    before = get().json()
    assert before["source"]["last_attempt_failed"] is False
    with pytest.raises(ConnectionError), refresh("building_permits"):
        raise ConnectionError("source went away")
    after = get().json()
    assert after["source"].pop("last_attempt_failed") is True
    before["source"].pop("last_attempt_failed")
    assert after == before


def test_not_loaded_is_an_error_and_not_a_zero(dataset):
    response = get()
    assert response.status_code == 503
    assert response.json() == {"detail": "Building permits have not been loaded yet"}


@pytest.mark.parametrize("params", [{"latitude": 91}, {"radius_miles": 3}, {"days": 0}])
def test_out_of_range_values_are_rejected(params):
    assert get(**params).status_code == 422


def test_leap_day_moves_to_28_february():
    period = period_before(date(2028, 2, 29), days=1, years_ago=1)
    assert (period.first_day, period.last_day) == (date(2027, 2, 27),) * 2
