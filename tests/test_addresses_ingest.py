from datetime import UTC, datetime
from urllib.parse import parse_qs, urlparse

import pytest

from ingest import addresses
from ingest.addresses import DISTRICTS_URL, LIST_URL, run, to_record

# 2026-12-22 13:51:57 UTC, in the source's milliseconds.
UPDATED = 1797947517000


def feature(maf_id, address, x=0.5, y=0.5, zip_code="98101"):
    """A made-up address in the shape the city's service returns."""
    return {
        "attributes": {"MAF_ID": maf_id, "MAF_ADDRESS": address, "ZIP": zip_code},
        "geometry": {"x": x, "y": y},
    }


def district(west):
    """A made-up district: a square one degree wide."""
    ring = [[west, 0], [west + 1, 0], [west + 1, 1], [west, 1], [west, 0]]
    return {"geometry": {"type": "Polygon", "coordinates": [ring]}}


class Source:
    """Stands in for the city's service. The city is 7 wide and 1 tall."""

    def __init__(self, *rows, updates=(UPDATED, UPDATED), count=None, districts=7):
        self.rows = rows
        self.updates = iter(updates)
        self.count = len(rows) if count is None else count
        self.districts = [district(west) for west in range(districts)]

    def __call__(self, url):
        if url == f"{LIST_URL}?f=json":
            return {"editingInfo": {"dataLastEditDate": next(self.updates)}}
        if url.startswith(DISTRICTS_URL):
            return {"features": self.districts}
        query = {k: v[0] for k, v in parse_qs(urlparse(url).query).items()}
        assert query["outSR"] == "4326"
        if "returnCountOnly" in query:
            return {"count": self.count}
        start = int(query["resultOffset"])
        return {"features": self.rows[start : start + int(query["resultRecordCount"])]}


def stored(conn):
    return [
        address
        for (address,) in conn.execute(
            "SELECT attributes ->> 'address' FROM source_record"
            " WHERE dataset_key = 'addresses' ORDER BY source_id"
        )
    ]


def last_run(conn):
    return conn.execute(
        "SELECT status, records_saved, source_updated_at, covers_to, error"
        " FROM ingest_run ORDER BY id DESC LIMIT 1"
    ).fetchone()


def test_keeps_only_addresses_inside_the_city(conn, monkeypatch):
    monkeypatch.setattr(addresses, "PAGE_SIZE", 2)
    source = Source(
        feature(1, "1 TEST ST"),
        feature(2, "2 TEST ST", x=6.5),
        feature(3, "3 OUTSIDE ST", y=1.5),
    )
    assert run(source) == 2
    assert stored(conn) == ["1 TEST ST", "2 TEST ST"]
    updated = datetime(2026, 12, 22, 13, 51, 57, tzinfo=UTC)
    assert last_run(conn) == ("succeeded", 2, updated, updated, None)


def test_stores_only_the_address_its_number_and_zip():
    record = to_record(feature(1, "158B  22ND AVE ", x=-122.3, y=47.6))
    assert record.source_id == "1"
    assert (record.longitude, record.latitude) == (-122.3, 47.6)
    assert record.attributes == {
        "address": "158B 22ND AVE",
        "number": "158",
        "zip": "98101",
    }


def test_repeated_refresh_has_no_duplicates_and_drops_withdrawn_addresses(conn):
    first, second, third = (feature(i, f"{i} TEST ST") for i in (1, 2, 3))
    run(Source(first, second))
    run(Source(first, second))
    assert stored(conn) == ["1 TEST ST", "2 TEST ST"]
    run(Source(second, third))
    assert stored(conn) == ["2 TEST ST", "3 TEST ST"]


@pytest.mark.parametrize(
    ("source", "problem"),
    [
        (Source(), "no addresses"),
        (Source(feature(4, "4 TEST ST"), count=2), "expected 2 addresses but read 1"),
        (
            Source(feature(4, "4 TEST ST"), updates=(UPDATED, UPDATED + 1)),
            "changed while",
        ),
        (Source(feature(4, "4 TEST ST"), districts=6), "council districts"),
        (Source(feature(4, "4 TEST ST", y=9)), "only 0 addresses"),
        (Source(feature(4, "4 TEST ST")), "only 1 addresses"),
    ],
)
def test_bad_source_changes_nothing(conn, source, problem):
    kept = [f"{i} TEST ST" for i in (1, 2, 3)]
    run(Source(*(feature(i, a) for i, a in enumerate(kept, 1))))
    with pytest.raises(ValueError, match=problem):
        run(source)
    assert stored(conn) == kept
    status, *_, error = last_run(conn)
    assert status == "failed"
    assert problem in error


def test_an_error_sent_as_success_is_an_error(monkeypatch):
    class Reply:
        def __enter__(self):
            return self

        def __exit__(self, *_):
            pass

        def read(self):
            return b'{"error": {"code": 400, "message": "Invalid query"}}'

    monkeypatch.setattr(addresses, "urlopen", lambda url, timeout: Reply())
    with pytest.raises(ValueError, match="Invalid query"):
        addresses.fetch_json("https://example.org")
