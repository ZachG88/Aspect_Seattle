"""Made-up rents in five square census tracts, side by side along 47.60.

Tract 1 runs from -122.35 to -122.34, tract 2 from there to -122.33, and so on.
"""

from datetime import UTC, datetime
from urllib.parse import parse_qs

import pytest
from fastapi.testclient import TestClient

from api.main import app
from ingest.rents import PAGE_SIZE, RENTS_URL, VACANCY_URL, run

client = TestClient(app)

UPDATED = 1770237834696  # 2026-02-04 20:43:54 UTC, in the source's milliseconds.

NONE = (0, 0, 0, 0, 0)
# Rent, rent per square foot, vacancy, apartments and buildings, by tract.
LATEST = {
    1: (1000, 3.0, 0.10, 100, 4),
    2: (2500, 2.0, 0.00, 900, 9),
    3: (1500, 2.5, 0.05, 200, 5),
    4: NONE,
    5: (1200, 4.0, 0.20, 300, 6),
}


def years(first=2025, last=2025, **changes):
    """The same figures every year, except where `changes` names a tract's year."""
    return {
        (tract, year): changes.get(f"t{tract}_{year}", values)
        for year in range(first, last + 1)
        for tract, values in LATEST.items()
    }


class City:
    """Stands in for the city's service."""

    def __init__(self, figures=None, missing=0, outlines=LATEST):
        self.figures = figures or years()
        self.missing = missing
        self.outlines = outlines
        self.vacancy_apartments = {}

    def rows(self, url):
        for (tract, year), values in self.figures.items():
            rent, per_foot, vacancy, apartments, buildings = values
            row = {"GEOID": f"tract-{tract}", "YEAR": year, "UNIT_COUNT": apartments}
            if url == RENTS_URL:
                yield row | {
                    "PRICE_NOM": rent,
                    "PRICE_SQFT": per_foot,
                    "PROPERTIES": buildings,
                }
            else:
                yield row | {"VACANCY_RATE": vacancy} | self.vacancy_apartments

    def __call__(self, url):
        if url.endswith("?f=json"):
            # The rent list is the older of the two.
            newer = 0 if url.startswith(RENTS_URL) else 86_400_000
            return {"editingInfo": {"dataLastEditDate": UPDATED + newer}}
        address, query = url.split("/query?")
        assert address in (RENTS_URL, VACANCY_URL)
        query = {key: value[0] for key, value in parse_qs(query).items()}
        if query["f"] == "geojson":
            assert query["where"] == f"YEAR={max(year for _, year in self.figures)}"
            assert query["outSR"] == "4326"
            return {"features": [self.outline(tract) for tract in self.outlines]}
        rows = list(self.rows(address))
        if "returnCountOnly" in query:
            return {"count": len(rows) + self.missing}
        start = int(query["resultOffset"])
        page = rows[start : start + int(query["resultRecordCount"])]
        return {"features": [{"attributes": row} for row in page]}

    def outline(self, tract):
        west, east = -122.36 + 0.01 * tract, -122.35 + 0.01 * tract
        ring = [
            [west, 47.60],
            [east, 47.60],
            [east, 47.61],
            [west, 47.61],
            [west, 47.60],
        ]
        return {
            "properties": {
                "GEOID": f"tract-{tract}",
                "TRACT_NAME": f"Census Tract {tract}",
            },
            "geometry": {"type": "Polygon", "coordinates": [ring]},
        }


def last_run(conn):
    return conn.execute(
        "SELECT status, records_saved, source_updated_at, error"
        " FROM ingest_run WHERE dataset_key = 'rents' ORDER BY id DESC LIMIT 1"
    ).fetchone()


def get(longitude, latitude=47.605):
    response = client.get(
        "/v1/rents", params={"latitude": latitude, "longitude": longitude}
    )
    assert response.status_code == 200
    return response.json()


def test_stores_each_tracts_figures_and_none_for_zeros(conn):
    assert run(City()) == 4
    rows = conn.execute(
        "SELECT geoid, year, rent, rent_per_square_foot, vacancy, apartments,"
        " buildings FROM apartment_rent ORDER BY geoid"
    ).fetchall()
    assert rows == [
        ("tract-1", 2025, 1000, 3.0, 0.10, 100, 4),
        # No empty apartments is a figure, unlike a rent of zero.
        ("tract-2", 2025, 2500, 2.0, 0.00, 900, 9),
        ("tract-3", 2025, 1500, 2.5, 0.05, 200, 5),
        ("tract-5", 2025, 1200, 4.0, 0.20, 300, 6),
    ]
    assert conn.execute("SELECT count(*) FROM census_tract").fetchone() == (5,)
    updated = datetime(2026, 2, 4, 20, 43, 54, 696000, tzinfo=UTC)
    assert last_run(conn) == ("succeeded", 4, updated, None)


def test_a_refresh_replaces_everything(conn):
    run(City(years(2024, 2025)))
    assert run(City(years(2025, 2025, t1_2025=NONE))) == 3
    assert conn.execute("SELECT DISTINCT year FROM apartment_rent").fetchall() == [
        (2025,)
    ]


def test_reads_every_page(conn):
    # Five tracts a year, so this is one year more than two pages hold.
    first = 2025 - 2 * PAGE_SIZE // 5
    assert run(City(years(first, 2025))) == 4 * (2025 - first + 1)


@pytest.mark.parametrize(
    ("city", "error"),
    [
        (City(missing=1), "expected 6 rows"),
        (City(years(t1_2025=(1000, 3.0, 0.1, 0, 4))), "only some figures"),
        (City(outlines=[1, 2, 3, 4]), "no outline"),
    ],
)
def test_a_doubtful_list_changes_nothing(conn, city, error):
    run(City())
    with pytest.raises(ValueError, match=error):
        run(city)
    assert conn.execute("SELECT count(*) FROM apartment_rent").fetchone() == (4,)
    assert last_run(conn)[0] == "failed"


def test_the_two_lists_must_agree_on_apartments(conn):
    city = City()
    city.vacancy_apartments = {"UNIT_COUNT": 7}
    with pytest.raises(ValueError, match="disagree"):
        run(city)


def test_gives_the_points_own_tract_beside_the_middle_one(conn):
    run(City())
    data = get(-122.345)
    assert data["tract"] == {
        "name": "Census Tract 1",
        "years": [
            {
                "year": 2025,
                "figures": {
                    "rent": 1000,
                    "rent_per_square_foot": 3.0,
                    "vacancy": 0.10,
                    "apartments": 100,
                    "buildings": 4,
                },
            }
        ],
    }
    # Four tracts have figures, so the middle is the lower of the two in it. Each
    # measure has its own: rents 1000, 1200, 1500, 2500; per square foot 2, 2.5,
    # 3, 4; vacancy 0, 0.05, 0.10, 0.20.
    assert data["citywide"] == [
        {
            "year": 2025,
            "figures": {
                "rent": 1200,
                "rent_per_square_foot": 2.5,
                "vacancy": 0.05,
                "tracts": 4,
            },
        }
    ]
    assert data["source"]["source_updated_at"] == "2026-02-04T20:43:54.696000Z"
    assert "CoStar" in data["source"]["publisher"]


def test_a_tract_without_figures_is_null_and_not_zero(conn):
    run(City())
    assert get(-122.315)["tract"] == {
        "name": "Census Tract 4",
        "years": [{"year": 2025, "figures": None}],
    }


def test_outside_every_tract_there_is_only_the_city(conn):
    run(City())
    data = get(-122.20)
    assert data["tract"] is None
    assert data["citywide"][0]["figures"]["rent"] == 1200


def test_a_point_on_a_border_gets_one_tract(conn):
    run(City())
    assert get(-122.34)["tract"]["name"] == "Census Tract 1"


def test_gives_five_past_years_and_keeps_a_gap(conn):
    changes = {"t1_2025": (1100, 3.1, 0.12, 150, 5), "t1_2022": NONE}
    run(City(years(2018, 2025, **changes)))
    data = get(-122.345)
    assert [year["year"] for year in data["tract"]["years"]] == [
        2025, 2024, 2023, 2022, 2021, 2020,
    ]  # fmt: skip
    assert [
        year["figures"] and year["figures"]["rent"] for year in data["tract"]["years"]
    ] == [1100, 1000, 1000, None, 1000, 1000]
    # Without tract 1, the middle of 1200, 1500 and 2500.
    assert [
        (year["figures"]["rent"], year["figures"]["tracts"])
        for year in data["citywide"]
    ] == [(1200, 4), (1200, 4), (1200, 4), (1500, 3), (1200, 4), (1200, 4)]


def test_says_when_rents_are_not_loaded(conn):
    response = client.get("/v1/rents", params={"latitude": 47.6, "longitude": -122.3})
    assert response.status_code == 503
    assert response.json() == {"detail": "Apartment rents have not been loaded yet"}


@pytest.mark.parametrize("bad", [{"latitude": 91}, {"longitude": -181}, {}])
def test_rejects_a_bad_point(bad):
    point = {"latitude": 47.6, "longitude": -122.3} | bad if bad else {}
    assert client.get("/v1/rents", params=point).status_code == 422
