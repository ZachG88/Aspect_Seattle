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
from db import connect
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
        "map",
    }
    assert all(set(m) == {"first_day", "nearby", "citywide"} for m in body["months"])
    assert set(body["nearby"]) == {"calls", "past", "past_average", "by_group"}
    # Every square is blank, because each has too few calls.
    assert all(square["calls"] is None for square in body["map"]["squares"])
    # Without the source, whose refresh time could match by chance, and the map,
    # whose squares have the same edges whatever the calls are.
    text = json.dumps(body | {"source": None, "map": None})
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


# The map. The search point is on the south edge of a fixed square: 47.60
# is 11,900 / 250, and -122.33 is inside square -20,644 (-122.3348 to -122.3289).
# Its square is 47.600 to 47.604, about 445 metres a side.


def spread(count, start=0, group="medical", when="2026-06-01T10:00"):
    """Calls at `count` places, 0.0009 degrees north (100 m) or 0.0008 east (60 m)
    apart, in the square whose south-west corner is near the search point."""
    return [
        (f"{group}-{i}-{when}", when, 47.6003 + 0.0009 * (i % 4), group, i // 4)
        for i in range(start, start + count)
    ]


def load_map(
    calls, addresses=50, covers_from="2020-01-01", address_at=(47.602, -122.332)
):
    """Replace everything with calls of (number, time, latitude, group, steps east)."""
    with connect() as conn:
        conn.execute("DELETE FROM source_record")
    with refresh("fire_calls") as r:
        r.covers_from, r.covers_to = pacific(covers_from), pacific("2026-12-22")
        r.save(
            Record(
                number,
                occurred_at=pacific(when),
                latitude=latitude,
                longitude=-122.3342 + 0.0008 * steps,
                attributes={"group": group},
            )
            for number, when, latitude, group, steps in calls
        )
    with refresh("addresses") as r:
        r.covers_from, r.covers_to = pacific("2020-01-01"), pacific("2026-12-22")
        r.save(
            Record(str(i), latitude=address_at[0], longitude=address_at[1])
            for i in range(addresses)
        )


@pytest.fixture
def map_datasets(dataset, conn):
    conn.execute(
        "INSERT INTO dataset (key, name, publisher, source_url) VALUES"
        " ('addresses', 'Addresses', 'Test', 'https://example.org')"
    )


def squares(**params):
    """The range in every square that is not blank, by its south edge."""
    found = get(**params).json()["map"]["squares"]
    return [(s["south"], s["calls"]) for s in found if s["calls"]]


def test_map_shows_a_range_for_a_busy_square(map_datasets):
    load_map(spread(20))
    body = get().json()["map"]
    assert body["period"] == {"first_day": "2025-12-01", "last_day": "2026-11-30"}
    assert squares() == [(47.6, {"at_least": 20, "at_most": 49})]
    # Squares without calls are there too, and look the same as hidden ones.
    assert len(body["squares"]) > 10
    [shown] = [s for s in body["squares"] if s["calls"]]
    assert set(shown) == {"south", "west", "north", "east", "calls"}
    assert shown["north"] == 47.604
    assert shown["west"] == pytest.approx(-20644 / 168.75)
    assert shown["east"] == pytest.approx(-20643 / 168.75)


@pytest.mark.parametrize(
    ("calls", "low", "high"),
    [(49, 20, 49), (50, 50, 99), (100, 100, 199), (200, 200, 499), (500, 500, None)],
)
def test_map_ranges(map_datasets, calls, low, high):
    load_map(
        [
            (f"{i}", "2026-06-01T10:00", *spot[2:])
            for i in range(calls)
            for spot in [spread(20)[i % 20]]
        ]
    )
    assert squares() == [(47.6, {"at_least": low, "at_most": high})]


def test_map_blanks_few_calls_or_addresses(map_datasets):
    load_map(spread(19))
    assert squares() == []
    load_map(spread(20), addresses=49)
    assert squares() == []


def test_map_blanks_calls_from_too_few_places(map_datasets):
    # 27 calls spread evenly over 9 places, then over 10.
    nine = [(f"{c[0]}-{n}", *c[1:]) for c in spread(9) for n in range(3)]
    load_map(nine)
    assert squares() == []
    load_map([*nine, *spread(1, start=9)])
    assert squares() == [(47.6, {"at_least": 20, "at_most": 49})]


def test_map_blanks_a_square_that_one_building_leads(map_datasets):
    """The building has two points 11 m apart, so neither alone is a third."""
    others = spread(20)
    building = [
        (f"home-{i}", "2026-06-01T10:00", 47.6003 + 0.0001 * (i % 2), "medical", 0)
        for i in range(10)
    ]
    # With the call already at that point, 10 of 29 is over a third, 9 of 28 is not.
    load_map([*others, *building[:9]])
    assert squares() == []
    load_map([*others, *building[:8]])
    assert squares() == [(47.6, {"at_least": 20, "at_most": 49})]


def test_map_blanks_a_square_whose_medical_calls_come_from_one_building(map_datasets):
    """4 of 24 calls is a small share, but it is 4 of the 8 medical ones."""
    fires = spread(16, start=4, group="fire")
    load_map([*fires, *spread(4), *[(f"m{i}", *spread(1)[0][1:]) for i in range(3)]])
    assert squares() == []
    load_map([*fires, *spread(8)])
    assert squares() == [(47.6, {"at_least": 20, "at_most": 49})]


def test_map_blanks_a_square_that_one_block_leads(map_datasets):
    """Three points 55 m apart are three places, but one 100 m block."""
    block = [
        (f"b{i}", "2026-06-01T10:00", 47.6003 + 0.0005 * (i % 3), "medical", 5)
        for i in range(18)
    ]
    load_map([*block, *spread(16)])
    assert squares() == []
    load_map([*block[:12], *spread(16)])
    assert squares() == [(47.6, {"at_least": 20, "at_most": 49})]


def test_map_is_the_same_for_every_period_and_nearby_search(map_datasets):
    load_map(spread(20))
    expected = squares()
    assert expected
    for days in (30, 60, 90, 365):
        assert squares(days=days) == expected
    # The square is only partly inside this search area, and counts in full.
    assert squares(latitude=47.594) == expected
    assert get(latitude=47.594).json()["nearby"]["calls"] == 0


def test_map_counts_a_whole_square_that_the_search_only_touches(map_datasets):
    """The square needs the calls and addresses in its north-east corner. The search
    is 565 m south and 565 m west of the opposite one: 799 m away, just inside half
    a mile (805 m), so that corner is 1,427 m from the search."""
    corner = ("corner", "2026-06-01T10:00", 47.6039, "medical", 6.6)
    load_map([*spread(19), corner], address_at=(47.6039, -122.3289))
    expected = [(47.6, {"at_least": 20, "at_most": 49})]
    assert squares(latitude=47.602, longitude=-122.332) == expected
    far = {"latitude": 47.6 - 0.00508, "longitude": -122.334815 - 0.00753}
    assert squares(**far) == expected


@pytest.mark.parametrize(
    ("each", "others", "degrees", "blank"),
    [
        # 12 of 32 calls is over a third, if both points are one place (40 m).
        (6, 20, 0.000342, True),  # 38 m
        (6, 20, 0.000378, False),  # 42 m
        # 20 of 36 calls is over half, if both points are in one block (100 m).
        (10, 16, 0.000881, True),  # 98 m
        (10, 16, 0.000917, False),  # 102 m
    ],
)
def test_map_measures_places_and_blocks(map_datasets, each, others, degrees, blank):
    pair = [
        (f"{north}-{i}", "2026-06-01T10:00", 47.6003 + north, "medical", 5.5)
        for north in (0, degrees)
        for i in range(each)
    ]
    load_map([*spread(others), *pair])
    assert squares() == ([] if blank else [(47.6, {"at_least": 20, "at_most": 49})])


def test_map_counts_only_the_last_12_full_months(map_datasets):
    early, late = "2025-11-30T23:59", "2026-12-01T00:00"
    load_map([*spread(19), *spread(5, when=early), *spread(5, when=late)])
    assert squares() == []
    first, last = "2025-12-01T00:00", "2026-11-30T23:59"
    load_map([*spread(18), *spread(1, when=first), *spread(1, when=last)])
    assert squares() == [(47.6, {"at_least": 20, "at_most": 49})]


def test_map_needs_12_full_months(map_datasets):
    load_map(spread(20), covers_from="2025-12-02")
    assert get().json()["map"] is None
    load_map(spread(20), covers_from="2025-12-01")
    assert squares()
