"""Aspect Seattle API. Run locally with: uvicorn api.main:app --reload"""

import psycopg
from fastapi import APIRouter, FastAPI, HTTPException
from fastapi.middleware.gzip import GZipMiddleware

from api import (
    address,
    attractions,
    building_permits,
    businesses,
    changes,
    fire_calls,
    fire_stations,
    home_sales,
    homes_for_sale,
    neighborhoods,
    parks,
    rents,
    street_conditions,
    transit,
)
from db import connect

v1 = APIRouter(prefix="/v1")


@v1.get("/health")
def health() -> dict[str, str]:
    """Report whether the API can reach a migrated database."""
    try:
        with connect() as conn:
            conn.execute("SELECT 1 FROM dataset_status LIMIT 1")
    except psycopg.Error as error:
        raise HTTPException(503, "Database unavailable") from error
    return {"status": "ok"}


v1.include_router(address.router)
v1.include_router(building_permits.router)
v1.include_router(street_conditions.router)
v1.include_router(fire_calls.router)
v1.include_router(fire_stations.router)
v1.include_router(transit.router)
v1.include_router(attractions.router)
v1.include_router(businesses.router)
v1.include_router(home_sales.router)
v1.include_router(homes_for_sale.router)
v1.include_router(rents.router)
v1.include_router(changes.router)
v1.include_router(neighborhoods.router)
v1.include_router(parks.router)

app = FastAPI(title="Aspect Seattle", version="0.1.0")
app.add_middleware(GZipMiddleware)
app.include_router(v1)
