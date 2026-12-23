"""Find a typed address with the U.S. Census Geocoder, which is free."""

import json
from collections.abc import Callable
from typing import Annotated, Any
from urllib.parse import urlencode
from urllib.request import urlopen

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

router = APIRouter()

GEOCODER_URL = "https://geocoding.geo.census.gov/geocoder/geographies/onelineaddress"
SEATTLE_GEOID = "5363000"

Geocode = Callable[[str], Any]


class Address(BaseModel):
    address: str
    latitude: float
    longitude: float


def census_geocode(address: str) -> Any:
    query = {
        "address": address,
        "benchmark": "Public_AR_Current",
        "vintage": "Current_Current",
        "layers": "Incorporated Places",
        "format": "json",
    }
    with urlopen(f"{GEOCODER_URL}?{urlencode(query)}", timeout=15) as response:
        return json.load(response)


def get_geocode() -> Geocode:
    return census_geocode


@router.get("/address")
def address(
    q: Annotated[str, Query(min_length=3, max_length=200)],
    geocode: Annotated[Geocode, Depends(get_geocode)],
) -> Address:
    """Locate an address inside the Seattle city limits.

    The position is estimated along the street, so it can be some way from the
    building itself.
    """
    # People rarely type the city, and the geocoder needs one.
    text = q if "seattle" in q.lower() else f"{q}, Seattle, WA"
    try:
        matches = geocode(text)["result"]["addressMatches"]
        for match in matches:
            places = match["geographies"].get("Incorporated Places", [])
            if any(place["GEOID"] == SEATTLE_GEOID for place in places):
                return Address(
                    address=match["matchedAddress"],
                    latitude=match["coordinates"]["y"],
                    longitude=match["coordinates"]["x"],
                )
    except (OSError, ValueError, KeyError) as error:
        raise HTTPException(503, "Address lookup is unavailable") from error
    if matches:
        raise HTTPException(404, "That address is outside the Seattle city limits")
    raise HTTPException(404, "No matching Seattle address was found")
