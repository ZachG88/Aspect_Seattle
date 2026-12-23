"""Loading the city's list of fire stations, and serving it."""

import pytest
from fastapi.testclient import TestClient

from api.main import app
from ingest.fire_stations import URL, run

client = TestClient(app)

UPDATED = 1701302449190  # November 30, 2023, at 00:00:49 UTC.


def station(name, longitude=-122.33, latitude=47.61, address="1 PINE ST"):
    return {
        "properties": {"STNID": name, "ADDRESS": address},
        "geometry": {"type": "Point", "coordinates": [longitude, latitude]},
    }


def source(*features):
    def fetch(url):
        if url == f"{URL}?f=json":
            return {"editingInfo": {"dataLastEditDate": UPDATED}}
        assert url.startswith(f"{URL}/query?") and "outSR=4326" in url
        return {"features": list(features)}

    return fetch


def numbers():
    body = client.get("/v1/fire-stations").json()
    return [station["number"] for station in body["stations"]]


def test_lists_the_stations_and_when_the_city_edited_them(conn):
    listed = source(
        station("SFD 10"),
        station("SFD 2", -122.34, 47.62, "2 OAK ST"),
        # Not stations: the headquarters and a hospital.
        station("SFD HQ"),
        station("HMC"),
    )
    assert run(listed) == 2
    response = client.get("/v1/fire-stations")
    assert "max-age" in response.headers["cache-control"]
    body = response.json()
    assert body["stations"] == [
        {
            "number": 2,
            "address": "2 OAK ST",
            "latitude": 47.62,
            "longitude": -122.34,
        },
        {
            "number": 10,
            "address": "1 PINE ST",
            "latitude": 47.61,
            "longitude": -122.33,
        },
    ]
    assert body["source"]["name"] == "Fire Stations"
    assert body["source"]["source_updated_at"].startswith("2023-11-30T00:00:49")


def test_a_refresh_replaces_the_list(conn):
    run(source(station("SFD 2"), station("SFD 10")))
    run(source(station("SFD 2"), station("SFD 31")))
    assert numbers() == [2, 31]


def test_names_an_entry_it_does_not_know(conn, capsys):
    assert run(source(station("SFD 2"), station("Training"))) == 1
    assert "Skipped Training" in capsys.readouterr().err


@pytest.mark.parametrize("features", [[], [station("SFD 2")], [station("SFD HQ")]])
def test_a_list_that_shrinks_keeps_the_old_one(conn, features):
    run(source(*(station(f"SFD {n}") for n in (2, 3, 5))))
    with pytest.raises(ValueError, match="shrank"):
        run(source(*features))
    assert numbers() == [2, 3, 5]
    status = client.get("/v1/fire-stations").json()["source"]
    assert status["last_attempt_failed"] is True


def test_unavailable_before_the_stations_load(conn):
    response = client.get("/v1/fire-stations")
    assert response.status_code == 503
    assert response.json() == {"detail": "Fire stations have not been loaded yet"}
