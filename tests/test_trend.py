"""Every expected number here can be counted by hand from the records.

Uses the permits fixture: the search point is (47.60, -122.33), and the source
is complete through 20 December 2026. December is unfinished, so the 60 full
months are December 2021 to November 2026.
"""

from datetime import date

import pytest

from api.comparison import area, snapshot
from api.trend import _months_before, monthly_counts
from ingest.refresh import Record, refresh
from tests.test_building_permits_api import (
    INSIDE,
    NEW,
    OUTSIDE,
    dataset,  # noqa: F401
    get,
    pacific,
    record,
)

pytestmark = pytest.mark.usefixtures("dataset")

RECORDS = [
    # Before the 60 months: one second too early.
    ("too-early", "2021-11-30T23:59:59", INSIDE, NEW),
    # December 2021: 1 nearby, 1 citywide.
    ("first", "2021-12-01T00:00:00", INSIDE, NEW),
    # March 2026: 2 nearby, 4 citywide, 1 of them without a location. The last
    # one is already April in UTC, but not in Seattle.
    ("march-1", "2026-03-01", INSIDE, NEW),
    ("march-far", "2026-03-15", OUTSIDE, NEW),
    ("march-nowhere", "2026-03-15", None, NEW),
    ("march-last", "2026-03-31T23:30:00", INSIDE, NEW),
    # November 2026: 0 nearby, 1 citywide.
    ("last", "2026-11-30T23:59:59", OUTSIDE, NEW),
    # December 2026 is not over, and the last one has no date.
    ("unfinished", "2026-12-01", INSIDE, NEW),
    ("not-issued", None, INSIDE, NEW),
]


def load(covers_from="2006-01-01", covers_to="2026-12-21"):
    with refresh("building_permits") as r:
        r.covers_from, r.covers_to = pacific(covers_from), pacific(covers_to)
        r.save(record(*row) for row in RECORDS)


def month(first_day, nearby, citywide):
    return {"first_day": first_day, "nearby": nearby, "citywide": citywide}


def test_counts_each_of_the_last_60_full_months():
    load()
    months = get().json()["months"]
    assert len(months) == 60
    assert months[0] == month("2021-12-01", 1, 1)
    assert months[51] == month("2026-03-01", 2, 4)
    assert months[59] == month("2026-11-01", 0, 1)
    # Every other month is a real zero.
    assert sum(m["nearby"] for m in months) == 3
    assert sum(m["citywide"] for m in months) == 6


def test_months_do_not_depend_on_the_period():
    load()
    assert get(days=60).json()["months"] == get(days=365).json()["months"]


def test_months_the_source_does_not_fully_cover_are_left_out():
    load(covers_from="2026-03-02")
    months = get().json()["months"]
    assert months[0] == month("2026-04-01", 0, 0)
    assert len(months) == 8


def test_a_month_covered_to_its_last_day_is_included():
    load(covers_to="2027-01-01")
    assert get().json()["months"][-1] == month("2026-12-01", 1, 1)


def test_no_full_month_gives_an_empty_list():
    load(covers_from="2026-11-02")
    assert get().json()["months"] == []


def test_other_datasets_are_not_counted_by_month():
    load()
    before = get().json()["months"]
    with refresh("example") as r:
        r.covers_from, r.covers_to = pacific("2006-01-01"), pacific("2026-12-21")
        r.save([Record("other", pacific("2026-03-05"), 47.6070, -122.33)])
    assert get().json()["months"] == before


def test_a_filter_limits_both_counts():
    load()
    with snapshot() as cur:
        here = area(47.60, -122.33, 0.5)
        only = "source_id = 'march-1' OR source_id = 'march-far'"
        months = monthly_counts(cur, "building_permits", here, only)
    assert months[51].model_dump(mode="json") == month("2026-03-01", 1, 2)
    assert sum(m.citywide for m in months) == 2


def test_60_days():
    load()
    body = get(days=60).json()
    # 20 days of December, 30 of November and the last 10 of October.
    assert body["period"] == {"first_day": "2026-10-22", "last_day": "2026-12-20"}
    assert body["nearby"]["issued"] == 1  # "unfinished"
    assert body["citywide"]["issued"] == 2  # and "last"


def test_months_before_crosses_years():
    assert _months_before(date(2026, 1, 1), 1) == date(2025, 12, 1)
    assert _months_before(date(2026, 12, 1), 60) == date(2021, 12, 1)
