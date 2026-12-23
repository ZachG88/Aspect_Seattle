"""Homes for sale in Seattle, from Zillow: python -m ingest.homes_for_sale

Zillow counts the homes listed for sale each month in the city and in each zip
code. Every refresh reads both files again and replaces everything.

Nobody has confirmed that Zillow's terms allow this site to show its counts. So
they must not go on a public site until that is settled. See docs/data-sources.md.
"""

import csv
import io
import re
from collections.abc import Callable
from datetime import datetime
from zoneinfo import ZoneInfo

from db import connect
from ingest.refresh import Record, refresh
from ingest.source import fetch_bytes

KEY = "homes_for_sale"
FILES = "https://files.zillowstatic.com/research/public_csvs/invt_fs"
# Houses and condos of every size, as counted, without smoothing.
CITY_URL = f"{FILES}/City_invt_fs_uc_sfrcondo_month.csv"
ZIPS_URL = f"{FILES}/Zip_invt_fs_uc_sfrcondo_month.csv"
CITY = "Seattle"
# Every zip code in Seattle starts with this. A third of them are in the next
# cities, says Zillow, but some of those hold Seattle addresses too. Only the zip
# codes that Seattle addresses use are ever shown.
ZIP_START = "981"
# Zillow's file put 22 of them in Seattle when this was written.
FEWEST_ZIPS = 20

PACIFIC = ZoneInfo("America/Los_Angeles")


def run(download: Callable[[str], bytes] = fetch_bytes) -> int:
    """Refresh the counts and return how many are stored."""
    with connect() as conn:
        conn.execute(
            """
            INSERT INTO dataset (key, name, publisher, source_url, attribution)
            VALUES (%s, 'For-Sale Inventory', 'Zillow',
                    'https://www.zillow.com/research/data/',
                    'Data provided by Zillow')
            ON CONFLICT (key) DO UPDATE SET
                name = excluded.name,
                publisher = excluded.publisher,
                source_url = excluded.source_url,
                attribution = excluded.attribution
            """,
            [KEY],
        )

    with refresh(KEY) as r:
        city, months = _read(
            download(CITY_URL),
            lambda row: row["RegionName"] == CITY and row["State"] == "WA",
        )
        if len(city) != 1:
            raise ValueError(f"expected one row for {CITY} but read {len(city)}")
        content = download(ZIPS_URL)
        zips, zip_months = _read(
            content, lambda row: row["RegionName"].startswith(ZIP_START)
        )
        in_city, _ = _read(
            content, lambda row: row["City"] == CITY and row["State"] == "WA"
        )
        if len(in_city) < FEWEST_ZIPS:
            raise ValueError(f"read only {len(in_city)} Seattle zip codes")
        if months != zip_months:
            raise ValueError("the city and zip code files cover different months")

        r.save(
            Record(
                source_id=f"{area} {month:%Y-%m}",
                occurred_at=month,
                attributes={"area": area, "homes": homes},
            )
            for area, counts in (city | zips).items()
            for month, homes in counts.items()
        )
        r.delete_unseen()
        r.covers_from, r.covers_to = min(months), _next(max(months))
        saved = r.records_saved
    return saved


def _read(
    content: bytes, wanted: Callable[[dict[str, str]], bool]
) -> tuple[dict[str, dict[datetime, int]], set[datetime]]:
    """The monthly counts of each wanted area, and every month in the file."""
    rows = csv.DictReader(io.StringIO(content.decode("utf-8-sig"), newline=""))
    # Each month is a column named for its last day.
    columns = {
        name: datetime(int(name[:4]), int(name[5:7]), 1, tzinfo=PACIFIC)
        for name in rows.fieldnames or []
        if re.fullmatch(r"\d{4}-\d\d-\d\d", name)
    }
    if not columns:
        raise ValueError("the file has no months")
    found = {}
    for row in rows:
        if wanted(row):
            if row["RegionName"] in found:
                raise ValueError(f"{row['RegionName']} is in the file twice")
            # A blank means Zillow gives no count, which is not zero.
            found[row["RegionName"]] = {
                month: int(float(row[name]))
                for name, month in columns.items()
                if row[name]
            }
    return found, set(columns.values())


def _next(month: datetime) -> datetime:
    years, index = divmod(month.month, 12)
    return month.replace(year=month.year + years, month=index + 1)


if __name__ == "__main__":
    print(f"Saved {run()} monthly counts of homes for sale.")
