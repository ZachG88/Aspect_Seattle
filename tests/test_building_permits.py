from datetime import UTC, datetime
from urllib.parse import parse_qs, urlparse

import pytest

from ingest import building_permits
from ingest.building_permits import METADATA_URL, run
from tests.test_neighborhoods import load_one_outline, stored_counts

# 2026-12-22 02:05:48 UTC, which is still 21 December in Seattle.
UPDATED = 1797905148

# Made-up permits using the source's real column names and formats.
FULL = {
    "permitnum": "TEST-1",
    "permitclass": "Multifamily",
    "permitclassmapped": "Residential",
    "permittypemapped": "Building",
    "permittypedesc": "New",
    "description": "Call Pat Example, 555-0100",
    "statuscurrent": "Completed",
    "originaladdress1": "1 TEST ST",
    "issueddate": "2026-07-01T00:00:00.000",
    "applieddate": "2026-01-15T00:00:00.000",
    "completeddate": "2026-12-01T00:00:00.000",
    "latitude": "47.60",
    "longitude": "-122.33",
    "link": {"url": "https://example.org/TEST-1"},
    "contractorcompanyname": "Pat Example",
}
WINTER = {
    "permitnum": "TEST-2",
    "issueddate": "2026-12-01T00:00:00.000",
    "latitude": "47.61",
    "longitude": "-122.34",
}
NOT_ISSUED = {"permitnum": "TEST-3", "statuscurrent": "Reviews In Process"}


class Source:
    """Stands in for the city's API, serving the columns each query selects."""

    def __init__(self, *rows, updates=(UPDATED, UPDATED), count=None):
        self.rows = rows
        self.updates = iter(updates)
        self.count = len(rows) if count is None else count

    def __call__(self, url):
        if url == METADATA_URL:
            return {"rowsUpdatedAt": next(self.updates)}
        query = {k: v[0] for k, v in parse_qs(urlparse(url).query).items()}
        if query["$select"] == "count(*) as n":
            return [{"n": str(self.count)}]
        columns = query["$select"].split(",")
        start = int(query["$offset"])
        page = sorted(self.rows, key=lambda row: row[query["$order"]])
        return [
            {k: v for k, v in row.items() if k in columns}
            for row in page[start : start + int(query["$limit"])]
        ]


def permits(conn):
    return conn.execute(
        "SELECT source_id, occurred_at, ST_X(location::geometry),"
        " ST_Y(location::geometry) FROM source_record ORDER BY 1"
    ).fetchall()


def status(conn):
    return conn.execute(
        "SELECT last_attempt_status, source_updated_at, covers_from, covers_to"
        " FROM dataset_status WHERE key = 'building_permits'"
    ).fetchone()


def test_saves_dates_as_pacific_and_keeps_gaps(conn, monkeypatch):
    monkeypatch.setattr(building_permits, "PAGE_SIZE", 2)
    assert run(Source(FULL, WINTER, NOT_ISSUED)) == 3
    # Midnight in Seattle is 07:00 UTC in July and 08:00 UTC in December.
    assert permits(conn) == [
        ("TEST-1", datetime(2026, 7, 1, 7, tzinfo=UTC), -122.33, 47.60),
        ("TEST-2", datetime(2026, 12, 1, 8, tzinfo=UTC), -122.34, 47.61),
        ("TEST-3", None, None, None),
    ]


def test_keeps_chosen_columns_and_never_personal_details(conn):
    run(Source(FULL))
    (attributes,) = conn.execute("SELECT attributes FROM source_record").fetchone()
    assert attributes == {
        "permitclass": "Multifamily",
        "permitclassmapped": "Residential",
        "permittypemapped": "Building",
        "permittypedesc": "New",
        "statuscurrent": "Completed",
        "originaladdress1": "1 TEST ST",
        "applieddate": "2026-01-15",
        "completeddate": "2026-12-01",
        "link": "https://example.org/TEST-1",
    }
    assert "contractorcompanyname" not in building_permits.COLUMNS
    assert "description" not in building_permits.COLUMNS


def test_coverage_ends_before_the_day_of_the_source_update(conn):
    run(Source(FULL))
    assert status(conn) == (
        "succeeded",
        datetime(2026, 12, 22, 2, 5, 48, tzinfo=UTC),
        datetime(2006, 1, 1, 8, tzinfo=UTC),
        datetime(2026, 12, 21, 8, tzinfo=UTC),
    )


def test_rerun_updates_and_drops_withdrawn_permits(conn):
    run(Source(FULL, WINTER))
    run(Source(FULL | {"issueddate": "2026-07-02T00:00:00.000"}))
    assert permits(conn) == [
        ("TEST-1", datetime(2026, 7, 2, 7, tzinfo=UTC), -122.33, 47.60)
    ]


def test_source_that_lost_most_permits_keeps_the_old_ones(conn):
    run(Source(FULL, WINTER, NOT_ISSUED))
    with pytest.raises(ValueError, match="shrank"):
        run(Source(FULL))
    assert len(permits(conn)) == 3


def test_other_datasets_are_left_alone(conn):
    conn.execute("INSERT INTO ingest_run (dataset_key) VALUES ('example')")
    conn.execute(
        "INSERT INTO source_record"
        " (dataset_key, source_id, first_seen_run_id, last_seen_run_id)"
        " VALUES ('example', 'keep', 1, 1)"
    )
    run(Source(WINTER))
    # Sorted here because databases order mixed-case text differently.
    assert sorted(row[0] for row in permits(conn)) == ["TEST-2", "keep"]


@pytest.mark.parametrize(
    "broken",
    [
        Source(),
        Source(WINTER, count=2),
        Source(WINTER, updates=(UPDATED, UPDATED + 1)),
    ],
    ids=["empty", "incomplete", "changed while reading"],
)
def test_unreliable_read_keeps_the_old_permits(conn, broken):
    run(Source(FULL))
    before = permits(conn)
    with pytest.raises(ValueError):
        run(broken)
    assert permits(conn) == before
    assert status(conn)[0] == "failed"


def test_shows_progress_after_every_page(conn, monkeypatch, capsys):
    monkeypatch.setattr(building_permits, "PAGE_SIZE", 2)
    run(Source(FULL, WINTER, NOT_ISSUED))
    assert capsys.readouterr().out.splitlines() == [
        "Read 2 of 3 permits.",
        "Read 3 of 3 permits.",
    ]


def test_a_refresh_replaces_the_citywide_ranges(conn):
    run(Source(FULL, WINTER, NOT_ISSUED))
    # Old ranges must not outlive the counts they were measured with.
    conn.execute("INSERT INTO change_range VALUES ('building_permits', 30, 0, 0, 0, 1)")
    run(Source(FULL, WINTER, NOT_ISSUED))
    assert conn.execute("SELECT count(*) FROM change_range").fetchone() == (0,)


def test_a_refresh_counts_permits_in_each_neighborhood(conn):
    load_one_outline(conn)

    def permit(number, group, kind=None):
        return WINTER | {
            "permitnum": number,
            "permittypemapped": group,
            "permittypedesc": kind,
        }

    run(
        Source(
            FULL,  # A new building in July, so only in the 365 days.
            WINTER,  # No type, so "other".
            permit("TEST-4", "Building", "Addition/Alteration"),
            permit("TEST-5", "Building", "Tenant Improvment"),
            permit("TEST-6", "Demolition"),
            NOT_ISSUED,
        )
    )
    winter = {"alteration": 2, "demolition": 1, "other": 1}
    assert stored_counts(conn, "building_permits", 30) == winter
    assert stored_counts(conn, "building_permits", 365) == winter | {"new_building": 1}
