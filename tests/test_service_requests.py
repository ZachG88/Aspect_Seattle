from datetime import UTC, datetime
from urllib.parse import parse_qs, urlparse

import pytest

from ingest import service_requests
from ingest.service_requests import CURRENT_TYPES, METADATA_URL, WHERE, run

# 2026-12-22 16:14:07 UTC, which is 8:14 AM in Seattle.
UPDATED = 1797956047


def row(number, kind="Pothole", created="2026-12-01T09:30:00.000", **extra):
    """A made-up request using the source's real column names and formats."""
    return {
        "servicerequestnumber": number,
        "webintakeservicerequests": kind,
        "createddate": created,
        "methodreceivedname": "Find It Fix It Apps",
        "servicerequeststatusname": "Reported",
        "location": "1 TEST ST CALL PAT EXAMPLE 555-0100, SEATTLE, WA",
        "latitude": "47.60",
        "longitude": "-122.33",
    } | extra


# One recent request of each type, which every complete refresh has.
RECENT = [row(f"26-{i:08}", kind) for i, kind in enumerate(CURRENT_TYPES)]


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
        assert query["$where"] == WHERE
        if query["$select"] == "count(*) as n":
            return [{"n": str(self.count)}]
        columns = query["$select"].split(",")
        start = int(query["$offset"])
        page = sorted(self.rows, key=lambda row: row[query["$order"]])
        return [
            {k: v for k, v in row.items() if k in columns}
            for row in page[start : start + int(query["$limit"])]
        ]


def requests(conn):
    return conn.execute(
        "SELECT source_id, occurred_at, ST_X(location::geometry),"
        " ST_Y(location::geometry), attributes FROM source_record ORDER BY 1"
    ).fetchall()


def status(conn):
    return conn.execute(
        "SELECT last_attempt_status, source_updated_at, covers_from, covers_to"
        " FROM dataset_status WHERE key = 'service_requests'"
    ).fetchone()


def last_error(conn):
    return conn.execute(
        "SELECT error FROM ingest_run ORDER BY id DESC LIMIT 1"
    ).fetchone()[0]


def test_asks_only_for_public_requests_of_the_chosen_types_and_dates():
    assert WHERE == (
        "createddate >= '2021-11-01T00:00:00'"
        " AND webintakeservicerequests IN ("
        "'Abandoned Vehicle/72hr Parking Ordinance','Clogged Storm Drain',"
        "'Damaged Sidewalk','Graffiti','Illegal Dumping / Needles',"
        "'Overgrown Vegetation','Pothole','Street Sign Maintenance',"
        "'Streetlight Maintenance','Traffic Signal Maintenance',"
        "'Street Sign and Traffic Signal Maintenance')"
        " AND methodreceivedname NOT IN"
        " ('Mass Entry','PremierOne CSR Mobile Apps')"
    )


def test_saves_times_as_pacific_and_keeps_gaps(conn, monkeypatch):
    monkeypatch.setattr(service_requests, "PAGE_SIZE", 3)
    summer = row("22-00000001", created="2022-07-01T09:30:00.000")
    unplaced = row("22-00000002", created="2022-12-01T09:30:00.000")
    del unplaced["latitude"], unplaced["longitude"]
    assert run(Source(*RECENT, summer, unplaced)) == 12
    # 9:30 AM in Seattle is 16:30 UTC in July and 17:30 UTC in December.
    pothole = {"type": "Pothole"}
    assert requests(conn)[:2] == [
        (
            "22-00000001",
            datetime(2022, 7, 1, 16, 30, tzinfo=UTC),
            -122.33,
            47.60,
            pothole,
        ),
        ("22-00000002", datetime(2022, 12, 1, 17, 30, tzinfo=UTC), None, None, pothole),
    ]


def test_never_downloads_the_free_text_location(conn):
    run(Source(*RECENT))
    assert "location" not in service_requests.COLUMNS
    assert all(set(r[4]) == {"type"} for r in requests(conn))


def test_coverage_ends_before_the_day_of_the_source_update(conn):
    run(Source(*RECENT))
    assert status(conn) == (
        "succeeded",
        datetime(2026, 12, 22, 16, 14, 7, tzinfo=UTC),
        datetime(2021, 11, 1, 7, tzinfo=UTC),
        datetime(2026, 12, 22, 8, tzinfo=UTC),
    )


def test_rerun_updates_and_drops_withdrawn_requests(conn):
    run(Source(*RECENT, row("26-10000001"), row("26-10000002")))
    run(Source(*RECENT, row("26-10000001", kind="Graffiti")))
    stored = {r[0]: r[4]["type"] for r in requests(conn)}
    assert len(stored) == 11
    assert stored["26-10000001"] == "Graffiti"


@pytest.mark.parametrize(
    ("created", "accepted"),
    [("2026-11-22T00:00:00.000", True), ("2026-11-21T23:59:59.000", False)],
)
def test_a_type_silent_for_30_days_is_an_error(conn, created, accepted):
    """The 30 days before 22 December start on 22 November."""
    others = [r for r in RECENT if r["webintakeservicerequests"] != "Graffiti"]
    source = Source(*others, row("26-10000001", "Graffiti", created))
    if accepted:
        assert run(source) == 10
    else:
        with pytest.raises(ValueError, match="new name: Graffiti$"):
            run(source)
        assert requests(conn) == []
        assert "new name: Graffiti" in last_error(conn)


@pytest.mark.parametrize(
    ("broken", "problem"),
    [
        (Source(), "no requests"),
        (Source(*RECENT[:4]), "shrank"),
        (Source(*RECENT, count=11), "expected 11 requests but read 10"),
        (Source(*RECENT, updates=(UPDATED, UPDATED + 1)), "changed while"),
    ],
    ids=["empty", "shrunken", "incomplete", "changed while reading"],
)
def test_unreliable_read_keeps_the_old_requests(conn, broken, problem):
    run(Source(*RECENT))
    before = requests(conn)
    with pytest.raises(ValueError, match=problem):
        run(broken)
    assert requests(conn) == before
    assert status(conn)[0] == "failed"


def test_shows_progress_after_every_page(conn, monkeypatch, capsys):
    monkeypatch.setattr(service_requests, "PAGE_SIZE", 6)
    run(Source(*RECENT))
    assert capsys.readouterr().out.splitlines() == [
        "Read 6 of 10 requests.",
        "Read 10 of 10 requests.",
    ]
