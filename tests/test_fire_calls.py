from datetime import UTC, datetime, timedelta
from urllib.parse import parse_qs, urlparse

import pytest

from ingest import fire_calls, neighborhoods
from ingest.fire_calls import (
    FIRE,
    MEDICAL,
    METADATA_URL,
    OTHER,
    TESTS,
    YEARS,
    group,
    run,
)
from tests.test_neighborhoods import load_one_outline, stored_counts

# 2026-01-03 02:00 UTC, which is still Friday 2 January in Seattle. With YEARS
# set to 0, a refresh reads one day: 1 January.
UPDATED = 1767405600


def call(number, when, call_type="Aid Response", **extra):
    """A made-up call using the source's real column names and formats."""
    return {
        "incident_number": number,
        "datetime": when,
        "type": call_type,
        "address": "1 Secret St",
        "latitude": "47.60",
        "longitude": "-122.33",
    } | extra


MEDIC = call("F1", "2026-01-01T00:00:00.000", "Medic Response- Overdose")
ALARM = call("F2", "2026-01-01T12:30:00.000", "Auto Fire Alarm")
NO_POINT = {
    "incident_number": "F3",
    "datetime": "2026-01-01T23:59:59.000",
    "type": "MVI - Motor Vehicle Incident",
}
TEST = call("F4", "2026-01-01T13:00:00.000", "TEST - MIS TEST")
TODAY = call("F5", "2026-01-02T00:00:00.000")
LAST_YEAR = call("F6", "2025-12-31T23:59:59.000")


class Source:
    """Stands in for the city's API, serving the rows and columns asked for."""

    def __init__(self, *rows, counts=(), updated=UPDATED):
        self.rows = rows
        self.updated = updated
        self.counts = iter(counts)

    def __call__(self, url):
        if url == METADATA_URL:
            return {"rowsUpdatedAt": self.updated}
        query = {k: v[0] for k, v in parse_qs(urlparse(url).query).items()}
        _, _, start, _, _, _, end = query["$where"].split()
        rows = [
            row
            for row in self.rows
            if start.strip("'") <= row["datetime"] < end.strip("'")
        ]
        if query["$select"] == "count(*) as n":
            return [{"n": str(next(self.counts, len(rows)))}]
        rows.sort(key=lambda row: row[query["$order"]])
        offset = int(query["$offset"])
        columns = query["$select"].split(",")
        return [
            {k: v for k, v in row.items() if k in columns}
            for row in rows[offset : offset + int(query["$limit"])]
        ]


@pytest.fixture(autouse=True)
def one_day(monkeypatch):
    monkeypatch.setattr(fire_calls, "YEARS", 0)


def stored(conn):
    return conn.execute(
        "SELECT source_id, occurred_at, ST_X(location::geometry),"
        " ST_Y(location::geometry), attributes FROM source_record"
        " WHERE dataset_key = 'fire_calls' ORDER BY source_id"
    ).fetchall()


def test_saves_finished_days_without_address_or_exact_type(conn, monkeypatch):
    monkeypatch.setattr(fire_calls, "PAGE_SIZE", 2)
    assert run(Source(MEDIC, ALARM, NO_POINT, TEST, TODAY, LAST_YEAR)) == 3
    # Seattle is 8 hours behind UTC in January.
    assert stored(conn) == [
        (
            "F1",
            datetime(2026, 1, 1, 8, tzinfo=UTC),
            -122.33,
            47.60,
            {"group": "medical"},
        ),
        (
            "F2",
            datetime(2026, 1, 1, 20, 30, tzinfo=UTC),
            -122.33,
            47.60,
            {"group": "fire"},
        ),
        (
            "F3",
            datetime(2026, 1, 2, 7, 59, 59, tzinfo=UTC),
            None,
            None,
            {"group": "other"},
        ),
    ]


def test_never_asks_for_the_address():
    assert fire_calls.COLUMNS == "incident_number,datetime,type,latitude,longitude"


def test_covers_the_days_it_read(conn):
    run(Source(MEDIC))
    row = conn.execute(
        "SELECT source_updated_at, covers_from, covers_to FROM dataset_status"
        " WHERE key = 'fire_calls'"
    ).fetchone()
    assert row == (
        datetime(2026, 1, 3, 2, tzinfo=UTC),
        datetime(2026, 1, 1, 8, tzinfo=UTC),
        datetime(2026, 1, 2, 8, tzinfo=UTC),
    )


def test_rerun_updates_and_drops_withdrawn_calls(conn):
    run(Source(MEDIC, ALARM))
    run(Source(MEDIC | {"type": "Rubbish Fire"}))
    assert [(row[0], row[4]) for row in stored(conn)] == [("F1", {"group": "fire"})]


@pytest.mark.parametrize(
    ("broken", "problem"),
    [
        (Source(), "shrank to 0 calls"),
        (Source(MEDIC), "shrank to 1 calls"),
        (Source(MEDIC, ALARM, counts=[3, 3]), "expected 3 calls but read 2"),
        (Source(MEDIC, ALARM, counts=[2, 3]), "changed while"),
    ],
    ids=["empty", "shrank", "incomplete", "changed while reading"],
)
def test_unreliable_read_keeps_the_old_calls(conn, broken, problem):
    run(Source(MEDIC, ALARM, NO_POINT))
    before = stored(conn)
    with pytest.raises(ValueError, match=problem):
        run(broken)
    assert stored(conn) == before


def test_day_without_calls_is_an_error(conn, monkeypatch):
    with pytest.raises(ValueError, match="1 days have no calls"):
        run(Source())
    monkeypatch.setattr(fire_calls, "YEARS", 1)  # Adds all 365 days of 2025.
    with pytest.raises(ValueError, match="364 days have no calls"):
        run(Source(MEDIC, LAST_YEAR))


def test_groups_do_not_overlap():
    groups = [MEDICAL, FIRE, OTHER, TESTS]
    assert len(set().union(*groups)) == sum(len(types) for types in groups)


@pytest.mark.parametrize(
    ("call_type", "expected"),
    [
        ("Aid Response", "medical"),
        ("Medic Response", "medical"),
        ("Low Acuity Response", "medical"),
        ("Medic Response- Overdose", "medical"),
        ("Auto Fire Alarm", "fire"),
        ("Illegal Burn", "fire"),
        ("Rubbish Fire", "fire"),
        ("MVI - Motor Vehicle Incident", "other"),
        ("Rescue Elevator", "other"),
        ("1RED 1 Unit", "other"),
        # The kind of incident wins over who is sent.
        ("MVI Medic", "other"),
        ("Scenes Of Violence Aid", "other"),
    ],
)
def test_common_types_are_in_the_approved_groups(call_type, expected):
    assert group(call_type) == expected


def test_keeps_enough_years_to_compare_a_year_with_the_five_before():
    assert YEARS == 6  # Read when this file loads, before any test changes it.


def test_rare_new_or_blank_type_is_other_and_reported(conn, monkeypatch, capsys):
    monkeypatch.setattr(fire_calls, "NEW_TYPE_LIMIT", 0.5)
    new = call("F7", "2026-01-01T10:00:00.000", "Brand New Type")
    blank = {"incident_number": "F8", "datetime": "2026-01-01T11:00:00.000"}
    run(Source(MEDIC, ALARM, new, blank))  # Exactly half are new.
    groups = {row[0]: row[4]["group"] for row in stored(conn)}
    assert groups == {"F1": "medical", "F2": "fire", "F7": "other", "F8": "other"}
    assert (
        "New call types, counted as other: (blank), Brand New Type"
        in capsys.readouterr().out
    )


def test_renamed_common_type_stops_the_load(conn):
    run(Source(MEDIC, ALARM))
    before = stored(conn)
    renamed = MEDIC | {"type": "Medic Response (new)"}
    with pytest.raises(ValueError, match=r"new types.*Medic Response \(new\)"):
        run(Source(renamed, ALARM))
    assert stored(conn) == before


def test_new_type_from_long_ago_does_not_stop_the_load(conn, monkeypatch):
    # The 30 days before 2 January start on 3 December.
    monkeypatch.setattr(fire_calls, "YEARS", 1)
    days = [datetime(2025, 1, 1) + timedelta(days=n) for n in range(366)]
    calls = [
        call(f"D{n}", f"{day:%Y-%m-%d}T09:00:00.000") for n, day in enumerate(days)
    ]
    old = call("OLD", "2025-12-02T23:59:59.000", "Brand New Type")
    recent = call("RECENT", "2025-12-03T00:00:00.000", "Brand New Type")
    assert run(Source(*calls, old)) == 367
    with pytest.raises(ValueError, match="new types"):
        run(Source(*calls, recent))


def test_day_that_just_ended_waits_for_late_calls(conn):
    # 59 minutes and then one hour after midnight on 2 January in Seattle.
    midnight = 1767340800
    assert run(Source(MEDIC, updated=midnight + 59 * 60)) == 0
    assert run(Source(MEDIC, updated=midnight + 60 * 60)) == 1


def test_shows_progress_after_every_page(conn, monkeypatch, capsys):
    monkeypatch.setattr(fire_calls, "PAGE_SIZE", 2)
    run(Source(MEDIC, ALARM, NO_POINT))
    assert capsys.readouterr().out.splitlines() == [
        "Read 2 of 3 calls.",
        "Read 3 of 3 calls.",
    ]


def test_a_refresh_replaces_the_citywide_ranges(conn):
    run(Source(MEDIC, ALARM, NO_POINT))
    # Old ranges must not outlive the counts they were measured with.
    conn.execute("INSERT INTO change_range VALUES ('fire_calls', 30, 0, 0, 0, 1)")
    run(Source(MEDIC, ALARM, NO_POINT))
    assert conn.execute("SELECT count(*) FROM change_range").fetchone() == (0,)


def test_a_refresh_counts_calls_in_each_neighborhood(conn, monkeypatch):
    load_one_outline(conn)
    # These tests cover one day, so the usual periods would not be complete.
    monkeypatch.setattr(neighborhoods, "PERIOD_DAYS", (1,))
    run(Source(MEDIC, ALARM, call("F7", "2026-01-01T01:00:00.000"), NO_POINT))
    assert stored_counts(conn, "fire_calls", 1) == {"medical": 2, "fire": 1}
