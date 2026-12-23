"""The sample is 11 addresses, 0.1 degrees of latitude (11 km) apart, so each
sees only its own records.
"""

import pytest

from ingest import change_ranges
from ingest.change_ranges import save_change_ranges
from ingest.refresh import Record, refresh
from tests.test_fire_calls_api import pacific


@pytest.fixture
def datasets(conn):
    for key in ("addresses", "fire_calls"):
        conn.execute(
            "INSERT INTO dataset (key, name, publisher, source_url) VALUES"
            " (%s, %s, 'Test', 'https://example.org')",
            [key, key],
        )
    return conn


def load_addresses(count):
    with refresh("addresses") as r:
        r.covers_from = r.covers_to = pacific("2026-12-22")
        r.save(
            Record(f"address-{n}", latitude=47.0 + n / 10, longitude=-122.33)
            for n in range(count)
        )


def load_calls(now, usual, offset=0.0):
    """now[n] calls near address n this December, and usual[n] in each past one.

    They are `offset` degrees of latitude north of the address.
    """
    with refresh("fire_calls") as r:
        r.covers_from, r.covers_to = pacific("2020-01-01"), pacific("2026-12-22")
        r.save(
            Record(
                f"{n}-{year}-{i}",
                occurred_at=pacific(f"{year}-12-01"),
                latitude=47.0 + n / 10 + offset,
                longitude=-122.33,
            )
            for n in range(len(now))
            for year in range(2021, 2027)
            for i in range(now[n] if year == 2026 else usual[n])
        )
        r.delete_unseen()
        save_change_ranges(r)


def ranges(conn):
    return conn.execute(
        "SELECT days, low, middle, high, addresses FROM change_range ORDER BY days"
    ).fetchall()


def test_range_leaves_out_one_address_in_ten_at_each_end(datasets):
    load_addresses(11)
    # 5, 6, ... 15 calls against a usual 10: from 50% fewer to 50% more. In order,
    # the 2nd of 11 is the low end (-40%), the 6th the middle, the 10th the high.
    load_calls(now=range(5, 16), usual=[10] * 11)
    found = ranges(datasets)
    assert [row[0] for row in found] == [30, 60, 90, 365]
    for row in found:
        assert row[1:4] == pytest.approx((-0.4, 0, 0.4))
        assert row[4] == 11


def test_addresses_with_a_small_usual_count_are_left_out(datasets):
    load_addresses(11)
    # The last has 9 in a usual year, so its jump to 90 does not count.
    load_calls(now=[10] * 10 + [90], usual=[10] * 10 + [9])
    assert ranges(datasets)[0] == (30, 0, 0, 0, 10)


def test_no_range_when_too_few_addresses_can_be_compared(datasets):
    load_addresses(21)
    load_calls(now=[20] * 2 + [0] * 19, usual=[10] * 2 + [0] * 19)
    # 2 of 21 is under 1 in 10.
    assert ranges(datasets) == []
    load_calls(now=[20] * 3 + [0] * 18, usual=[10] * 3 + [0] * 18)
    assert ranges(datasets)[0] == (30, 1, 1, 1, 3)


def test_measures_half_a_mile_around_each_address(datasets):
    load_addresses(11)
    # Half a mile is 804.7 m: 0.0070 degrees is 778 m and 0.0075 is 834 m.
    load_calls(now=[20] * 11, usual=[10] * 11, offset=0.0070)
    assert ranges(datasets)[0] == (30, 1, 1, 1, 11)
    load_calls(now=[20] * 11, usual=[10] * 11, offset=0.0075)
    assert ranges(datasets) == []


def test_a_refresh_replaces_the_ranges(datasets):
    load_addresses(11)
    load_calls(now=[10] * 11, usual=[10] * 11)
    load_calls(now=[20] * 11, usual=[10] * 11)
    assert len(ranges(datasets)) == 4
    assert ranges(datasets)[0] == (30, 1, 1, 1, 11)


def test_a_failed_refresh_keeps_the_old_ranges(datasets, monkeypatch):
    load_addresses(11)
    load_calls(now=[10] * 11, usual=[10] * 11)
    before = ranges(datasets)
    monkeypatch.setattr(change_ranges, "_count", lambda *_: 1 / 0)
    with pytest.raises(ZeroDivisionError):
        load_calls(now=[20] * 11, usual=[10] * 11)
    assert ranges(datasets) == before


def test_loads_without_addresses(datasets, capsys):
    load_calls(now=[10], usual=[10])
    assert ranges(datasets) == []
    assert "Load the addresses first" in capsys.readouterr().err
