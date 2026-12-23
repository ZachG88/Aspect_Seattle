"""Every expected total here can be counted by hand from CALLS.

The source was updated on Tuesday 22 December 2026 in Seattle, so the last full
week is Monday 14 to Sunday 20 December. The tests keep two weeks. West covers
longitudes 0 to 1 and East covers 1 to 2, both between latitudes 0 and 1.
"""

import json
from datetime import UTC, datetime
from urllib.parse import parse_qs, urlparse

import pytest

from ingest import fire_calls
from ingest.fire_calls import FIRE, MEDICAL, METADATA_URL, OTHER, TESTS, group, run
from ingest.refresh import Record, refresh

# 2026-12-23 02:20:50 UTC, which is still Tuesday 22 December in Seattle.
UPDATED = 1797992450
WEST, EAST, OUTSIDE = 0.5, 1.5, 9


def call(number, when, call_type, longitude=WEST):
    """A made-up call using the source's real column names and formats."""
    row = {
        "incident_number": f"SECRET-{number}",
        "address": f"{number} Secret St",
        "datetime": when,
        "type": call_type,
    }
    if longitude is not None:
        row |= {"latitude": "0.5", "longitude": str(longitude)}
    return row


CALLS = [
    # Week of 14 December, West: 3 medical, 1 fire, 1 other.
    call(1, "2026-12-14T00:00:00.000", "Aid Response"),
    call(2, "2026-12-16T12:00:00.000", "Medic Response- Overdose"),
    call(3, "2026-12-20T23:59:59.000", "Medic Response"),
    call(4, "2026-12-17T08:00:00.000", "Auto Fire Alarm"),
    call(5, "2026-12-17T09:00:00.000", "MVI - Motor Vehicle Incident"),
    # The same week, East: 1 medical.
    call(6, "2026-12-18T10:00:00.000", "Aid Response", EAST),
    # The same week, in no neighborhood: 1 medical and 1 fire.
    call(7, "2026-12-18T11:00:00.000", "Aid Response", OUTSIDE),
    call(8, "2026-12-18T12:00:00.000", "Rubbish Fire", None),
    # Week of 7 December, West: 1 medical.
    call(9, "2026-12-07T00:00:00.000", "Aid Response"),
    # Never counted: a test, the week in progress and an older week.
    call(10, "2026-12-18T13:00:00.000", "TEST - MIS TEST"),
    call(11, "2026-12-21T00:00:00.000", "Aid Response"),
    call(12, "2026-12-06T23:59:59.000", "Aid Response"),
]
TOTALS = {
    "2026-12-14 West": {"medical": 3, "fire": 1, "other": 1, "neighborhood": "West"},
    "2026-12-14 East": {"medical": 1, "fire": 0, "other": 0, "neighborhood": "East"},
    "2026-12-14": {"medical": 1, "fire": 1, "other": 0, "neighborhood": ""},
    "2026-12-07 West": {"medical": 1, "fire": 0, "other": 0, "neighborhood": "West"},
}


class Source:
    """Stands in for the city's API, serving the rows and columns asked for."""

    def __init__(self, *rows, counts=()):
        self.rows = rows
        self.counts = iter(counts)
        self.queries = []

    def __call__(self, url):
        if url == METADATA_URL:
            return {"rowsUpdatedAt": UPDATED}
        query = {k: v[0] for k, v in parse_qs(urlparse(url).query).items()}
        self.queries.append(query)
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


@pytest.fixture
def places(conn, monkeypatch):
    monkeypatch.setattr(fire_calls, "WEEKS", 2)
    conn.execute(
        "INSERT INTO dataset (key, name, publisher, source_url)"
        " VALUES ('neighborhoods', 'Areas', 'Test', 'https://example.org')"
    )
    with refresh("neighborhoods") as r:
        r.covers_from = r.covers_to = datetime(2026, 1, 1, tzinfo=UTC)
        for name, west in [("West", 0), ("East", 1)]:
            ring = [[west, 0], [west + 1, 0], [west + 1, 1], [west, 1], [west, 0]]
            boundary = {"type": "Polygon", "coordinates": [ring]}
            r.save([Record(name, attributes={"boundary": boundary})])


def stored(conn):
    return dict(
        conn.execute(
            "SELECT source_id, attributes FROM source_record"
            " WHERE dataset_key = 'fire_calls'"
        ).fetchall()
    )


def test_adds_calls_up_by_neighborhood_week_and_group(places, conn, monkeypatch):
    monkeypatch.setattr(fire_calls, "PAGE_SIZE", 2)  # Totals must span pages.
    assert run(Source(*CALLS)) == 9
    assert stored(conn) == TOTALS


def test_stores_nothing_about_a_single_call(places, conn):
    source = Source(*CALLS)
    run(source)
    columns = {column for q in source.queries for column in q["$select"].split(",")}
    assert columns == {"count(*) as n", "datetime", "type", "latitude", "longitude"}

    rows = conn.execute(
        "SELECT source_id, occurred_at, location, attributes FROM source_record"
        " WHERE dataset_key = 'fire_calls'"
    ).fetchall()
    assert all(location is None for _, _, location, _ in rows)
    # Midnight in Seattle on the two Mondays, not the time of any call.
    assert {when for _, when, _, _ in rows} == {
        datetime(2026, 12, 7, 8, tzinfo=UTC),
        datetime(2026, 12, 14, 8, tzinfo=UTC),
    }
    everything = json.dumps([[name, attributes] for name, _, _, attributes in rows])
    for detail in ["SECRET", "Secret St", "Overdose", "Aid Response", "0.5"]:
        assert detail not in everything


def test_covers_the_whole_weeks_it_read(places, conn):
    run(Source(*CALLS))
    row = conn.execute(
        "SELECT source_updated_at, covers_from, covers_to FROM dataset_status"
        " WHERE key = 'fire_calls'"
    ).fetchone()
    assert row == (
        datetime(2026, 12, 23, 2, 20, 50, tzinfo=UTC),
        datetime(2026, 12, 7, 8, tzinfo=UTC),
        datetime(2026, 12, 21, 8, tzinfo=UTC),
    )


def test_point_on_a_shared_border_counts_once(places, conn):
    border = call(13, "2026-12-15T00:00:00.000", "Aid Response", 1)
    assert run(Source(*CALLS, border)) == 10
    totals = stored(conn)
    assert totals["2026-12-14 East"]["medical"] == 2
    assert totals["2026-12-14 West"] == TOTALS["2026-12-14 West"]


def test_rerun_corrects_totals_without_duplicates(places, conn):
    run(Source(*CALLS))
    run(Source(*CALLS))
    assert stored(conn) == TOTALS
    without_east = [c for c in CALLS if c.get("longitude") != str(EAST)]
    run(Source(*without_east))
    assert stored(conn) == {k: v for k, v in TOTALS.items() if "East" not in k}


@pytest.mark.parametrize(
    ("broken", "problem"),
    [
        (Source(), "shrank to 0 calls"),
        (Source(*CALLS[:8]), "1 of 2 weeks have no calls"),
        (Source(*CALLS, counts=[11]), "changed while"),
        (Source(*CALLS, counts=[10, 11]), "changed while"),
        (Source(CALLS[0], CALLS[8]), "shrank to 2 calls"),
    ],
    ids=["empty", "missing week", "incomplete", "changed while reading", "shrank"],
)
def test_unreliable_read_keeps_the_old_totals(places, conn, broken, problem):
    run(Source(*CALLS))
    before = stored(conn)
    with pytest.raises(ValueError, match=problem):
        run(broken)
    assert stored(conn) == before


def test_first_load_cannot_be_empty(places, conn):
    with pytest.raises(ValueError, match="2 of 2 weeks have no calls"):
        run(Source())


def test_needs_the_neighborhoods_first(conn):
    with pytest.raises(ValueError, match="load the neighborhoods first"):
        run(Source(*CALLS))


def test_groups_do_not_overlap():
    groups = [MEDICAL, FIRE, OTHER, TESTS]
    assert len(set().union(*groups)) == sum(len(types) for types in groups)


def test_unknown_or_blank_type_is_other_and_reported(places, conn, capsys):
    assert group("Brand New Type") == group(None) == "other"
    run(Source(*CALLS, call(14, "2026-12-15T00:00:00.000", "Brand New Type")))
    assert stored(conn)["2026-12-14 West"]["other"] == 2
    assert "New call types, counted as other: Brand New Type" in capsys.readouterr().out


def test_shows_progress_after_every_page(places, monkeypatch, capsys):
    monkeypatch.setattr(fire_calls, "PAGE_SIZE", 6)
    run(Source(*CALLS))
    assert capsys.readouterr().out.splitlines() == [
        "Read 6 of 10 calls.",
        "Read 10 of 10 calls.",
    ]
