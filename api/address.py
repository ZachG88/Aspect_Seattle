"""Find a typed address in the city's address list, which we store ourselves."""

import re
from collections import Counter
from collections.abc import Callable
from difflib import SequenceMatcher
from functools import partial
from typing import NamedTuple

import psycopg
from fastapi import APIRouter, HTTPException
from psycopg.rows import dict_row
from pydantic import BaseModel

from db import connect

router = APIRouter()

MAX_TYPED_LENGTH = 100
MAX_NAME_WORDS = 5
# How alike two words must be for one to count as a misspelling of the other.
MISSPELLED = 0.75

UNIT = re.compile(
    r",?\s*(\b(apartment|apt|floor|room|rm|ste|suite|unit)\b[\s.#]*|#\s*)\w+(-\w+)?",
    re.I,
)
FLOOR = re.compile(r",?\s*\b\d+(st|nd|rd|th)\s+(floor|fl)\b\.?", re.I)
COUNTRY = re.compile(r"[\s,]*\b(usa|united states)( of america)?[\s,.]*$", re.I)
ZIP = re.compile(r"(?<=\S)[\s,.]+(\d{5})(-\d{4})?[\s,.]*$")
# "West Seattle" and the like are areas only after a comma or a direction. In
# "14th Ave West Seattle", West belongs to the street.
AREA = re.compile(
    r"(,|\b(?:N|S|E|W|NE|NW|SE|SW|(?:north|south)(?:east|west)?|east|west)\b)"
    r"\s*(?:north|south|east|west)\s+(?=seattle\b)",
    re.I,
)
# "Washington" is also a street, so alone it is only a state after a comma.
CITY = re.compile(
    r"([\s,]+seattle\b[\s,.]*(wa|washington)?|[\s,]+wa|,\s*washington)"
    r"[\s,.]*$",
    re.I,
)
NUMBER = re.compile(r"(\d+)(?:[\s-]?([A-Z])\b)?[\s,]+(?=\S)", re.I)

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
    "ALLEY": "AL",
    "ALY": "AL",
    "AVENUE": "AVE",
    "AV": "AVE",
    "BOULEVARD": "BLVD",
    "CIRCLE": "CIR",
    "COURT": "CT",
    "DRIVE": "DR",
    "LANE": "LN",
    "PARKWAY": "PKWY",
    "PLACE": "PL",
    "ROAD": "RD",
    "STREET": "ST",
    "TERRACE": "TER",
    "WY": "WAY",
}
TYPES = set(STREET_TYPES.values())
OTHER_SPELLINGS = {
    "FIRST": "1",
    "SECOND": "2",
    "THIRD": "3",
    "FOURTH": "4",
    "FIFTH": "5",
    "SIXTH": "6",
    "SEVENTH": "7",
    "EIGHTH": "8",
    "NINTH": "9",
    "TENTH": "10",
    "ELEVENTH": "11",
    "TWELFTH": "12",
    "MT": "MOUNT",
    "SAINT": "ST",
}
SPELLINGS = DIRECTIONS | STREET_TYPES | OTHER_SPELLINGS
# The list writes this street as "M L KING JR WAY".
MLK = re.compile(r"\b(MARTIN LUTHER|MLK|M L)( KING)?( JR| JUNIOR)?\b")


class Search(BaseModel):
    address: str


class Address(BaseModel):
    address: str
    latitude: float
    longitude: float


class Matches(BaseModel):
    matches: list[Address]


class Street(NamedTuple):
    name: list[str]
    types: Counter[str]
    directions: Counter[str]


# POST keeps the address out of the URL, which servers write to their logs.
@router.post("/address")
def address(search: Search) -> Matches:
    """List the addresses inside the Seattle city limits that match.

    Several can match, for example when N or NE is left out. An address that
    matches word for word comes first.
    """
    # Checked before any pattern runs, because patterns are slow on long text.
    if len(search.address) > MAX_TYPED_LENGTH:
        raise HTTPException(422, "That is too long. Enter only the street address")
    typed = " ".join(search.address.split())
    typed = UNIT.sub("", FLOOR.sub("", COUNTRY.sub("", typed)))
    zip_code = ZIP.search(typed)
    typed = CITY.sub("", AREA.sub(r"\1 ", ZIP.sub("", typed))).strip(" ,.")
    number = NUMBER.match(typed)
    if not number:
        raise HTTPException(422, "Enter a house number and street, such as 600 4th Ave")

    listed = [
        row
        for row in _with_number(number[1])
        if not zip_code or row["zip"] == zip_code[1]
    ]
    matches = _matches(typed, number, listed, _same_name)
    if not matches and listed:
        words = {word for word in _street(typed).name if word.isalpha()}
        # Each word is looked for in every address, which is slow for many words.
        if len(words) <= MAX_NAME_WORDS:
            wrong = words - _used_in_addresses(words)
            matches = _matches(typed, number, listed, partial(_similar_name, wrong))
    if not matches:
        raise HTTPException(
            404,
            "That address is not in the city's list of Seattle addresses. "
            "Check the spelling, or try the number next door",
        )
    return Matches(matches=[Address(**row) for row in matches])


def _with_number(number: str) -> list[dict]:
    loaded = _read(
        "SELECT 1 FROM dataset_status"
        " WHERE key = 'addresses' AND last_updated IS NOT NULL"
    )
    if not loaded:
        raise HTTPException(503, "The address list has not been loaded")
    return _read(
        """
        SELECT attributes ->> 'address' AS address,
               attributes ->> 'zip' AS zip,
               ST_Y(location::geometry) AS latitude,
               ST_X(location::geometry) AS longitude
        FROM source_record
        WHERE dataset_key = 'addresses' AND attributes ->> 'number' = %s
        ORDER BY address
        """,
        [number],
    )


def _used_in_addresses(words: set[str]) -> set[str]:
    """Return the words that are part of any address in the city."""
    rows = _read(
        """
        SELECT word FROM unnest(%s::text[]) AS word
        WHERE EXISTS (
            SELECT FROM source_record
            WHERE dataset_key = 'addresses'
            AND ' ' || (attributes ->> 'address') || ' ' LIKE '%% ' || word || ' %%'
        )
        """,
        [list(words)],
    )
    return {row["word"] for row in rows}


def _read(query: str, values: list | None = None) -> list[dict]:
    try:
        with connect() as conn, conn.cursor(row_factory=dict_row) as cur:
            return cur.execute(query, values).fetchall()
    except psycopg.Error as error:
        raise HTTPException(503, "Address lookup is unavailable") from error


def _matches(
    typed: str,
    number: re.Match,
    listed: list[dict],
    is_same_name: Callable[[list[str], list[str]], bool],
) -> list[dict]:
    """Return the listed addresses that keep every part that was typed.

    A direction or street type may be left out, but never changed.
    """
    # The letter in "158 B 22nd Ave" is part of the number. The one in
    # "158 E Pine St" is a direction, and the one in "158 M St" is the street.
    readings = [("", typed[len(number[1]) :])]
    if number[2]:
        readings.insert(0, (number[2].upper(), typed[number.end() :]))

    for letter, rest in readings:
        street = _street(rest)
        found = []
        for row in listed:
            listed_number, listed_rest = row["address"].split(" ", 1)
            listed_letter = listed_number.lstrip("0123456789")
            if letter and listed_letter != letter:
                continue
            other = _street(listed_rest)
            if _fits(street, other) and is_same_name(street.name, other.name):
                found.append(((listed_letter != letter, street != other), row))
        if found:
            # Lettered buildings only matter if the plain number has none.
            same = [f for f in found if not f[0][0]] or found
            return [row for _, row in sorted(same, key=lambda f: f[0])]
    return []


def _fits(typed: Street, listed: Street) -> bool:
    # A few streets, such as Broadway E, have no type to compare.
    return typed.directions <= listed.directions and (
        typed.types <= listed.types or not listed.types
    )


def _same_name(typed: list[str], listed: list[str]) -> bool:
    # Joined, so that "Greenlake" is Green Lake.
    return "".join(typed) == "".join(listed)


def _similar_name(wrong: set[str], typed: list[str], listed: list[str]) -> bool:
    """Compare names, allowing a misspelling only in the given wrong words.

    Pike and Pine are both streets, so one is not a misspelling of the other.
    """
    return len(typed) == len(listed) and all(
        a == b
        or (
            a in wrong
            and b.isalpha()
            and SequenceMatcher(None, a, b).ratio() >= MISSPELLED
        )
        for a, b in zip(typed, listed, strict=True)
    )


def _street(text: str) -> Street:
    text = MLK.sub("MLKING", " ".join(re.findall(r"[\w']+", text.upper())))
    # "35 Ave" is 35th Ave.
    text = re.sub(r"\b(\d+)(ST|ND|RD|TH)\b", r"\1", text.replace("'", ""))
    words = [SPELLINGS.get(word, word) for word in text.split()]
    return Street(
        name=[w for w in words if w not in TYPES and w not in DIRECTIONS.values()],
        types=Counter(w for w in words if w in TYPES),
        directions=Counter(w for w in words if w in DIRECTIONS.values()),
    )
