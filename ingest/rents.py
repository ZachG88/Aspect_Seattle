"""Apartment rents and vacancy in Seattle: python -m ingest.rents

The city publishes one set of figures for each census tract and year, made from CoStar's
list of apartment buildings. Every refresh reads both of its lists and replaces
everything. docs/data-sources.md says what the figures cover.
"""

import json
from datetime import UTC, datetime
from typing import Any
from urllib.parse import urlencode
from zoneinfo import ZoneInfo

from db import connect
from ingest.refresh import Refresh, refresh
from ingest.source import Fetch, fetch_json

KEY = "rents"
SERVICES = "https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services"
RENTS_URL = f"{SERVICES}/RentTypology/FeatureServer/0"
VACANCY_URL = f"{SERVICES}/Vacancy/FeatureServer/0"
PAGE_SIZE = 2000

PACIFIC = ZoneInfo("America/Los_Angeles")


def run(fetch: Fetch = fetch_json) -> int:
    """Refresh the figures and return how many tract years have one."""
    with connect() as conn:
        conn.execute(
            """
            INSERT INTO dataset (key, name, publisher, source_url, attribution)
            VALUES (%s, 'Apartment Market Rent Prices and Vacancy by Census Tract',
                    'City of Seattle, Office of Planning and Community Development,'
                    ' with data from CoStar Group',
                    'https://data-seattlecitygis.opendata.arcgis.com/datasets'
                    '/d4e6fde8b2684a4cb9d9fda25014a76c',
                    'Data from CoStar Group, www.costar.com, prepared by City of'
                    ' Seattle, Office of Planning and Community Development')
            ON CONFLICT (key) DO UPDATE SET
                name = excluded.name,
                publisher = excluded.publisher,
                source_url = excluded.source_url,
                attribution = excluded.attribution
            """,
            [KEY],
        )

    with refresh(KEY) as r:
        # The older, so no figure looks newer than the list it comes from.
        updated = min(
            fetch(f"{url}?f=json")["editingInfo"]["dataLastEditDate"]
            for url in (RENTS_URL, VACANCY_URL)
        )
        rents = _read(
            fetch, RENTS_URL, "GEOID,YEAR,PRICE_NOM,PRICE_SQFT,UNIT_COUNT,PROPERTIES"
        )
        vacancy = _read(fetch, VACANCY_URL, "GEOID,YEAR,VACANCY_RATE,UNIT_COUNT")
        if rents.keys() != vacancy.keys():
            raise ValueError("the rent and vacancy lists cover different tracts")
        rows = [
            row for key in sorted(rents) if (row := _figures(rents[key], vacancy[key]))
        ]
        years = {year for _, year in rents}
        # Every year uses the same outlines, so one year's are enough.
        tracts = _outlines(fetch, max(years))
        if tracts.keys() != {geoid for geoid, _ in rents}:
            raise ValueError("some tracts have figures but no outline, or the reverse")
        _save(r, tracts, rows)

        r.records_saved = len(rows)
        r.source_updated_at = datetime.fromtimestamp(updated / 1000, UTC)
        r.covers_from = datetime(min(years), 1, 1, tzinfo=PACIFIC)
        r.covers_to = datetime(max(years) + 1, 1, 1, tzinfo=PACIFIC)
    return len(rows)


def _figures(rent: dict[str, Any], vacancy: dict[str, Any]) -> tuple | None:
    """One tract's year, or None if the city gives no figures for it."""
    where = f"tract {rent['GEOID']} in {rent['YEAR']}"
    if rent["UNIT_COUNT"] != vacancy["UNIT_COUNT"]:
        raise ValueError(f"the two lists disagree on the apartments in {where}")
    values = (
        rent["PRICE_NOM"],
        rent["PRICE_SQFT"],
        vacancy["VACANCY_RATE"],
        rent["UNIT_COUNT"],
        rent["PROPERTIES"],
    )
    # A tract with no figures has zeros. Vacancy alone can truly be zero.
    if not any(values):
        return None
    price, per_foot, _, apartments, buildings = values
    if not (price and per_foot and apartments and buildings):
        raise ValueError(f"only some figures are given for {where}")
    return rent["GEOID"], rent["YEAR"], *values


def _read(fetch: Fetch, url: str, fields: str) -> dict[tuple[str, int], dict[str, Any]]:
    """Every row of a list, by tract and year."""

    def ask(**more: Any) -> dict[str, Any]:
        return fetch(f"{url}/query?{urlencode({'where': '1=1', 'f': 'json'} | more)}")

    expected = ask(returnCountOnly="true")["count"]
    found = {}
    for offset in range(0, expected, PAGE_SIZE):
        page = ask(
            outFields=fields,
            returnGeometry="false",
            orderByFields="OBJECTID",
            resultOffset=offset,
            resultRecordCount=PAGE_SIZE,
        )
        for feature in page["features"]:
            row = feature["attributes"]
            found[row["GEOID"], row["YEAR"]] = row
    if not expected or len(found) != expected:
        raise ValueError(f"expected {expected} rows from {url} but read {len(found)}")
    return found


def _outlines(fetch: Fetch, year: int) -> dict[str, tuple[str, str]]:
    """Each tract's name and its outline as GeoJSON text."""
    query = {
        "where": f"YEAR={year}",
        "outFields": "GEOID,TRACT_NAME",
        "outSR": 4326,
        "f": "geojson",
    }
    return {
        (tract := feature["properties"])["GEOID"]: (
            tract["TRACT_NAME"],
            json.dumps(feature["geometry"]),
        )
        for feature in fetch(f"{RENTS_URL}/query?{urlencode(query)}")["features"]
    }


def _save(r: Refresh, tracts: dict[str, tuple[str, str]], rows: list[tuple]) -> None:
    r.conn.execute("DELETE FROM census_tract")
    r.conn.execute(
        """
        INSERT INTO census_tract (geoid, name, outline)
        SELECT geoid, name, ST_Multi(ST_CollectionExtract(
            -- 3 keeps areas, in case mending an outline leaves a stray line.
            ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(shape), 4326)), 3
        ))
        FROM unnest(%s::text[], %s::text[], %s::text[]) AS tract (geoid, name, shape)
        """,
        [
            list(tracts),
            [name for name, _ in tracts.values()],
            [shape for _, shape in tracts.values()],
        ],
    )
    with r.conn.cursor().copy(
        "COPY apartment_rent (geoid, year, rent, rent_per_square_foot, vacancy,"
        " apartments, buildings) FROM STDIN"
    ) as copy:
        for row in rows:
            copy.write_row(row)


if __name__ == "__main__":
    print(f"Saved rents for {run()} tract years.")
