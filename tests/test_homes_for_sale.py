"""Made-up counts of homes for sale. In 98101 they are the month's position in
the file, so January 2020 is 1. The city has 1,000 more."""

import csv
import io

import pytest
from fastapi.testclient import TestClient

from api.main import app
from ingest.homes_for_sale import CITY_URL, ZIPS_URL, run
from ingest.refresh import Record, refresh

client = TestClient(app)

MONTHS = [
    f"{year}-{month:02}-28" for year in range(2020, 2027) for month in range(1, 13)
]
MONTHS = MONTHS[: MONTHS.index("2026-11-28") + 1]
ZIPS = [f"981{n:02}" for n in range(1, 21)]


def file(rows, months=MONTHS):
    text = io.StringIO()
    writer = csv.writer(text)
    writer.writerow(["RegionID", "RegionName", "State", "City", *months])
    for name, state, counts, *city in rows:
        writer.writerow([1, name, state, *(city or ["Seattle"]), *counts])
    return text.getvalue().encode()


def zillow(city=None, zips=None, months=MONTHS):
    counts = [f"{n}.0" for n in range(1, len(MONTHS) + 1)]
    more = [f"{n + 1000}.0" for n in range(1, len(MONTHS) + 1)]
    files = {
        CITY_URL: file(
            city or [("Seattle", "WA", more), ("Seattle", "XX", counts)], MONTHS
        ),
        ZIPS_URL: file(
            zips
            or [
                *((z, "WA", counts) for z in ZIPS),
                ("97201", "OR", counts, "Portland"),
            ],
            months,
        ),
    }
    return files.__getitem__


@pytest.fixture
def addresses(conn):
    """One in 98101 at 47.60, and one in 98199 a tenth of a degree north."""
    conn.execute(
        "INSERT INTO dataset (key, name, publisher, source_url)"
        " VALUES ('addresses', 'Addresses', 'City', 'https://example.org')"
    )
    conn.commit()
    with refresh("addresses") as r:
        r.save(
            [
                Record("a", None, -122.33, 47.60, {"zip": "98101"}),
                Record("b", None, -122.33, 47.70, {"zip": "98199"}),
            ]
        )
        r.covers_from = r.covers_to = r.conn.execute("SELECT now()").fetchone()[0]


def get(latitude, longitude=-122.33):
    response = client.get(
        "/v1/homes-for-sale", params={"latitude": latitude, "longitude": longitude}
    )
    assert response.status_code == 200
    return response.json()


def counts(months):
    return [(month["year"], month["month"], month["homes"]) for month in months]


def test_stores_only_seattle(conn):
    assert run(zillow()) == 21 * len(MONTHS)
    areas = conn.execute(
        "SELECT DISTINCT attributes ->> 'area' FROM source_record ORDER BY 1"
    ).fetchall()
    assert [area for (area,) in areas] == [*ZIPS, "Seattle"]
    assert run(zillow()) == 21 * len(MONTHS)
    total = conn.execute("SELECT count(*) FROM source_record").fetchone()
    assert total == (21 * len(MONTHS),)


def test_gives_the_zip_code_and_city_in_the_same_month_of_past_years(addresses):
    run(zillow())
    data = get(47.601)
    # November 2026 is the 83rd month, and each year before is 12 earlier.
    assert data["zip"]["zip"] == "98101"
    assert counts(data["zip"]["months"]) == [
        (2026, 11, 83),
        (2025, 11, 71),
        (2024, 11, 59),
        (2023, 11, 47),
        (2022, 11, 35),
        (2021, 11, 23),
    ]
    assert counts(data["citywide"])[0] == (2026, 11, 1083)
    assert data["source"]["publisher"] == "Zillow"


def test_a_missing_count_is_null_and_not_zero(addresses):
    values = [str(n) for n in range(1, len(MONTHS) + 1)]
    gaps = [*values[:-1], ""]
    run(zillow(zips=[(z, "WA", gaps if z == "98101" else values) for z in ZIPS]))
    assert counts(get(47.60)["zip"]["months"])[:2] == [(2026, 11, None), (2025, 11, 71)]
    # A zip code Zillow does not have.
    assert {n for *_, n in counts(get(47.70)["zip"]["months"])} == {None}


def test_years_before_the_file_starts_are_left_out(addresses):
    first = MONTHS.index("2024-06-28")
    late = MONTHS[first:]
    values = [str(n) for n in range(len(late))]
    files = {
        CITY_URL: file([("Seattle", "WA", values)], late),
        ZIPS_URL: file([(z, "WA", values) for z in ZIPS], late),
    }
    run(files.__getitem__)
    assert [year for year, *_ in counts(get(47.60)["citywide"])] == [2026, 2025, 2024]


def test_december_is_the_last_month_when_the_file_ends_with_the_year(addresses):
    months = MONTHS[: MONTHS.index("2025-12-28") + 1]
    values = [str(n) for n in range(1, len(months) + 1)]
    files = {
        CITY_URL: file([("Seattle", "WA", values)], months),
        ZIPS_URL: file([(z, "WA", values) for z in ZIPS], months),
    }
    run(files.__getitem__)
    assert counts(get(47.60)["citywide"])[:2] == [(2025, 12, 72), (2024, 12, 60)]


def test_far_from_every_address_there_is_only_the_city(addresses):
    run(zillow())
    data = get(47.65)
    assert data["zip"] is None
    assert data["citywide"][0]["homes"] == 1083


@pytest.mark.parametrize(
    ("source", "error"),
    [
        (zillow(city=[("Tacoma", "WA", ["1"] * len(MONTHS))]), "expected one row"),
        (zillow(zips=[("98101", "WA", ["1"] * len(MONTHS))]), "only 1 Seattle zip"),
        (
            # Enough zip codes, but one of them is in the next city.
            zillow(
                zips=[
                    (z, "WA", ["1"] * len(MONTHS), "Shoreline" if n == 0 else "Seattle")
                    for n, z in enumerate(ZIPS)
                ]
            ),
            "only 19 Seattle zip",
        ),
        (zillow(months=[*MONTHS[:-1], "2026-12-28"]), "different months"),
        (zillow(zips=[("98101", "WA", ["1"] * len(MONTHS))] * 2), "twice"),
        ({CITY_URL: b"RegionName,State\n"}.__getitem__, "no months"),
    ],
)
def test_a_doubtful_file_changes_nothing(conn, source, error):
    run(zillow())
    with pytest.raises(ValueError, match=error):
        run(source)
    total = conn.execute("SELECT count(*) FROM source_record").fetchone()
    assert total == (21 * len(MONTHS),)


def test_says_when_they_are_not_loaded(conn):
    point = {"latitude": 47.6, "longitude": -122.3}
    response = client.get("/v1/homes-for-sale", params=point)
    assert response.status_code == 503
    assert response.json() == {"detail": "Homes for sale have not been loaded yet"}
