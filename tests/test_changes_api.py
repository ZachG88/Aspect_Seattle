"""Every expected number here can be worked out by hand from the lists below.

The data covers records through 21 December 2026, so the 30 days are 22 November
to 21 December. Each list gives the count in those 30 days, then on the same
dates in 2025, 2024 and so on.
"""

from datetime import timedelta

import pytest
from fastapi.testclient import TestClient

from api.changes import CitywideRange, judge
from api.main import app
from ingest.refresh import Record, refresh
from tests.test_fire_calls_api import INSIDE, OUTSIDE, pacific

client = TestClient(app)

USUAL_12 = [12, 12, 12, 12, 12]
HALF_TO_DOUBLE = CitywideRange(low=-0.5, middle=0, high=1, addresses=100)


def load(conn, counts, key="fire_calls", attributes=None, latitude=INSIDE):
    """Store counts[n] records on 1 December, n years before 2026."""
    conn.execute(
        "INSERT INTO dataset (key, name, publisher, source_url) VALUES"
        " (%s, %s, 'Test', 'https://example.org')",
        [key, f"Test {key}"],
    )
    with refresh(key) as r:
        r.covers_from, r.covers_to = pacific("2020-01-01"), pacific("2026-12-22")
        r.save(
            Record(
                f"{years}-{n}",
                occurred_at=pacific(f"{2026 - years}-12-01"),
                latitude=latitude,
                longitude=-122.33,
                attributes=attributes(years, n) if attributes else {"group": "fire"},
            )
            for years, count in enumerate(counts)
            for n in range(count)
        )


def set_range(conn, low, middle, high, days=30, key="fire_calls"):
    conn.execute(
        "INSERT INTO change_range VALUES (%s, %s, %s, %s, %s, 100)",
        [key, days, low, middle, high],
    )


def get():
    return client.get("/v1/changes", params={"latitude": 47.60, "longitude": -122.33})


def thirty_days():
    (layer,) = get().json()["layers"]
    assert [p["days"] for p in layer["periods"]] == [30, 60, 90, 365]
    return layer["periods"][0]


@pytest.mark.parametrize(
    ("count", "past", "expected"),
    [
        # The average is 12, so 24 is double and 6 is half. A tie counts.
        (24, USUAL_12, "unusual_rise"),
        (23, USUAL_12, "typical"),
        (6, USUAL_12, "unusual_drop"),
        (7, USUAL_12, "typical"),
        # Double the average of 12, but as high in one past year.
        (24, [24, 9, 9, 9, 9], "typical"),
        # Half the average of 12, but as low in one past year.
        (6, [6, 12, 14, 14, 14], "typical"),
        # The usual count must be at least 10.
        (20, [10, 10, 10, 10, 10], "unusual_rise"),
        (100, [10, 10, 10, 10, 9], "too_few"),
        (0, [0, 0, 0, 0, 0], "too_few"),
        (50, [], "too_few"),
    ],
)
def test_unusual_rule(count, past, expected):
    assert judge(count, past, HALF_TO_DOUBLE) == expected


def test_a_rise_smaller_than_the_rest_of_the_city_is_not_a_drop():
    """When every address rises, a smaller rise is still not a drop."""
    everywhere_up = CitywideRange(low=0.5, middle=1, high=2, addresses=100)
    # 13 is above every past year and up 8%, which is under the city's low end.
    assert judge(13, USUAL_12, everywhere_up) == "typical"
    everywhere_down = CitywideRange(low=-0.9, middle=-0.7, high=-0.5, addresses=100)
    assert judge(11, USUAL_12, everywhere_down) == "typical"


def test_no_verdict_without_a_citywide_range():
    assert judge(24, USUAL_12, None) is None


def test_reports_the_change_the_range_and_the_dates(conn):
    load(conn, [24, 12, 14, 10, 12, 12])
    set_range(conn, -0.5, 0.1, 0.9)
    assert thirty_days() == {
        "days": 30,
        "period": {"first_day": "2026-11-22", "last_day": "2026-12-21"},
        "count": 24,
        "past": [12, 14, 10, 12, 12],
        "past_average": 12.0,  # 60 / 5
        "change": 1.0,  # 24 is 100% more than 12
        "citywide": {"low": -0.5, "middle": 0.1, "high": 0.9, "addresses": 100},
        "verdict": "unusual_rise",
        "biggest_difference": {
            "name": "fire",
            "count": 24,
            "past_average": 12.0,
            "tied": False,
        },
    }
    body = get().json()
    assert body["radius_miles"] == 0.5
    assert body["layers"][0]["source"]["name"] == "Test fire_calls"
    assert body["not_loaded"] == ["service_requests", "building_permits"]


def test_counts_only_nearby_records(conn):
    load(conn, [24, 12], latitude=OUTSIDE)
    period = thirty_days()
    assert (period["count"], period["past"]) == (0, [0, 0, 0, 0, 0])
    assert period["biggest_difference"] is None


def test_each_period_uses_its_own_range(conn):
    load(conn, [24, *USUAL_12])
    set_range(conn, -0.5, 0, 0.9)
    set_range(conn, -0.5, 0, 1.1, days=90)
    verdicts = [p["verdict"] for p in get().json()["layers"][0]["periods"]]
    assert verdicts == ["unusual_rise", None, "typical", None]


def test_biggest_difference_adds_up_types_that_share_a_topic(conn):
    # Now: 6 graffiti and 8 signs or signals, under two names. Each past year:
    # 11 graffiti and 1 sign or signal. Differences: 5 fewer and 7 more.
    def attributes(years, n):
        if years == 0:
            kinds = ["Graffiti"] * 6 + ["Street Sign Maintenance"] * 4
            kinds += ["Traffic Signal Maintenance"] * 4
        else:
            kinds = ["Graffiti"] * 11 + ["Street Sign and Traffic Signal Maintenance"]
        return {"type": kinds[n]}

    load(conn, [14, *USUAL_12], key="service_requests", attributes=attributes)
    assert thirty_days()["biggest_difference"] == {
        "name": "signs_and_signals",
        "count": 8,
        "past_average": 1.0,
        "tied": False,
    }


def test_permit_kinds_match_the_permits_card(conn):
    def attributes(years, n):
        kind = "Demolition" if years == 0 else "Something else"
        return {"permittypemapped": kind}

    load(conn, [3, 1, 1, 1, 1, 1], key="building_permits", attributes=attributes)
    # 3 demolitions against none is a bigger difference than no "other" against 1.
    assert thirty_days()["biggest_difference"] == {
        "name": "demolition",
        "count": 3,
        "past_average": 0.0,
        "tied": False,
    }


@pytest.mark.parametrize(
    ("now", "tied"),
    [
        # Each past year has 5 medical and 5 fire calls, but one has 7 of each, so
        # both average 5.4. Both are now 5.6 above it, or 5.4 below it.
        ({"medical": 11, "fire": 11}, True),
        ({}, True),
        # 5.6 above against 4.6 above.
        ({"medical": 11, "fire": 10}, False),
        # 5.6 above against 5.4 below is not a tie.
        ({"medical": 11}, False),
    ],
)
def test_says_when_another_kind_moved_as_far_the_same_way(conn, now, tied):
    def attributes(years, n):
        if years:
            return {"group": ("medical", "fire")[n % 2]}
        return {"group": [kind for kind, count in now.items() for _ in range(count)][n]}

    load(conn, [sum(now.values()), 14, 10, 10, 10, 10], attributes=attributes)
    assert thirty_days()["biggest_difference"]["tied"] is tied


def test_leaves_out_years_the_source_does_not_cover(conn):
    load(conn, [])
    covered = pacific("2024-11-22")
    with refresh("fire_calls") as r:
        r.covers_from, r.covers_to = covered, pacific("2026-12-22")
    assert thirty_days()["past"] == [0, 0]
    with refresh("fire_calls") as r:
        r.covers_from = covered + timedelta(days=1)
        r.covers_to = pacific("2026-12-22")
    assert thirty_days()["past"] == [0]


def test_says_when_nothing_is_loaded(database_url):
    response = get()
    assert response.status_code == 503
    assert response.json() == {"detail": "No data has been loaded yet"}


def test_rejects_places_off_the_map(database_url):
    query = {"latitude": 91, "longitude": 0}
    assert client.get("/v1/changes", params=query).status_code == 422
