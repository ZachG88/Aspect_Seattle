"""Measure how a dataset's counts changed across Seattle.

Runs inside each dataset's refresh, so the ranges always match its figures.
"""

import sys
from collections import defaultdict
from statistics import quantiles

from api.changes import PERIOD_DAYS, RADIUS_MILES, relative_change
from api.comparison import METERS_PER_MILE, bounds, covered_periods
from ingest.addresses import SAMPLE_SIZE, sample_addresses
from ingest.refresh import Refresh

# With fewer than 1 in 10 of the addresses, only the busiest parts of the city
# would be left, which say little about Seattle.
MIN_SHARE = 0.1


def save_change_ranges(r: Refresh) -> None:
    """Replace the ranges for this dataset. Set its coverage dates first."""
    r.conn.execute("DELETE FROM change_range WHERE dataset_key = %s", [r.dataset_key])
    addresses = sample_addresses(r.conn, SAMPLE_SIZE)
    if not addresses:
        print(
            "Load the addresses first to compare with the rest of the city.",
            file=sys.stderr,
        )
        return

    periods = [
        (days, period)
        for days in PERIOD_DAYS
        for period in covered_periods(r.covers_from, r.covers_to, days)
    ]
    counts = _count(r, addresses, [bounds(r.dataset_key, p) for _, p in periods])
    for days in PERIOD_DAYS:
        # The period itself comes first, then the past ones.
        current, *past = [n for n, (d, _) in enumerate(periods) if d == days]
        changes = [
            change
            for address_id, _, _ in addresses
            if (
                change := relative_change(
                    counts[address_id][current],
                    [counts[address_id][n] for n in past],
                )
            )
            is not None
        ]
        if len(changes) < max(2, MIN_SHARE * len(addresses)):
            continue
        tenths = quantiles(changes, n=10, method="inclusive")
        r.conn.execute(
            """
            INSERT INTO change_range (dataset_key, days, low, middle, high, addresses)
            VALUES (%s, %s, %s, %s, %s, %s)
            """,
            [r.dataset_key, days, tenths[0], tenths[4], tenths[8], len(changes)],
        )


def _count(
    r: Refresh, addresses: list[tuple[str, float, float]], limits: list[dict]
) -> dict[str, dict[int, int]]:
    """Count records near each address in each period, by the period's position."""
    # A copy with one row per place and period. Measuring distances to every
    # record in the shared table takes minutes instead of seconds.
    r.conn.execute(
        """
        CREATE TEMP TABLE place ON COMMIT DROP AS
        SELECT location, (n - 1)::int AS n, count(*) AS records
        FROM source_record
        JOIN unnest(%s::timestamptz[], %s::timestamptz[])
            WITH ORDINALITY AS period (first_moment, end_moment, n)
          ON occurred_at >= first_moment AND occurred_at < end_moment
        WHERE dataset_key = %s AND location IS NOT NULL
        GROUP BY 1, 2
        """,
        [
            [limit["start"] for limit in limits],
            [limit["end"] for limit in limits],
            r.dataset_key,
        ],
    )
    r.conn.execute("CREATE INDEX ON place USING gist (location)")
    r.conn.execute("ANALYZE place")
    counts: dict[str, dict[int, int]] = defaultdict(lambda: defaultdict(int))
    ids, longitudes, latitudes = zip(*addresses, strict=True)
    for address_id, n, records in r.conn.execute(
        """
        SELECT address.id, place.n, sum(place.records)::int
        FROM unnest(%s::text[], %s::float8[], %s::float8[])
            AS address (id, longitude, latitude)
        JOIN place ON ST_DWithin(
            place.location,
            ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography,
            %s
        )
        GROUP BY 1, 2
        """,
        [
            list(ids),
            list(longitudes),
            list(latitudes),
            RADIUS_MILES * METERS_PER_MILE,
        ],
    ):
        counts[address_id][n] = records
    return counts
