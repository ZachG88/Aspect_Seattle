"""Places to visit: python -m ingest.attractions

Three are lists the city keeps. Museums and sights are our own list, because no
free source is reliable enough: attractions.csv, whose rows were each checked by
hand. docs/data-sources.md says what belongs in it. Every load replaces a whole
list, and one that fails does not stop the others.
"""

import csv
import re
import sys
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any
from urllib.parse import urlencode

from api.comparison import PACIFIC
from db import connect
from ingest.refresh import Record, Refresh, refresh
from ingest.source import Fetch, fetch_json

SERVICES = "https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services"
PORTAL = "https://data-seattlecitygis.opendata.arcgis.com/datasets"
CHECKED_LIST = Path(__file__).with_name("attractions.csv")


@dataclass(frozen=True)
class CityList:
    name: str
    publisher: str
    service: str
    item: str
    fields: str
    to_record: Callable[[dict[str, Any]], Record | None]

    @property
    def layer(self) -> str:
        return f"{SERVICES}/{self.service}/FeatureServer/0"


def _text(value: str | None) -> str | None:
    """Without extra spaces. The city writes a missing value as one space."""
    return " ".join((value or "").split()) or None


def _record(feature: dict[str, Any], **attributes: str | None) -> Record:
    row, point = feature["attributes"], feature["geometry"]
    return Record(
        source_id=str(row["OBJECTID"]),
        longitude=point["x"],
        latitude=point["y"],
        attributes=attributes,
    )


def viewpoint(feature: dict[str, Any]) -> Record:
    row = feature["attributes"]
    return _record(
        feature,
        name=_text(row["NAME"]),
        address=_text(row["ADDRESS"]),
        website=None,
        open=None,
    )


def library(feature: dict[str, Any]) -> Record | None:
    """None for Mobile Services, which is not a place to visit."""
    row = feature["attributes"]
    if _text(row["SPECIAL"]):
        return None
    name = re.sub(r"[A-Z]+", lambda word: word[0].capitalize(), _text(row["NAME"]))
    return _record(
        feature,
        name=f"{name.replace('Newholly', 'NewHolly')} Library",
        address=_text(row["ADDRESS"]),
        website=_website(row["WEBSITE"]),
        open=None,
    )


def farmers_market(feature: dict[str, Any]) -> Record:
    row = feature["attributes"]
    return _record(
        feature,
        name=_text(row["NAME"]),
        address=_text(row["LOCATION"]),
        website=_website(row["WEBSITE"]),
        open=_market_days(_text(row["ACTIVEDAY"]), _text(row["MONTHS"])),
    )


def _market_days(days: str | None, months: str | None) -> str | None:
    """Each day with its own months, as in "Sunday (Year Round)".

    A market open on two days lists two sets of months in the same order.
    """
    if not days or not months:
        return days or months
    each_day, each_months = days.split(", "), months.split(", ")
    if len(each_day) != len(each_months):
        return f"{days} ({months})"
    return ", ".join(
        f"{day} ({season})" for day, season in zip(each_day, each_months, strict=True)
    )


def _website(value: str | None) -> str | None:
    """Only a web address, because the site links to it."""
    url = _text(value)
    return url if url and re.match(r"https?://\S+$", url) else None


CITY_LISTS = {
    "viewpoints": CityList(
        name="Viewpoints",
        publisher="Seattle Parks and Recreation",
        service="Viewpoints",
        item="c6f8216d1747442b8c14d687b56b6e60",
        fields="OBJECTID,NAME,ADDRESS",
        to_record=viewpoint,
    ),
    "libraries": CityList(
        name="Seattle Public Libraries",
        publisher="City of Seattle",
        service="Seattle_Public_Library",
        item="1f1acee596164245968375e9a456e07c",
        fields="OBJECTID,NAME,ADDRESS,SPECIAL,WEBSITE",
        to_record=library,
    ),
    "farmers_markets": CityList(
        name="Farmers Market",
        publisher="City of Seattle",
        service="Farmers_Market",
        item="e84d213c7e104a8b8a46b28b36b2cd53",
        fields="OBJECTID,NAME,LOCATION,ACTIVEDAY,MONTHS,WEBSITE",
        to_record=farmers_market,
    ),
}
SIGHTS = "museums_and_sights"


def run(fetch: Fetch = fetch_json) -> dict[str, int]:
    """Refresh every list and return how many places each has."""
    saved: dict[str, int] = {}
    errors: list[Exception] = []
    for key in (SIGHTS, *CITY_LISTS):
        try:
            saved[key] = (
                load_checked_list() if key == SIGHTS else load_city_list(key, fetch)
            )
        except Exception as error:
            print(f"Could not load {key}: {error}", file=sys.stderr)
            errors.append(error)
    if errors:
        raise ExceptionGroup("some lists were not loaded", errors)
    return saved


def load_checked_list(path: Path = CHECKED_LIST) -> int:
    _describe(
        SIGHTS,
        "Museums and sights checked by hand",
        "Aspect Seattle",
        "https://github.com/ZachG88/Aspect_Seattle/blob/dev/ingest/attractions.csv",
    )
    with refresh(SIGHTS) as r:
        with path.open(newline="", encoding="utf-8") as file:
            rows = list(csv.DictReader(file))
        # The oldest check, so that no row looks fresher than it is.
        oldest = min(date.fromisoformat(row["checked"]) for row in rows)
        _save(
            r,
            [
                Record(
                    source_id=row["name"],
                    longitude=float(row["longitude"]),
                    latitude=float(row["latitude"]),
                    attributes={
                        "name": row["name"],
                        "address": row["address"],
                        "website": row["website"],
                        "open": row["open"] or None,
                    },
                )
                for row in rows
            ],
            datetime(oldest.year, oldest.month, oldest.day, tzinfo=PACIFIC),
        )
    return r.records_saved


def load_city_list(key: str, fetch: Fetch) -> int:
    source = CITY_LISTS[key]
    _describe(key, source.name, source.publisher, f"{PORTAL}/{source.item}")
    with refresh(key) as r:
        updated = _last_edit(fetch, source)
        query = {
            "where": "1=1",
            "outFields": source.fields,
            "orderByFields": "OBJECTID",
            "outSR": 4326,
            "f": "json",
        }
        reply = fetch(f"{source.layer}/query?{urlencode(query)}")
        if reply.get("exceededTransferLimit"):
            raise ValueError("the source did not return its whole list")
        if _last_edit(fetch, source) != updated:
            raise ValueError("the source changed while it was being read")
        records = [source.to_record(feature) for feature in reply["features"]]
        _save(
            r,
            [record for record in records if record],
            datetime.fromtimestamp(updated / 1000, UTC),
        )
    return r.records_saved


def _save(r: Refresh, records: list[Record], as_of: datetime) -> None:
    """Replace the stored list, unless the new one looks broken."""
    before = r.count()
    if not records or len(records) < before / 2:
        raise ValueError(f"only {len(records)} places, against {before} before")
    if any(not record.attributes["name"] for record in records):
        raise ValueError("a place has no name")
    r.save(records)
    r.delete_unseen()
    if r.count() != len(records):
        raise ValueError("two places share an ID")
    # A list shows places as they were at one moment.
    r.source_updated_at = r.covers_from = r.covers_to = as_of


def _describe(key: str, name: str, publisher: str, url: str) -> None:
    with connect() as conn:
        conn.execute(
            """
            INSERT INTO dataset (key, name, publisher, source_url)
            VALUES (%s, %s, %s, %s)
            ON CONFLICT (key) DO UPDATE SET
                name = excluded.name,
                publisher = excluded.publisher,
                source_url = excluded.source_url
            """,
            [key, name, publisher, url],
        )


def _last_edit(fetch: Fetch, source: CityList) -> int:
    return fetch(f"{source.layer}?f=json")["editingInfo"]["dataLastEditDate"]


if __name__ == "__main__":
    for key, places in run().items():
        print(f"Saved {places} {key.replace('_', ' ')}.")
