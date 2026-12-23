"""Two made-up neighborhoods side by side, each 0.01 degrees on a side.

West runs from -122.34 to -122.33 and East from there to -122.32. Both run from
47.60 to 47.61. Every expected count can be made by hand from CALLS.
"""

from datetime import UTC, datetime, timedelta

import pytest

from ingest import neighborhoods
from ingest.neighborhoods import (
    URL,
    run,
    save_counts,
    save_outlines,
    save_transit,
)
from ingest.refresh import Record, refresh
from tests.test_fire_calls_api import pacific

UPDATED = 1741115554866  # 2025-03-04, in the source's milliseconds.

IN_WEST, BORDER, IN_EAST, NOWHERE = -122.335, -122.33, -122.325, -122.315

# ID, time, longitude, group. The data covers calls through 21 December 2026, so
# the 30 days are 22 November to 21 December.
CALLS = [
    ("1", "2026-11-22T00:00", IN_WEST, "medical"),
    ("2", "2026-12-21T23:59", IN_WEST, "medical"),
    ("3", "2026-12-01T10:00", IN_WEST, "fire"),
    ("4", "2026-12-01T10:00", IN_EAST, "other"),
    # On the shared border, so only the first name by alphabet counts it.
    ("5", "2026-12-01T10:00", BORDER, "other"),
    # In no neighborhood, or without a location.
    ("6", "2026-12-01T10:00", NOWHERE, "medical"),
    ("7", "2026-12-01T10:00", None, "medical"),
    # A minute too early for the 30 days, but in the 60.
    ("8", "2026-11-21T23:59", IN_WEST, "medical"),
    # Not covered yet.
    ("9", "2026-12-22T00:00", IN_WEST, "medical"),
    # The same 30 days one and two years earlier.
    ("10", "2025-12-21T23:59", IN_WEST, "fire"),
    ("11", "2024-11-22T00:00", IN_EAST, "fire"),
]


def area(name, west, extra=(), district="Middle", others=None):
    """`extra` points sit on the eastern side, going north."""
    east = west + 0.01
    ring = [[west, 47.60], [east, 47.60], *extra, [east, 47.61], [west, 47.61]]
    return {
        "properties": {
            "S_HOOD": name,
            "L_HOOD": district,
            "S_HOOD_ALT_NAMES": others,
        },
        "geometry": {"type": "Polygon", "coordinates": [[*ring, ring[0]]]},
    }


WEST = area("West", -122.34, others="Old West, Far Side,")
EAST = area("East", -122.33, district="Edge")


def load_one_outline(conn):
    """One neighborhood around every point that the datasets' own tests use."""
    ring = [[-122.4, 47.5], [-122.3, 47.5], [-122.3, 47.7], [-122.4, 47.7]]
    around = area("Around", -122.4)
    around["geometry"]["coordinates"] = [[*ring, ring[0]]]
    save_outlines(conn, [around])


def stored_counts(conn, key, days):
    """This year's counts in every neighborhood, by kind."""
    return dict(
        conn.execute(
            "SELECT kind, records FROM neighborhood_count"
            " WHERE dataset_key = %s AND days = %s AND years_ago = 0",
            [key, days],
        ).fetchall()
    )


def source(*features):
    def fetch(url):
        if url == f"{URL}?f=json":
            return {"editingInfo": {"dataLastEditDate": UPDATED}}
        assert url.startswith(f"{URL}/query?") and "outSR=4326" in url
        return {"features": list(features)}

    return fetch


@pytest.fixture
def city(conn, monkeypatch):
    monkeypatch.setattr(neighborhoods, "NEIGHBORHOODS", 2)
    for key in ("fire_calls", "addresses", "transit"):
        conn.execute(
            "INSERT INTO dataset (key, name, publisher, source_url) VALUES"
            " (%s, %s, 'Test', 'https://example.org')",
            [key, key],
        )
    return conn


def load_calls(calls=CALLS):
    with refresh("fire_calls") as r:
        r.covers_from, r.covers_to = pacific("2024-01-01"), pacific("2026-12-22")
        r.save(
            Record(
                number,
                occurred_at=pacific(when),
                longitude=longitude,
                latitude=None if longitude is None else 47.605,
                attributes={"group": group},
            )
            for number, when, longitude, group in calls
        )
        r.delete_unseen()
        save_counts(r.conn, "fire_calls", r.covers_from, r.covers_to)


def counts(conn, days=30):
    return {
        (name, years_ago, kind): records
        for name, years_ago, kind, records in conn.execute(
            "SELECT neighborhood, years_ago, kind, records FROM neighborhood_count"
            " WHERE dataset_key = 'fire_calls' AND days = %s",
            [days],
        )
    }


EXPECTED = {
    ("West", 0, "medical"): 2,
    ("West", 0, "fire"): 1,
    ("East", 0, "other"): 2,
    ("West", 1, "fire"): 1,
    ("East", 2, "fire"): 1,
}


def test_stores_each_outline(city):
    assert run(source(WEST, EAST)) == 2
    rows = city.execute(
        "SELECT name, district, other_names, square_miles FROM neighborhood"
        " ORDER BY name"
    ).fetchall()
    assert [row[:3] for row in rows] == [
        ("East", "Edge", []),
        ("West", "Middle", ["Old West", "Far Side"]),
    ]
    # 0.01 degrees is 1,112 m north and 752 m east here: 0.836 square km.
    assert [row[3] for row in rows] == pytest.approx([0.323, 0.323], abs=0.001)
    updated, covers_to = city.execute(
        "SELECT source_updated_at, covers_to FROM dataset_status"
        " WHERE key = 'neighborhoods'"
    ).fetchone()
    assert updated == covers_to == datetime.fromtimestamp(UPDATED / 1000, UTC)


def test_map_outlines_have_fewer_points_and_no_gaps(city):
    # The border strays by under a meter, and only West's side has those points.
    wobbly = [[-122.330001, 47.602], [-122.33, 47.604], [-122.330001, 47.607]]
    run(source(area("West", -122.34, extra=wobbly), EAST))
    points, gaps, pieces = city.execute(
        """
        SELECT
            sum(ST_NPoints(area)),
            count(gap),
            ST_NumGeometries(ST_Multi(ST_Union(area)))
        FROM (
            SELECT map_outline::geometry AS area,
                   ST_CoverageInvalidEdges(map_outline::geometry) OVER () AS gap
            FROM neighborhood
        ) AS outline
        """
    ).fetchone()
    # Four corners each, with the first repeated to close the ring.
    assert (points, gaps, pieces) == (10, 0, 1)


def test_counts_by_kind_period_and_past_year(city):
    run(source(WEST, EAST))
    load_calls()
    assert counts(city) == EXPECTED
    assert counts(city, days=60) == EXPECTED | {("West", 0, "medical"): 3}


def test_counts_records_just_outside_in_the_nearest_neighborhood(city):
    """At this latitude 0.0001 degrees of longitude is 7.5 m."""
    # A gap 0.0005 degrees (38 m) wide, from -122.33 to -122.3295.
    run(source(WEST, area("East", -122.3295)))
    load_calls(
        [
            # 15 m from West and 22.6 m from East, so in reach of both.
            ("1", "2026-12-01T10:00", -122.3298, "medical"),
            # The other way round.
            ("2", "2026-12-01T10:00", -122.3297, "fire"),
            # West of West, by 23 m and 27 m.
            ("3", "2026-12-01T10:00", -122.3403, "other"),
            ("4", "2026-12-01T10:00", -122.34036, "other"),
        ]
    )
    assert counts(city) == {
        ("West", 0, "medical"): 1,
        ("East", 0, "fire"): 1,
        ("West", 0, "other"): 1,
    }


def test_loading_the_outlines_counts_what_is_already_loaded(city, capsys):
    load_calls()
    assert counts(city) == {}
    assert "Load the neighborhoods" in capsys.readouterr().err
    run(source(WEST, EAST))
    assert counts(city) == EXPECTED
    assert "Skipped building_permits" in capsys.readouterr().err


def test_a_refresh_replaces_the_counts(city):
    run(source(WEST, EAST))
    load_calls()
    load_calls(CALLS[:1])
    assert counts(city) == {("West", 0, "medical"): 1}


def test_new_outlines_replace_the_old_ones(city):
    run(source(WEST, EAST))
    load_calls()
    # East is renamed, and West moves away from every call.
    run(source(area("West", -122.40), area("Orient", -122.33)))
    assert counts(city) == {("Orient", 0, "other"): 2, ("Orient", 2, "fire"): 1}


@pytest.mark.parametrize("features", [[WEST], [WEST, WEST], []])
def test_an_unexpected_list_keeps_the_old_outlines_and_counts(city, features):
    run(source(WEST, EAST))
    load_calls()
    with pytest.raises(ValueError, match="expected 2 neighborhoods"):
        run(source(*features))
    assert counts(city) == EXPECTED
    assert city.execute("SELECT count(*) FROM neighborhood").fetchone() == (2,)


def test_transit_is_the_middle_address(city, monkeypatch):
    """Five addresses in West, 0.002 degrees of latitude (222 m) apart.

    Each stop is 778 m (0.0070 degrees) south of one address, so half a mile
    (804.7 m) reaches it from there and from the addresses further south. Each
    stop has one weekday trip and one Saturday trip.
    """
    run(source(WEST, EAST))
    with refresh("addresses") as r:
        r.covers_from = r.covers_to = pacific("2026-12-22")
        r.save(
            Record(str(n), latitude=47.601 + n * 0.002, longitude=IN_WEST)
            for n in range(5)
        )
        r.save([Record("east", latitude=47.605, longitude=-122.3201)])
    with refresh("transit") as r:
        r.covers_from, r.covers_to = pacific("2026-12-22"), pacific("2027-01-22")
        for n in range(5):
            r.conn.execute(
                "INSERT INTO transit_stop VALUES (%s, 'feed', %s, 'Stop',"
                " ST_MakePoint(%s, %s))",
                [n, str(n), IN_WEST, 47.594 + n * 0.002],
            )
            for trip, day in ((n, "weekday"), (n + 5, "saturday")):
                r.conn.execute(
                    "INSERT INTO transit_trip VALUES (%s, 'feed', %s, %s,"
                    " '2027-01-04', %s, 'Agency', '10', '10', 'bus', '0')",
                    [trip, str(trip), day, str(trip)],
                )
                r.conn.execute(
                    "INSERT INTO transit_departure VALUES (%s, %s, 0, %s)",
                    [n, trip, 20 * 3600 if n < 2 else 8 * 3600],
                )
        save_transit(r.conn)
    found = {
        row[0]: row[1:]
        for row in city.execute("SELECT * FROM neighborhood_transit").fetchall()
    }
    # Address n reaches stops n to 4, so the trips are 5, 4, 3, 2, 1: middle 3.
    # Evening trips are 2, 1, 0, 0, 0: middle 0. A Saturday trip with no Sunday
    # one makes the weekend half of the weekday.
    assert found["West"] == (3, 0, 1.5, 0, 5)
    # 1.1 km east of every stop.
    assert found["East"] == (0, 0, 0, 0, 1)

    monkeypatch.setattr(neighborhoods, "TRANSIT_ADDRESSES", 1)
    run(source(WEST, EAST))
    addresses = city.execute("SELECT addresses FROM neighborhood_transit").fetchall()
    assert addresses == [(1,), (1,)]


def test_periods_match_the_days_the_dataset_covers(city):
    """Loading the outlines later must not move the periods to today."""
    load_calls()
    city.execute(
        "UPDATE ingest_run SET covers_to = covers_to - %s WHERE dataset_key = %s",
        [timedelta(days=1), "fire_calls"],
    )
    run(source(WEST, EAST))
    # The 30 days are now 21 November to 20 December: call 8 is in, 2 is out.
    assert counts(city)["West", 0, "medical"] == 2
    assert counts(city)["West", 0, "fire"] == 1
    assert ("West", 1, "fire") not in counts(city)
