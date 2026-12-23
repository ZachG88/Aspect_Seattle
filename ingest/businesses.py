"""Shops, restaurants and other everyday places: python -m ingest.businesses

They come from the city's list of active business licenses. Many license holders
sell from home, so a license whose address is a home is left out, using the
city's map of land uses. docs/data-sources.md gives the rules.

We store what kind of business each is and where, never its name or its owner's.
"""

import json
import re
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any
from urllib.parse import urlencode

import psycopg

from db import connect
from ingest.refresh import Record, refresh
from ingest.source import Fetch, fetch_json

KEY = "businesses"
SERVICES = "https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services"
LICENSES_URL = f"{SERVICES}/Seattle_Business_License/FeatureServer/0"
LAND_USE_URL = f"{SERVICES}/Existing_Land_Use_%2810-category%29/FeatureServer/0"
LICENSE_PAGE = 2000  # The most the source returns at once.
LAND_USE_PAGE = 40  # Points per request. The source refuses long URLs.

# The start of the industry (NAICS) codes in each kind. The first match counts.
KINDS = {
    "restaurants": ("722511", "722513", "722514"),
    "coffee_and_bakeries": ("722515", "311811", "445291"),
    "bars": ("722410",),
    # The city files QFC, Fred Meyer and Costco under 455211.
    "groceries": ("445110", "445131", "457110", "455211"),
    "shops": ("44", "45"),
}
# Dealers in vehicles and boats, vending machines, sellers without a shop, and
# sellers of fuel alone.
NOT_SHOPS = ("441", "445132", "454", "4571", "4572")
CODES = ("722", "311811", "44", "45")

# Licenses run to the end of a year, and the city keeps some for years after.
LATE_RENEWAL = timedelta(days=365)

# Homes wherever they are. The city files few of them as land for homes.
ALWAYS_HOMES = ("Mobile Home", "Houseboat")
# Homes only on land with nothing but homes. Elsewhere, many are shops now.
SMALL_HOMES = (
    "Single Family(Res",
    "Single Family(C/I Zone",
    "Townhouse",
    "Duplex",
    "Triplex",
    "4-Plex",
)
FLATS = ("Apartment", "Condominium(Residential)")
UNIT = re.compile(r"#\s*(?:(?:APT|STE|UNIT)\s*)?([\w-]+)")
# Every use that is_home may call a home.
HOMES_WHERE = " OR ".join(
    [
        "USE_CATEGORY = 'R'",
        *(f"PRES_USE LIKE '{use}%'" for use in (*ALWAYS_HOMES, *FLATS)),
    ]
)
# In a building with homes, shops are rarely above the first floor.
UPSTAIRS = 200


@dataclass(frozen=True)
class License:
    number: str
    kind: str
    name: str
    """Only used to find repeats. Never stored."""
    unit: str | None
    longitude: float
    latitude: float


def kind_of(code: str | None) -> str | None:
    code = (code or "").strip()
    for kind, starts in KINDS.items():
        if code.startswith(starts):
            return None if kind == "shops" and code.startswith(NOT_SHOPS) else kind
    return None


def to_license(feature: dict[str, Any], updated: datetime) -> License | None:
    """None for other kinds of business, and for licenses long out of date."""
    row, point = feature["attributes"], feature["geometry"]
    kind = kind_of(row["BUSLIC_NAICS_CODE"])
    expires = datetime.fromtimestamp(row["BUSLIC_EXPIRATION_DATE"] / 1000, UTC)
    if kind is None or expires < updated - LATE_RENEWAL:
        return None
    unit = UNIT.search(row["BUSLIC_LOCATION_ADRS_TEXT"] or "")
    return License(
        number=str(row["BUSLIC_LOCATION_ID"]),
        kind=kind,
        name=" ".join((row["BUSLIC_TRADE_NAME"] or "").upper().split()),
        unit=unit and unit[1],
        longitude=point["x"],
        latitude=point["y"],
    )


def is_home(land_use: str, category: str, unit: str | None) -> bool:
    """Whether an address is a home, from its lot's use and its unit number.

    Category R is land with nothing but homes.
    """
    if land_use.startswith(ALWAYS_HOMES):
        return True
    if category == "R" and land_use.startswith(SMALL_HOMES):
        return True
    if unit is None:
        return False
    if category == "R":
        return True
    number = re.search(r"\d+", unit)
    return (
        land_use.startswith(FLATS) and number is not None and int(number[0]) >= UPSTAIRS
    )


def run(fetch: Fetch = fetch_json) -> dict[str, int]:
    """Refresh the stored businesses and return how many there are of each kind."""
    with connect() as conn:
        conn.execute(
            """
            INSERT INTO dataset (key, name, publisher, source_url, attribution)
            VALUES (%s, 'Seattle Business License', 'City of Seattle', %s,
                    'City of Seattle, Enterprise Data')
            ON CONFLICT (key) DO UPDATE SET
                name = excluded.name,
                publisher = excluded.publisher,
                source_url = excluded.source_url,
                attribution = excluded.attribution
            """,
            [
                KEY,
                "https://data-seattlecitygis.opendata.arcgis.com/datasets/"
                "2b2fcf14f20c4e66a3c2c6ed538054ef",
            ],
        )

    with refresh(KEY) as r:
        before = r.count()
        edited = _last_edit(fetch)
        updated = datetime.fromtimestamp(edited / 1000, UTC)
        licenses = _without_repeats(_licenses(fetch, updated))
        if _last_edit(fetch) != edited:
            raise ValueError("the source changed while it was being read")

        homes = _homes(r.conn, fetch, licenses)
        kept = [one for one in licenses if one.number not in homes]
        counts = {kind: sum(one.kind == kind for one in kept) for kind in KINDS}
        if len(kept) < before / 2 or not all(counts.values()):
            raise ValueError(f"only {counts}, against {before} in all before")

        r.save(
            Record(
                source_id=one.number,
                longitude=one.longitude,
                latitude=one.latitude,
                attributes={"kind": one.kind},
            )
            for one in kept
        )
        r.delete_unseen()
        if r.count() != len(kept):
            raise ValueError("two licenses share an ID")
        # The list shows licenses as they were at one moment.
        r.source_updated_at = r.covers_from = r.covers_to = updated
    return counts


def _licenses(fetch: Fetch, updated: datetime) -> list[License]:
    where = " OR ".join(f"BUSLIC_NAICS_CODE LIKE '{code}%'" for code in CODES)
    expected = fetch(_query(LICENSES_URL, where, returnCountOnly="true"))["count"]
    features = []
    for offset in range(0, expected, LICENSE_PAGE):
        page = fetch(
            _query(
                LICENSES_URL,
                where,
                outFields="BUSLIC_LOCATION_ID,BUSLIC_TRADE_NAME,BUSLIC_NAICS_CODE,"
                "BUSLIC_EXPIRATION_DATE,BUSLIC_LOCATION_ADRS_TEXT",
                orderByFields="objectid",
                resultOffset=offset,
                resultRecordCount=LICENSE_PAGE,
            )
        )
        features += page["features"]
    if len(features) != expected:
        raise ValueError(f"expected {expected} licenses but read {len(features)}")
    return [one for f in features if (one := to_license(f, updated))]


def _without_repeats(licenses: list[License]) -> list[License]:
    """One license for each name, kind and point.

    Some places hold several, such as one for each owner before a sale.
    """
    first: dict[tuple, License] = {}
    for one in licenses:
        first.setdefault((one.name, one.kind, one.longitude, one.latitude), one)
    return list(first.values())


def _homes(conn: psycopg.Connection, fetch: Fetch, licenses: list[License]) -> set[str]:
    """The numbers of the licenses whose address is a home."""
    lots: dict[str, dict] = {}
    for page in _pages(licenses):
        reply = fetch(
            _query(
                LAND_USE_URL,
                HOMES_WHERE,
                outFields="PIN,PRES_USE,USE_CATEGORY",
                geometry=json.dumps(
                    {
                        "points": [
                            [round(one.longitude, 5), round(one.latitude, 5)]
                            for one in page
                        ],
                        "spatialReference": {"wkid": 4326},
                    },
                    separators=(",", ":"),
                ),
                geometryType="esriGeometryMultipoint",
                inSR=4326,
                f="geojson",
            )
        )
        if reply.get("properties", reply).get("exceededTransferLimit"):
            raise ValueError("the source did not return every lot")
        lots |= {lot["properties"]["PIN"]: lot for lot in reply["features"]}
    if not lots:
        raise ValueError("the land use map has no homes")

    rows = conn.execute(
        """
        WITH lot AS MATERIALIZED (
            SELECT pin, ST_SetSRID(ST_GeomFromGeoJSON(shape), 4326) AS area
            FROM unnest(%s::text[], %s::text[]) AS given (pin, shape)
        ), spot AS MATERIALIZED (
            SELECT n, ST_SetSRID(ST_MakePoint(longitude, latitude), 4326) AS point
            FROM unnest(%s::float8[], %s::float8[]) WITH ORDINALITY
                AS given (longitude, latitude, n)
        )
        SELECT n - 1, pin FROM spot JOIN lot ON ST_Intersects(area, point)
        """,
        [
            list(lots),
            [json.dumps(lot["geometry"]) for lot in lots.values()],
            [one.longitude for one in licenses],
            [one.latitude for one in licenses],
        ],
    ).fetchall()
    return {
        licenses[n].number
        for n, pin in rows
        if is_home(
            lots[pin]["properties"]["PRES_USE"] or "",
            lots[pin]["properties"]["USE_CATEGORY"],
            licenses[n].unit,
        )
    }


def _pages(licenses: list[License]) -> Iterator[list[License]]:
    """In order from south to north, so that each request covers little ground."""
    ordered = sorted(licenses, key=lambda one: (one.latitude, one.longitude))
    for start in range(0, len(ordered), LAND_USE_PAGE):
        yield ordered[start : start + LAND_USE_PAGE]


def _last_edit(fetch: Fetch) -> int:
    return fetch(f"{LICENSES_URL}?f=json")["editingInfo"]["dataLastEditDate"]


def _query(url: str, where: str, **params: Any) -> str:
    query = {"where": where, "outSR": 4326, "f": "json"} | params
    return f"{url}/query?{urlencode(query)}"


if __name__ == "__main__":
    for kind, count in run().items():
        print(f"Saved {count} {kind.replace('_', ' ')}.")
