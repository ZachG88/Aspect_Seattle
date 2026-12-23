"""Find a typed address with the U.S. Census Geocoder, which is free."""

import http.client
import json
import re
from collections.abc import Callable
from typing import Annotated, Any
from urllib.parse import urlencode
from urllib.request import urlopen

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

router = APIRouter()

GEOCODER_URL = "https://geocoding.geo.census.gov/geocoder/geographies/onelineaddress"
GEOCODER_MAX_LENGTH = 100
SEATTLE_GEOID = "5363000"

STATE = r"\b(wa|washington)\b[\s,.]*"
ZIP_AT_END = r"(\d{5}(-\d{4})?)?[\s,.]*$"
ENDS_WITH_SEATTLE = re.compile(rf"\bseattle\b[\s,.]*({STATE})?{ZIP_AT_END}", re.I)
ENDS_WITH_STATE = re.compile(STATE + ZIP_AT_END, re.I)
# A house number alone can also have five digits, so a ZIP must follow something.
ENDS_WITH_ZIP = re.compile(r"\S[\s,.]+(\d{5})(-\d{4})?[\s,.]*$")

DIRECTIONS = {
    "NORTH": "N",
    "SOUTH": "S",
    "EAST": "E",
    "WEST": "W",
    "NORTHEAST": "NE",
    "NORTHWEST": "NW",
    "SOUTHEAST": "SE",
    "SOUTHWEST": "SW",
}
UNIT = re.compile(r"(\b(apartment|apt|room|rm|ste|suite|unit)\b[\s.#]*|#\s*)\w+", re.I)

# Words the geocoder may abbreviate or drop. Any other typed word that is
# missing from a match, such as another city, means it is a different place.
FLEXIBLE_WORDS = set(
    """
    ALLEY ALY AVENUE AVE AV BOULEVARD BLVD CIRCLE CIR COURT CT CRESCENT CRES
    DRIVE DR HIGHWAY HWY LANE LN LOOP PARKWAY PKWY PLACE PL PLAZA PLZ ROAD RD
    SQUARE SQ STREET ST TERRACE TER TRAIL TRL WALK WAY WY
    FIRST SECOND THIRD FOURTH FIFTH SIXTH SEVENTH EIGHTH NINTH TENTH
    JR JUNIOR MOUNT MT SAINT WA WASHINGTON USA
    """.split()
)

Geocode = Callable[[str], Any]


class Search(BaseModel):
    address: str


class Address(BaseModel):
    address: str
    latitude: float
    longitude: float


class Matches(BaseModel):
    matches: list[Address]


# The parts of the geocoder's reply that we use.
class _Place(BaseModel):
    GEOID: str


class _Geographies(BaseModel):
    places: list[_Place] = Field([], alias="Incorporated Places")


class _Coordinates(BaseModel):
    x: float
    y: float


class _Match(BaseModel):
    matchedAddress: str
    coordinates: _Coordinates
    geographies: _Geographies


class _Result(BaseModel):
    addressMatches: list[_Match]


class _Reply(BaseModel):
    result: _Result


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


# POST keeps the address out of the URL, which servers write to their logs.
@router.post("/address")
def address(
    search: Search, geocode: Annotated[Geocode, Depends(get_geocode)]
) -> Matches:
    """List the places inside the Seattle city limits that match an address.

    Several places can match, for example when N or NE is left out. Positions
    are estimated along the street, so they can be some way from the building.
    """
    typed = " ".join(search.address.split())
    if not typed:
        raise HTTPException(422, "Enter an address")
    text = _with_city(typed)
    if len(text) > GEOCODER_MAX_LENGTH:
        raise HTTPException(
            422, "That is too long. Enter only the street address, city and ZIP code"
        )
    try:
        found = _Reply.model_validate(geocode(text)).result.addressMatches
    except (OSError, http.client.HTTPException, ValueError) as error:
        raise HTTPException(503, "Address lookup is unavailable") from error

    in_seattle = [
        match
        for match in found
        if any(place.GEOID == SEATTLE_GEOID for place in match.geographies.places)
    ]
    if found and not in_seattle:
        raise HTTPException(404, "That address is outside the Seattle city limits")
    # Keyed by address, because the geocoder can repeat one.
    matches = {
        match.matchedAddress: Address(
            address=match.matchedAddress,
            latitude=match.coordinates.y,
            longitude=match.coordinates.x,
        )
        for match in in_seattle
        if _is_place_typed(typed, match.matchedAddress)
    }
    if not matches:
        raise HTTPException(
            404,
            "No matching Seattle address was found. "
            "Check the spelling, or add Seattle and the ZIP code",
        )
    return Matches(matches=list(matches.values()))


def _with_city(typed: str) -> str:
    """Add Seattle, which the geocoder needs, unless a place is already named."""
    if "," in typed or any(
        pattern.search(typed)
        for pattern in (ENDS_WITH_SEATTLE, ENDS_WITH_STATE, ENDS_WITH_ZIP)
    ):
        return typed
    return f"{typed}, Seattle, WA"


def _is_place_typed(typed: str, matched: str) -> bool:
    """Whether a match keeps the ZIP code, direction and place that were typed.

    The geocoder can swap another city for Seattle, or one end of a street for
    the other, without saying so.
    """
    typed_words, matched_words = _words(UNIT.sub(" ", typed)), _words(matched)
    zip_code = ENDS_WITH_ZIP.search(typed)
    if zip_code and zip_code[1] not in matched_words:
        return False
    missing = {word for word in typed_words - matched_words if word.isalpha()}
    if missing & set(DIRECTIONS.values()):
        return False
    # If Seattle was asked for, allow a misspelled street.
    return bool(ENDS_WITH_SEATTLE.search(typed)) or missing <= FLEXIBLE_WORDS


def _words(text: str) -> set[str]:
    words = re.findall(r"[A-Z0-9]+", text.upper().replace("'", ""))
    return {DIRECTIONS.get(word, word) for word in words}
