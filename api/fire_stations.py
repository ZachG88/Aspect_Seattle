"""Fire stations in Seattle, for the maps."""

from fastapi import APIRouter, Response
from pydantic import BaseModel

from api.comparison import Source, load_source, snapshot

router = APIRouter()

KEY = "fire_stations"


class FireStation(BaseModel):
    number: int
    address: str | None
    latitude: float
    longitude: float


class FireStations(BaseModel):
    source: Source
    stations: list[FireStation]


@router.get("/fire-stations")
def fire_stations(response: Response) -> FireStations:
    """Every station, as of the source's `source_updated_at`."""
    with snapshot() as cur:
        source, _, _ = load_source(
            cur, KEY, "Fire stations have not been loaded yet", 0
        )
        rows = cur.execute(
            """
            SELECT
                source_id::int AS number, attributes ->> 'address' AS address,
                ST_Y(location::geometry) AS latitude,
                ST_X(location::geometry) AS longitude
            FROM source_record WHERE dataset_key = %s
            ORDER BY number
            """,
            [KEY],
        ).fetchall()
    response.headers["Cache-Control"] = "public, max-age=3600"
    return FireStations(source=source, stations=[FireStation(**row) for row in rows])
