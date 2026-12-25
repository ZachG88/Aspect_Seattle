"""Made-up parks, each a square, around the point (47.60, -122.33).

0.001 degrees is about 111 m north and 75 m east, so a side of 0.001 makes 2.06
acres and a side of 0.0003 makes 0.19, which is under a quarter acre. Half a mile
is 804.7 m: 0.0070 degrees north is 778 m (inside) and 0.0075 is 834 m (outside).
"""

import re
from datetime import UTC, datetime
from urllib.parse import parse_qs, urlparse

import pytest
from fastapi.testclient import TestClient

from api.main import app
from ingest.neighborhoods import save_outlines
from ingest.parks import (
    FEATURES,
    FEATURES_URL,
    OTHERS_URL,
    OUTLINES_URL,
    PLAY_AREAS_URL,
    RESTROOMS_URL,
    display_name,
    run,
)
from ingest.refresh import Record, refresh
from tests.test_neighborhoods import area

client = TestClient(app)

UPDATED = 1798032856533  # 2026-12-23 13:34:16 UTC, in the source's milliseconds.
HERE = {"latitude": 47.60, "longitude": -122.33}


def park(name, south, west=-122.33, side=0.001, pma=1):
    north, east = south + side, west + side
    ring = [[west, south], [east, south], [east, north], [west, north], [west, south]]
    return {
        "properties": {"NAME": name, "PMA": pma},
        "geometry": {"type": "Polygon", "coordinates": [ring]},
    }


def listed(name, pma, *yes):
    """A row of the features list."""
    columns = {column: "Yes" if column in yes else "No" for column in FEATURES}
    return {
        "properties": {"NAME": name, "PMA": pma, "PMA_Name": name.title()} | columns
    }


def spot(name, pma, latitude, longitude=-122.33):
    """A play area or restroom."""
    return {
        "properties": {"PROPNAME": name, "PARK": name, "PMAID": str(pma)},
        "geometry": {"type": "Point", "coordinates": [longitude, latitude]},
    }


OURS = [
    park("NEAR PARK", 47.601, pma=1),
    park("EDGE PARK", 47.607, pma=2),
    park("FAR PARK", 47.6075, west=-122.32, pma=3),
    park("NE CORNER", 47.602, side=0.0003, pma=4),
    park("GREEN LAKE", 47.603, pma=5),  # Water, so left out.
]
OTHERS = [park("Harbor Park", 47.604)]
ROWS = [
    listed("NEAR PARK", 1, "Trails", "Views"),
    listed("EDGE PARK", 2),
    listed("FAR PARK", 3),
    listed("NE CORNER", 4),
]
PLAY_AREAS = [spot("Near Park", 1, 47.6015), spot("Ne Corner", 4, 47.602)]
RESTROOMS = [spot("Near Park", 1, 47.6011), spot("Near Park", 1, 47.6019)]


class Source:
    """Stands in for the city's service."""

    def __init__(
        self,
        ours=OURS,
        others=OTHERS,
        rows=ROWS,
        play_areas=PLAY_AREAS,
        restrooms=RESTROOMS,
        missing=0,
    ):
        self.missing = missing
        self.lists = {
            OUTLINES_URL: ours,
            OTHERS_URL: others,
            FEATURES_URL: rows,
            PLAY_AREAS_URL: play_areas,
            RESTROOMS_URL: restrooms,
        }

    def __call__(self, url):
        if url.endswith("?f=json"):
            # The features list is the oldest of the five.
            newer = 0 if url.startswith(FEATURES_URL) else 86_400_000
            return {"editingInfo": {"dataLastEditDate": UPDATED + newer}}
        address, query = url.split("/query?")
        query = {key: value[0] for key, value in parse_qs(query).items()}
        assert urlparse(url).scheme == "https"
        if address == RESTROOMS_URL:
            assert query["where"] == (
                "LIFECYCLESTATUSTXT = 'A' AND OPENTOPUBLIC = 'YES'"
            )
        if "returnCountOnly" in query:
            return {"count": len(self.lists[address]) + self.missing}
        assert query["outSR"] == "4326"
        return {"features": self.lists[address]}


def stored(conn):
    return dict(conn.execute("SELECT name, features FROM park").fetchall())


def last_run(conn):
    return conn.execute(
        "SELECT status, records_saved, source_updated_at, error"
        " FROM ingest_run WHERE dataset_key = 'parks' ORDER BY id DESC LIMIT 1"
    ).fetchone()


def near():
    response = client.get("/v1/parks", params=HERE)
    assert response.status_code == 200
    return response.json()


def test_stores_each_park_with_what_it_has(conn):
    assert run(Source()) == 5
    assert stored(conn) == {
        "Near Park": ["trails", "view", "play_area", "restrooms"],
        "Edge Park": [],
        "Far Park": [],
        "Ne Corner": ["play_area"],
        # The city's features list covers only its own parks.
        "Harbor Park": None,
    }
    updated = datetime(2026, 12, 23, 13, 34, 16, 533000, tzinfo=UTC)
    assert last_run(conn) == ("succeeded", 5, updated, None)


def test_repeated_refresh_has_no_duplicates_and_drops_withdrawn_parks(conn):
    run(Source())
    assert run(Source()) == 5
    run(Source(ours=OURS[:2]))
    assert set(stored(conn)) == {"Near Park", "Edge Park", "Harbor Park"}


def test_pieces_with_one_name_are_one_park(conn):
    pieces = [
        park("LONG TRAIL", 47.601),
        # Overlaps the first by half, so together they cover 1.5 squares.
        park("LONG TRAIL", 47.6015, pma=9),
    ]
    run(Source(ours=pieces, others=[park("Long  Trail", 47.61)], rows=ROWS[:1]))
    ((name, acres),) = conn.execute("SELECT name, acres FROM park").fetchall()
    assert name == "Long Trail"
    assert acres == pytest.approx(2.5 * 2.063, rel=0.005)


def test_a_shared_management_area_uses_the_row_with_the_parks_own_name(conn):
    ours = [
        park("FIRST", 47.601, pma=7),
        park("SECOND", 47.603, pma=7),
        park("THIRD, SPELLED DIFFERENTLY", 47.605, pma=8),
        park("NO AREA", 47.607, pma=0),
    ]
    rows = [
        listed("FIRST", 7, "Trails"),
        listed("SECOND", 7, "Views"),
        listed("THIRD", 8, "Gardens"),
        listed("SOMETHING ELSE", 0, "Grills"),
    ]
    # Nearer to the second of the two parks that share an area.
    play_areas = [spot("Second", 7, 47.6028)]
    restrooms = [spot("Third", 8, 47.6055)]
    run(Source(ours, OTHERS, rows, play_areas, restrooms))
    assert stored(conn) == {
        "First": ["trails"],
        "Second": ["view", "play_area"],
        "Third, Spelled Differently": ["garden", "restrooms"],
        "No Area": None,
        "Harbor Park": None,
    }


def test_a_play_area_of_a_park_left_out_goes_to_one_beside_it(conn, capsys):
    play_areas = [
        spot("Beside", 5, 47.6021),  # 11 m north of the corner of Near Park.
        spot("Alone", 5, 47.65),
    ]
    run(Source(play_areas=play_areas, restrooms=RESTROOMS[:1]))
    assert "play_area" in stored(conn)["Near Park"] + stored(conn)["Ne Corner"]
    printed = capsys.readouterr().out
    assert "play_area at Alone" in printed
    assert "Beside" not in printed


def test_management_area_0_means_none(conn):
    ours = [*OURS, park("NO AREA", 47.65, pma=0)]
    restrooms = [
        spot("Beside Near Park", 0, 47.6009),  # 11 m south of it.
        spot("Alone", 0, 47.62),
    ]
    run(Source(ours=ours, restrooms=restrooms))
    found = stored(conn)
    assert found["No Area"] is None
    assert "restrooms" in found["Near Park"]


def test_says_when_a_name_to_leave_out_is_gone(conn, capsys):
    run(Source())
    printed = capsys.readouterr().out
    assert "check for a new name: WOODLAND PARK ZOO" in printed
    assert "GREEN LAKE" not in printed


@pytest.mark.parametrize(
    ("source", "problem"),
    [
        (Source(missing=1), "expected 6 rows from .* but read 5"),
        (Source(restrooms=[]), "expected 0 rows from .* but read 0"),
        (Source(ours=OURS[:1]), "only 2 parks were read"),
    ],
)
def test_bad_source_changes_nothing(conn, source, problem):
    run(Source())
    before = stored(conn)
    with pytest.raises(ValueError, match=problem):
        run(source)
    assert stored(conn) == before
    status, *_, error = last_run(conn)
    assert status == "failed"
    assert re.search(problem, error)


@pytest.mark.parametrize(
    ("capitals", "written"),
    [
        ("JULIA LEE'S PARK", "Julia Lee's Park"),
        ("12TH AVE NE AND E PINE ST", "12th Ave NE and E Pine St"),
        ("MCGRAW SQUARE", "McGraw Square"),
        ("HILLMAN P-PATCH", "Hillman P-Patch"),
        ("THE PARK ON THE HILL", "The Park on the Hill"),
    ],
)
def test_writes_names_given_in_capitals(capitals, written):
    assert display_name(capitals) == written


def test_counts_parks_within_half_a_mile(conn):
    run(Source())
    body = near()
    # Near, Edge and Harbor. Far Park is outside, and the corner is small.
    assert body["nearby"] == {
        "parks": 3,
        "small_parks": 1,
        "play_areas": 2,
        "restrooms": 1,
        "nearest": "Near Park",
        "nearest_miles": 0.07,  # 111 m
    }
    assert [(p["name"], p["miles"], p["small"]) for p in body["parks"]] == [
        ("Near Park", 0.07, False),
        ("Ne Corner", 0.14, True),
        ("Harbor Park", 0.28, False),
        ("Edge Park", 0.48, False),
    ]
    assert body["parks"][2]["features"] is None
    assert body["radius_miles"] == 0.5
    assert body["source"]["source_updated_at"].startswith("2026-12-23T13:34:16")
    # No addresses are loaded, so there is nothing to compare with.
    assert body["citywide"] is None


def test_gives_an_outline_to_draw(conn):
    run(Source(ours=OURS[:1]))
    outline = near()["parks"][0]["outline"]
    assert outline["type"] == "MultiPolygon"
    assert {tuple(corner) for corner in outline["coordinates"][0][0]} == {
        (-122.33, 47.601),
        (-122.329, 47.601),
        (-122.329, 47.602),
        (-122.33, 47.602),
    }


def test_inside_a_park_is_no_distance_and_a_small_one_is_not_the_nearest(conn):
    run(
        Source(
            ours=[
                park("AROUND", 47.5995, west=-122.3305, side=0.0003),
                park("BIG", 47.5998, west=-122.3305),
            ]
        )
    )
    nearby = near()["nearby"]
    assert (nearby["nearest"], nearby["nearest_miles"]) == ("Big", 0)


def test_only_small_parks_leave_no_nearest(conn):
    run(Source(ours=[OURS[3]], others=[park("Tiny", 47.603, side=0.0003)]))
    nearby = near()["nearby"]
    assert (nearby["parks"], nearby["small_parks"]) == (0, 2)
    assert (nearby["nearest"], nearby["nearest_miles"]) == (None, None)


def load_addresses(*latitudes):
    with refresh("addresses") as r:
        r.covers_from = r.covers_to = datetime(2026, 12, 23, tzinfo=UTC)
        r.save(
            Record(str(n), longitude=-122.33, latitude=latitude)
            for n, latitude in enumerate(latitudes)
        )
        r.delete_unseen()


def test_compares_with_the_middle_address(conn):
    conn.execute(
        "INSERT INTO dataset (key, name, publisher, source_url) VALUES"
        " ('addresses', 'Addresses', 'Test', 'https://example.org')"
    )
    run(Source())
    # Three addresses: here (3 parks), 20 km away (none), and at 47.5941, where
    # only Near Park (767 m) is within half a mile.
    load_addresses(47.60, 47.40, 47.5941)
    assert near()["citywide"] == {
        "addresses": 3,
        "parks": 1,
        "small_parks": 0,
        "play_areas": 1,
        "restrooms": 1,
        "nearest_miles": 0.48,
    }
    # A new load is measured again, not answered from what was kept.
    load_addresses(47.60)
    assert near()["citywide"]["parks"] == 3


def test_the_citywide_nearest_park_is_not_a_small_one(conn):
    conn.execute(
        "INSERT INTO dataset (key, name, publisher, source_url) VALUES"
        " ('addresses', 'Addresses', 'Test', 'https://example.org')"
    )
    small = park("SMALL", 47.601, side=0.0003)
    run(Source(ours=[small, park("BIG", 47.604)], others=[park("Far", 47.7)]))
    load_addresses(47.60)
    citywide = near()["citywide"]
    assert citywide["small_parks"] == 1
    assert citywide["nearest_miles"] == 0.28  # 445 m to Big, not 111 m to Small.


def test_a_new_load_of_parks_is_measured_again(conn):
    save_outlines(conn, [area("West", -122.34), area("East", -122.33)])
    load_neighborhood_run(conn)
    run(Source())
    # Far Park only touches East's border, which is near enough.
    assert areas()["neighborhoods"]["East"]["parks"] == 4
    run(Source(ours=OURS[:3]))
    assert areas()["neighborhoods"]["East"]["small_parks"] == 0


def load_neighborhood_run(conn):
    conn.execute(
        "INSERT INTO dataset (key, name, publisher, source_url) VALUES"
        " ('neighborhoods', 'Outlines', 'Test', 'https://example.org')"
    )
    with refresh("neighborhoods") as r:
        r.covers_from = r.covers_to = datetime(2026, 12, 23, tzinfo=UTC)


def areas():
    response = client.get("/v1/neighborhoods/parks")
    assert response.status_code == 200
    return response.json()


def test_counts_parks_in_each_neighborhood(conn):
    """West, Middle and East each run 0.01 degrees, or 751 m, from west to east."""
    save_outlines(
        conn,
        [area("West", -122.34), area("Middle", -122.33), area("East", -122.32)],
    )
    load_neighborhood_run(conn)
    ours = [
        # Half in West and half in Middle: about an acre in each.
        park("SHARED", 47.601, west=-122.3305, pma=1),
        # A strip 0.0001 wide is in East: 0.21 acres, so only Middle counts it.
        park("MOSTLY MIDDLE", 47.603, west=-122.3209, pma=2),
        # Half its 0.19 acres in each, so the first name by alphabet counts it.
        park("SMALL", 47.605, west=-122.33015, side=0.0003, pma=4),
        # 11 m north of West: in no neighborhood, but close enough to count.
        park("SHORE", 47.6101, west=-122.335, pma=5),
        # 111 m north of West: too far.
        park("ISLAND", 47.611, west=-122.338, pma=6),
    ]
    rows = [listed("SHARED", 1, "Trails")]
    play_areas = [spot("Shared", 1, 47.6015)]
    run(Source(ours, [park("Elsewhere", 47.7)], rows, play_areas, play_areas))
    body = areas()
    found = body["neighborhoods"]
    # A neighborhood is 100 park squares.
    assert found["West"] == {
        "parks": 2,  # Shared and Shore
        "small_parks": 0,
        "play_areas": 1,
        "restrooms": 1,
        "share": pytest.approx(0.00545, abs=0.0001),  # 0.5 + 0.045 squares
    }
    assert found["Middle"] == {
        "parks": 2,  # Shared and Mostly Middle
        "small_parks": 1,
        "play_areas": 1,
        "restrooms": 1,
        "share": pytest.approx(0.01445, abs=0.0001),  # 0.5 + 0.9 + 0.045
    }
    assert found["East"] == {
        "parks": 0,
        "small_parks": 0,
        "play_areas": 0,
        "restrooms": 0,
        "share": pytest.approx(0.001, abs=0.0001),
    }
    # All the park squares, over 300.
    assert body["city_share"] == pytest.approx(2.09 / 300, abs=0.0001)
    assert body["middle"] == {
        "parks": 2,
        "small_parks": 0,
        "play_areas": 1,
        "restrooms": 1,
        "share": found["West"]["share"],
    }

    def drawn(name):
        response = client.get("/v1/neighborhoods/parks/outlines", params={"name": name})
        assert response.status_code == 200
        return response.json()["parks"]

    # The same parks as are counted, by name.
    assert [(p["name"], p["small"]) for p in drawn("West")] == [
        ("Shared", False),
        ("Shore", False),
    ]
    assert [(p["name"], p["small"]) for p in drawn("Middle")] == [
        ("Mostly Middle", False),
        ("Shared", False),
        ("Small", True),
    ]
    assert drawn("East") == []
    # All of it, not only the half in West.
    shared = drawn("West")[0]
    assert set(shared["features"]) == {"trails", "play_area", "restrooms"}
    assert {corner[0] for corner in shared["outline"]["coordinates"][0][0]} == {
        -122.3305,
        -122.3295,
    }


def test_refuses_to_draw_parks_it_cannot_place(conn):
    def ask():
        return client.get("/v1/neighborhoods/parks/outlines", params={"name": "West"})

    run(Source())
    assert ask().json()["detail"] == "Neighborhoods have not been loaded yet"
    save_outlines(conn, [area("East", -122.32)])
    load_neighborhood_run(conn)
    assert ask().status_code == 404


def test_unavailable_before_the_parks_load(conn):
    assert client.get("/v1/parks", params=HERE).status_code == 503
    assert client.get("/v1/neighborhoods/parks").status_code == 503
    save_outlines(conn, [area("West", -122.34)])
    load_neighborhood_run(conn)
    assert client.get("/v1/neighborhoods/parks").status_code == 503


@pytest.mark.parametrize("bad", [{"latitude": 91}, {"longitude": "x"}])
def test_refuses_a_bad_point(conn, bad):
    assert client.get("/v1/parks", params=HERE | bad).status_code == 422
