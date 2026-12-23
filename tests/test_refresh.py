from datetime import UTC, datetime

import psycopg
import pytest

from ingest.refresh import Record, refresh

JAN_1 = datetime(2026, 1, 1, tzinfo=UTC)
FEB_1 = datetime(2026, 2, 1, tzinfo=UTC)
MAR_1 = datetime(2026, 3, 1, tzinfo=UTC)


def run(records, covers_to=FEB_1):
    with refresh("example") as r:
        r.covers_from, r.covers_to = JAN_1, covers_to
        r.save(records)


def stored(conn):
    return conn.execute(
        "SELECT source_id, attributes ->> 'state' FROM source_record ORDER BY 1"
    ).fetchall()


def status(conn):
    return conn.execute(
        "SELECT last_updated, covers_from, covers_to, last_attempt_status"
        " FROM dataset_status WHERE key = 'example'"
    ).fetchone()


def test_never_refreshed_dataset_has_no_last_update(conn):
    assert status(conn) == (None, None, None, None)


def test_rerun_updates_without_duplicates(conn):
    run([Record("a", attributes={"state": "open"}), Record("b")])
    run([Record("a", attributes={"state": "closed"}), Record("b"), Record("c")])

    assert stored(conn) == [("a", "closed"), ("b", None), ("c", None)]
    seen = conn.execute(
        "SELECT source_id, first_seen_run_id, last_seen_run_id"
        " FROM source_record ORDER BY 1"
    ).fetchall()
    assert seen == [("a", 1, 2), ("b", 1, 2), ("c", 2, 2)]


def test_failed_refresh_keeps_old_data_and_its_age(conn):
    run([Record("a", attributes={"state": "open"})])
    before = status(conn)

    with pytest.raises(ConnectionError), refresh("example") as r:
        r.covers_from, r.covers_to = JAN_1, MAR_1
        r.save([Record("a", attributes={"state": "closed"}), Record("b")])
        raise ConnectionError("source went away")

    assert stored(conn) == [("a", "open")]
    assert before[3] == "succeeded"
    assert status(conn) == (*before[:3], "failed")
    assert conn.execute(
        "SELECT error, records_saved FROM ingest_run ORDER BY id DESC LIMIT 1"
    ).fetchone() == ("ConnectionError: source went away", 0)


def test_later_success_replaces_status(conn):
    run([Record("a")])
    first = status(conn)
    run([Record("a")], covers_to=MAR_1)
    second = status(conn)

    assert second[0] > first[0]
    assert second[1:] == (JAN_1, MAR_1, "succeeded")


def test_refresh_without_coverage_dates_fails(conn):
    with pytest.raises(psycopg.errors.CheckViolation), refresh("example") as r:
        r.save([Record("a")])

    assert stored(conn) == []
    assert status(conn)[3] == "failed"


def test_missing_date_and_location_are_kept_as_null(conn):
    run([Record("a")])
    assert conn.execute(
        "SELECT occurred_at, location FROM source_record"
    ).fetchone() == (None, None)


def test_ambiguous_records_are_rejected():
    with pytest.raises(ValueError, match="time zone"):
        Record("a", occurred_at=datetime(2026, 1, 1))
    with pytest.raises(ValueError, match="one coordinate"):
        Record("a", longitude=-122.33)


def test_half_mile_search_uses_ground_distance(conn):
    """Half a mile is 804.67 m.

    By hand: near 47.6 N a degree of latitude is about 111,180 m and a degree
    of longitude about 75,190 m. So from (-122.33, 47.60):
      north_in   0.0070 deg lat = 778 m     north_out  0.0075 deg lat = 834 m
      east_in    0.0105 deg lon = 790 m     east_out   0.0110 deg lon = 827 m
    Swapped coordinates or distances in degrees would fail this.
    """
    run(
        [
            Record("north_in", longitude=-122.33, latitude=47.6070),
            Record("north_out", longitude=-122.33, latitude=47.6075),
            Record("east_in", longitude=-122.3195, latitude=47.60),
            Record("east_out", longitude=-122.3190, latitude=47.60),
            Record("unknown"),
        ]
    )
    found = conn.execute(
        "SELECT source_id FROM source_record WHERE ST_DWithin("
        " location, ST_SetSRID(ST_MakePoint(-122.33, 47.60), 4326)::geography,"
        " 804.672) ORDER BY 1"
    ).fetchall()
    assert found == [("east_in",), ("north_in",)]
