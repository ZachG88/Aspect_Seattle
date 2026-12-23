"""Seattle parks and green spaces: python -m ingest.parks

Every refresh reads five city lists and replaces everything: the outlines of the
city's own parks, those of parks run by others, what each of its own parks has,
and where the play areas and restrooms are.
docs/data-sources.md says how parks are counted.
"""

import json
import re
from collections import defaultdict
from datetime import UTC, datetime
from typing import Any
from urllib.parse import urlencode

from db import connect
from ingest.refresh import Refresh, refresh
from ingest.source import Fetch, fetch_json

KEY = "parks"
SERVICES = "https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services"
OUTLINES_URL = f"{SERVICES}/Park_Boundaries/FeatureServer/1"
OTHERS_URL = f"{SERVICES}/Park_Boundaries/FeatureServer/3"
FEATURES_URL = f"{SERVICES}/Park_Features_PT_VW/FeatureServer/0"
PLAY_AREAS_URL = f"{SERVICES}/Play_Area/FeatureServer/0"
RESTROOMS_URL = f"{SERVICES}/Parks_Restrooms/FeatureServer/0"
LISTS = (OUTLINES_URL, OTHERS_URL, FEATURES_URL, PLAY_AREAS_URL, RESTROOMS_URL)

SQUARE_METERS_PER_ACRE = 4046.8564224
# UTM zone 10 north, whose units are meters.
METRIC = 32610

# A play area or restroom this close to a park belongs to it.
BESIDE_METERS = 100

# The features list's column for each feature we keep. Play areas and restrooms
# have lists of their own, with points, which are more complete.
FEATURES = {
    "Drinking_Fountains": "drinking_fountain",
    "Dog_Off_Leash": "dog_area",
    "Trails": "trails",
    "Views": "view",
    "Gardens": "garden",
    "Grills": "grills",
    "Baseball_Softball": "baseball",
    "SoccerFields": "soccer",
    "Football_Fields": "football",
    "TrackFields": "track",
    "Basketball": "basketball",
    "TennisCourts": "tennis",
    "SkatePark": "skate_park",
    "GolfCourses": "golf",
    "AdultFitness": "fitness_equipment",
    "Swimming_Beaches": "swimming_beach",
    "SwimmingPools": "swimming_pool",
    "WadingPools": "wading_pool",
    "SprayParks": "spray_park",
    "HandCarry_BoatLaunches": "small_boat_launch",
    "Motorized_BoatLaunches": "motor_boat_launch",
    "Fishing_Piers": "fishing_pier",
    "CommunityCenters": "community_center",
}

# On the lists, but not an outdoor place to visit.
LEFT_OUT = {
    # Work yards and offices
    "HARBOR PATROL",
    "NORTH PARK SHOPS",
    "WEST CENTRAL GROUNDS MAINTENANCE",
    "WESTBRIDGE SHOPS",
    # Homes that become parks later
    "1125 HARVARD AVE E",
    "WATTON LIFE ESTATE",
    # Water and mudflats beside a park that is counted
    "DISCOVERY PARK TIDELANDS",
    "GREEN LAKE",
    "MAGNOLIA TIDELANDS PARK",
    "MONTLAKE CUT",
    "OPEN WATER PARK",
    # Buildings
    "AMY YEE TENNIS CENTER",
    "BALLARD SWIMMING POOL",
    "CATHERINE BLAINE JR HS",
    "EL CENTRO DE LA RAZA",
    "GARFIELD TEEN LIFE CENTER",
    "HARBOR MARINA CORPORATE CENTER",
    "HELENE MADISON POOL",
    "ID/CHINATOWN COMMUNITY CENTER",
    "LAKE CITY COMMUNITY CENTER GARAGE AND PLAZA",
    "LANGSTON HUGHES ANNEX",
    "LANGSTON HUGHES CULTURAL ARTS",
    "LAURELHURST RECREATION CENTER",
    'LOWERY C. "POP" MOUNGER POOL',
    "MEADOWBROOK TEEN LIFE CENTER",
    "NORTHGATE COMMUNITY CENTER",
    "QUEEN ANNE SWIMMING POOL",
    "S.W. COMMUNITY CENTER AND POOL",
    "SEATTLE AQUARIUM",
    # Marinas, a bridge and the zoo, which charges for entry
    "FISHERMEN'S TERMINAL",
    "SHILSHOLE BAY MARINA",
    "SPOKANE STREET BRIDGE",
    "WOODLAND PARK ZOO",
}


def run(fetch: Fetch = fetch_json) -> int:
    """Refresh the parks and return how many are stored."""
    with connect() as conn:
        conn.execute(
            """
            INSERT INTO dataset (key, name, publisher, source_url, attribution)
            VALUES (%s, 'Park Boundaries, with park features, play areas and restrooms',
                    'City of Seattle, Seattle Parks and Recreation',
                    'https://data-seattlecitygis.opendata.arcgis.com/datasets'
                    '/9baab63b52df417a9b2a168e3f288b1b',
                    NULL)
            ON CONFLICT (key) DO UPDATE SET
                name = excluded.name,
                publisher = excluded.publisher,
                source_url = excluded.source_url,
                attribution = excluded.attribution
            """,
            [KEY],
        )

    with refresh(KEY) as r:
        # The oldest, so no figure looks newer than the list it comes from.
        updated = min(
            fetch(f"{url}?f=json")["editingInfo"]["dataLastEditDate"] for url in LISTS
        )
        ours = _read(fetch, OUTLINES_URL, "NAME,PMA")
        others = _read(fetch, OTHERS_URL, "NAME")
        rows = [f["properties"] for f in _read(fetch, FEATURES_URL, "*")]
        play_areas = _read(fetch, PLAY_AREAS_URL, "PROPNAME,PMAID")
        restrooms = _read(
            fetch,
            RESTROOMS_URL,
            "PARK,PMAID",
            where="LIFECYCLESTATUSTXT = 'A' AND OPENTOPUBLIC = 'YES'",
        )

        before = r.conn.execute("SELECT count(*) FROM park").fetchone()[0]
        _save_outlines(r, ours + others, _names(rows, play_areas))
        _save_features(r, ours, rows)
        _save_points(r, ours, play_areas, "play_area")
        _save_points(r, ours, restrooms, "restrooms")
        stored = r.conn.execute("SELECT count(*) FROM park").fetchone()[0]
        if stored < before / 2:
            raise ValueError(f"only {stored} parks were read, but {before} are stored")

        r.records_saved = stored
        # The lists show parks as they were at one moment.
        r.source_updated_at = r.covers_from = r.covers_to = datetime.fromtimestamp(
            updated / 1000, UTC
        )
    return stored


def _read(
    fetch: Fetch, url: str, fields: str, where: str = "1=1"
) -> list[dict[str, Any]]:
    """Every row of a list. It may hold more than the source returns at once."""

    def query(**params: Any) -> dict[str, Any]:
        return fetch(f"{url}/query?{urlencode({'where': where, **params})}")

    expected = query(returnCountOnly="true", f="json")["count"]
    features = query(outFields=fields, outSR=4326, f="geojson")["features"]
    if not features or len(features) != expected:
        raise ValueError(
            f"expected {expected} rows from {url} but read {len(features)}"
        )
    return features


def _key(name: str) -> str:
    """The lists write one park's name in different cases."""
    return " ".join(name.upper().split())


def _names(rows: list[dict], play_areas: list[dict]) -> dict[str, str]:
    """How the city writes each name when it is not all capitals."""
    written = [row["PMA_Name"] for row in rows]
    written += [area["properties"]["PROPNAME"] for area in play_areas]
    return {_key(name): name for name in written if name and not name.isupper()}


def display_name(key: str) -> str:
    """Write a name that the city gives only in capitals."""

    def word(match: re.Match) -> str:
        text = match[0]
        if re.fullmatch(r"[NS][EW]|[A-Z]|I{2,3}", text):
            return text
        if text in ("AND", "OF", "ON", "THE", "AT") and match.start() > 0:
            return text.lower()
        if text.startswith("MC") and len(text) > 3:
            return f"Mc{text[2:].capitalize()}"
        return text.capitalize()

    # Digits keep "12TH" together, and apostrophes "LEE'S".
    return re.sub(r"[A-Z0-9']+", word, key)


def _save_outlines(r: Refresh, features: list[dict], names: dict[str, str]) -> None:
    pieces = []
    seen = set()
    for feature in features:
        key = _key(feature["properties"]["NAME"])
        seen.add(key)
        if key not in LEFT_OUT:
            name = names.get(key) or display_name(key)
            pieces.append((name, json.dumps(feature["geometry"])))
    for name in sorted(LEFT_OUT - seen):
        print(f"No longer on the lists, so check for a new name: {name}")

    r.conn.execute("DELETE FROM park")
    r.conn.execute(
        f"""
        INSERT INTO park (name, acres, outline)
        SELECT name, ST_Area(outline) / {SQUARE_METERS_PER_ACRE}, outline
        FROM (
            -- 3 keeps areas, in case mending an outline leaves a stray line.
            SELECT name, ST_Multi(ST_CollectionExtract(ST_Union(ST_MakeValid(
                ST_Transform(ST_SetSRID(ST_GeomFromGeoJSON(shape), 4326), {METRIC})
            )), 3)) AS outline
            FROM unnest(%s::text[], %s::text[]) AS piece (name, shape)
            GROUP BY name
        ) AS joined
        """,
        [[name for name, _ in pieces], [shape for _, shape in pieces]],
    )
    r.conn.execute(
        "CREATE TEMP TABLE park_key ON COMMIT DROP AS"
        " SELECT key, name FROM unnest(%s::text[], %s::text[]) AS k (key, name)",
        [
            keys := sorted(seen - LEFT_OUT),
            [names.get(key) or display_name(key) for key in keys],
        ],
    )


def _save_features(r: Refresh, ours: list[dict], rows: list[dict]) -> None:
    """Match the features list to the outlines.

    Both give each row a management area, and one area can hold several parks. A
    row with the park's own name wins. Otherwise the area's rows are used,
    because the lists spell some names differently. Area 0 means none.
    """
    by_area = defaultdict(list)
    for row in rows:
        by_area[row["PMA"]].append(row)
    found: dict[str, set[str]] = defaultdict(set)
    for feature in ours:
        key, area = _key(feature["properties"]["NAME"]), feature["properties"]["PMA"]
        named = [row for row in by_area[area] if _key(row["NAME"]) == key]
        for row in named or (by_area[area] if area else []):
            found[key] |= {
                kind for column, kind in FEATURES.items() if row[column] == "Yes"
            }
    with r.conn.cursor() as cur:
        cur.executemany(
            "UPDATE park SET features = %s FROM park_key"
            " WHERE park.name = park_key.name AND key = %s",
            [(sorted(kinds), key) for key, kinds in found.items()],
        )


def _save_points(r: Refresh, ours: list[dict], points: list[dict], kind: str) -> None:
    """Give each play area or restroom to the nearest park in its management area.

    If it has no area, or we leave that park out, a park right beside it gets it.
    """
    by_area = defaultdict(set)
    for feature in ours:
        if area := feature["properties"]["PMA"]:
            by_area[str(area)].add(_key(feature["properties"]["NAME"]))
    for one in points:
        row = one["properties"]
        longitude, latitude = one["geometry"]["coordinates"]
        found = r.conn.execute(
            f"""
            WITH spot AS (
                SELECT ST_Transform(
                    ST_SetSRID(ST_MakePoint(%(longitude)s, %(latitude)s), 4326),
                    {METRIC}
                ) AS point
            )
            UPDATE park SET features = array_append(
                array_remove(features, %(kind)s), %(kind)s
            )
            WHERE name = (
                SELECT name FROM park JOIN park_key USING (name), spot
                WHERE key = ANY (%(keys)s)
                   OR ST_DWithin(outline, point, {BESIDE_METERS})
                ORDER BY key = ANY (%(keys)s) DESC, ST_Distance(outline, point), name
                LIMIT 1
            )
            """,
            {
                "kind": kind,
                "keys": sorted(by_area[row["PMAID"]]),
                "longitude": longitude,
                "latitude": latitude,
            },
        ).rowcount
        if not found:
            name = row.get("PROPNAME") or row.get("PARK")
            print(f"Not beside any park we count: {kind} at {name}")


if __name__ == "__main__":
    print(f"Saved {run()} parks and green spaces.")
