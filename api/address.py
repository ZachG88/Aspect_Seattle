"""Find a typed address with the U.S. Census Geocoder, which is free."""

import http.client
import json
import re
from collections.abc import Callable
from difflib import get_close_matches
from typing import Annotated, Any
from urllib.parse import urlencode
from urllib.request import urlopen

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

router = APIRouter()

GEOCODER_URL = "https://geocoding.geo.census.gov/geocoder/geographies/onelineaddress"
GEOCODER_MAX_LENGTH = 100
SEATTLE_GEOID = "5363000"

MAX_TYPED_LENGTH = 100

# "West Seattle" and the like are areas. Written after a comma or a street's
# direction, the first word belongs to the area and not to the street.
AREA_OF_SEATTLE = re.compile(
    r"(,|\b(?:N|S|E|W|NE|NW|SE|SW)\b)\s*(?:north|south|east|west)\s+(seattle)\b",
    re.I,
)
UNIT = re.compile(
    r",?\s*(\b(apartment|apt|floor|room|rm|ste|suite|unit)\b[\s.#]*|#\s*)\w+(-\w+)?",
    re.I,
)
COUNTRY = re.compile(r",?\s*\b(usa|united states)( of america)?[\s,.]*$", re.I)
ZIP_AT_END = r"[\s,.]*(\d{5}(-\d{4})?)?[\s,.]*$"
ENDS_WITH_SEATTLE = re.compile(
    rf"\bseattle\b[\s,.]*(wa|washington)?\b{ZIP_AT_END}", re.I
)
# Not "Washington", which is also a street.
ENDS_WITH_STATE = re.compile(rf"\bwa\b{ZIP_AT_END}", re.I)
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
STREET_TYPES = {
    "ALLEY": "ALY",
    "AVENUE": "AVE",
    "AV": "AVE",
    "BOULEVARD": "BLVD",
    "CIRCLE": "CIR",
    "COURT": "CT",
    "CRESCENT": "CRES",
    "DRIVE": "DR",
    "HIGHWAY": "HWY",
    "LANE": "LN",
    "PARKWAY": "PKWY",
    "PLACE": "PL",
    "PLAZA": "PLZ",
    "ROAD": "RD",
    "SQUARE": "SQ",
    "STREET": "ST",
    "TERRACE": "TER",
    "TRAIL": "TRL",
    "WY": "WAY",
}
TYPES = set(STREET_TYPES.values()) | {"LOOP", "WALK"}
OTHER_SPELLINGS = {
    "FIRST": "1ST",
    "SECOND": "2ND",
    "THIRD": "3RD",
    "FOURTH": "4TH",
    "FIFTH": "5TH",
    "SIXTH": "6TH",
    "SEVENTH": "7TH",
    "EIGHTH": "8TH",
    "NINTH": "9TH",
    "TENTH": "10TH",
    "ELEVENTH": "11TH",
    "TWELFTH": "12TH",
    "JUNIOR": "JR",
    "MT": "MOUNT",
    "SAINT": "ST",
}
SPELLINGS = DIRECTIONS | STREET_TYPES | OTHER_SPELLINGS
ORDINAL_ENDS = ("ST", "ND", "RD", "TH")
IGNORED_WORDS = {"AND", "AT", "JR", "WA", "WASHINGTON"}

TOO_LONG = "That is too long. Enter only the street address, city and ZIP code"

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
    # A broken character would otherwise fail later and look like an outage.
    typed = " ".join(search.address.encode(errors="ignore").decode().split())
    # Checked before any pattern runs, because patterns are slow on long text.
    if len(typed) > MAX_TYPED_LENGTH:
        raise HTTPException(422, TOO_LONG)
    typed = _without_extras(typed)
    if not typed:
        raise HTTPException(422, "Enter a street address")
    text = _with_city(typed)
    if len(text) > GEOCODER_MAX_LENGTH:
        raise HTTPException(422, TOO_LONG)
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


def _without_extras(typed: str) -> str:
    """Drop parts that do not change the position, such as "Apt 5" or "USA"."""
    typed = UNIT.sub("", COUNTRY.sub("", typed))
    return AREA_OF_SEATTLE.sub(r"\1 \2", typed).strip(" ,")


def _with_city(typed: str) -> str:
    """Add Seattle, which the geocoder needs, unless a place is already named."""
    if "," in typed or any(
        pattern.search(typed)
        for pattern in (ENDS_WITH_SEATTLE, ENDS_WITH_STATE, ENDS_WITH_ZIP)
    ):
        return typed
    return f"{typed}, Seattle, WA"


def _is_place_typed(typed: str, matched: str) -> bool:
    """Whether a match keeps everything that was typed.

    The geocoder can swap one city, direction, number or street type for
    another without saying so. A part that was left out may be filled in.
    """
    zip_code = ENDS_WITH_ZIP.search(typed)
    if zip_code and zip_code[1] not in _words(matched):
        return False
    if zip_code:
        typed = typed[: zip_code.start(1)]
    typed_words, matched_words = _words(typed), _words(matched)
    missing = typed_words - matched_words - IGNORED_WORDS

    # A few streets, such as Broadway E, have no type to compare.
    if not matched_words & TYPES:
        missing -= TYPES
    if missing & (TYPES | set(DIRECTIONS.values())):
        return False
    for word in missing:
        if len(word) == 1 and word.isalpha():
            continue  # The unit in "158 B 22nd Ave".
        if word[0].isdigit():
            # "35 Ave" is 35th Ave, but 35th Ave is not 45th Ave.
            if not any(f"{word}{end}" in matched_words for end in ORDINAL_ENDS):
                return False
        # If Seattle was asked for, allow a misspelled street.
        elif not ENDS_WITH_SEATTLE.search(typed) or not get_close_matches(
            word, matched_words
        ):
            return False
    return True


def _words(text: str) -> set[str]:
    words = re.findall(r"[A-Z0-9]+", text.upper().replace("'", ""))
    return {SPELLINGS.get(word, word) for word in words}
