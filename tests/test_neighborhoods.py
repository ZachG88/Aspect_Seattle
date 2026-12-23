from datetime import UTC, datetime

import pytest

from ingest import neighborhoods
from ingest.neighborhoods import LAYER_URL, run

# 2023-09-18 20:46:56 UTC, in the source's milliseconds.
UPDATED = 1695070016000


def shape(name, west):
    """A made-up piece of a neighborhood: a square one degree wide."""
    ring = [[west, 0], [west + 1, 0], [west + 1, 1], [west, 1], [west, 0]]
    return {
        "properties": {"GEN_ALIAS": name},
        "geometry": {"type": "Polygon", "coordinates": [ring]},
    }


def source(*shapes):
    def fetch(url):
        if url == f"{LAYER_URL}?f=json":
            return {"editingInfo": {"dataLastEditDate": UPDATED}}
        assert "outSR=4326" in url
        return {"features": shapes}

    return fetch


@pytest.fixture(autouse=True)
def two_neighborhoods(monkeypatch):
    monkeypatch.setattr(neighborhoods, "NEIGHBORHOODS", 2)


def stored(conn):
    return conn.execute(
        "SELECT source_id, ST_Area(ST_GeomFromGeoJSON(attributes -> 'boundary'))"
        " FROM source_record ORDER BY source_id"
    ).fetchall()


def test_joins_the_land_and_water_of_each_neighborhood(conn):
    assert run(source(shape("East", 5), shape("West", 0), shape("West", 1))) == 2
    assert stored(conn) == [("East", 1.0), ("West", 2.0)]


def test_reports_when_the_city_last_changed_the_boundaries(conn):
    run(source(shape("East", 5), shape("West", 0)))
    updated, covers_to = conn.execute(
        "SELECT source_updated_at, covers_to FROM dataset_status"
        " WHERE key = 'neighborhoods'"
    ).fetchone()
    assert updated == covers_to == datetime(2023, 9, 18, 20, 46, 56, tzinfo=UTC)


def test_repeated_refresh_replaces_renamed_neighborhoods(conn):
    run(source(shape("East", 5), shape("West", 0)))
    run(source(shape("East", 5), shape("New West", 0)))
    assert stored(conn) == [("East", 1.0), ("New West", 1.0)]


def test_missing_neighborhood_changes_nothing(conn):
    run(source(shape("East", 5), shape("West", 0)))
    with pytest.raises(ValueError, match="expected 2 neighborhoods but read 1"):
        run(source(shape("East", 5)))
    assert len(stored(conn)) == 2
