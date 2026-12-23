"""Save a dataset refresh so that it either fully succeeds or changes nothing."""

from collections.abc import Iterable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

import psycopg
from psycopg.types.json import Jsonb

from db import connect


@dataclass(frozen=True)
class Record:
    source_id: str
    occurred_at: datetime | None = None
    longitude: float | None = None
    latitude: float | None = None
    attributes: dict[str, Any] = field(default_factory=dict)

    def __post_init__(self) -> None:
        if self.occurred_at is not None and self.occurred_at.tzinfo is None:
            raise ValueError(f"{self.source_id}: occurred_at needs a time zone")
        if (self.longitude is None) != (self.latitude is None):
            raise ValueError(f"{self.source_id}: only one coordinate given")


@dataclass
class Refresh:
    """A refresh in progress. Set the coverage dates before it ends."""

    conn: psycopg.Connection
    dataset_key: str
    run_id: int
    covers_from: datetime | None = None
    covers_to: datetime | None = None
    source_updated_at: datetime | None = None
    records_saved: int = 0

    def save(self, records: Iterable[Record]) -> None:
        """Insert new records and update ones already stored."""
        rows = [
            {
                "dataset_key": self.dataset_key,
                "source_id": r.source_id,
                "occurred_at": r.occurred_at,
                "longitude": r.longitude,
                "latitude": r.latitude,
                "attributes": Jsonb(r.attributes),
                "run_id": self.run_id,
            }
            for r in records
        ]
        with self.conn.cursor() as cur:
            # ST_MakePoint returns null when the coordinates are null.
            cur.executemany(
                """
                INSERT INTO source_record (
                    dataset_key, source_id, occurred_at, location, attributes,
                    first_seen_run_id, last_seen_run_id
                ) VALUES (
                    %(dataset_key)s, %(source_id)s, %(occurred_at)s,
                    ST_SetSRID(ST_MakePoint(
                        %(longitude)s::float8, %(latitude)s::float8
                    ), 4326)::geography,
                    %(attributes)s, %(run_id)s, %(run_id)s
                )
                ON CONFLICT (dataset_key, source_id) DO UPDATE SET
                    occurred_at = excluded.occurred_at,
                    location = excluded.location,
                    attributes = excluded.attributes,
                    last_seen_run_id = excluded.last_seen_run_id
                """,
                rows,
            )
        self.records_saved += len(rows)

    def delete_unseen(self) -> None:
        """Delete records this refresh did not save.

        Only for a refresh that reads the whole source: a record missing from it
        is one the publisher has withdrawn.
        """
        self.conn.execute(
            "DELETE FROM source_record WHERE dataset_key = %s"
            " AND last_seen_run_id <> %s",
            [self.dataset_key, self.run_id],
        )

    def count(self) -> int:
        """Count the records stored for this dataset."""
        return self.conn.execute(
            "SELECT count(*) FROM source_record WHERE dataset_key = %s",
            [self.dataset_key],
        ).fetchone()[0]


@contextmanager
def refresh(dataset_key: str, database_url: str | None = None) -> Iterator[Refresh]:
    """Run a refresh in one transaction.

    If the block raises, everything it saved is rolled back, the failure is
    recorded in ingest_run and the error is raised again.
    """
    with connect(database_url) as conn:
        run_id = conn.execute(
            "INSERT INTO ingest_run (dataset_key) VALUES (%s) RETURNING id",
            [dataset_key],
        ).fetchone()[0]
        try:
            with conn.transaction():
                run = Refresh(conn, dataset_key, run_id)
                yield run
                conn.execute(
                    """
                    UPDATE ingest_run SET
                        status = 'succeeded', finished_at = clock_timestamp(),
                        covers_from = %s, covers_to = %s,
                        source_updated_at = %s, records_saved = %s
                    WHERE id = %s
                    """,
                    [
                        run.covers_from,
                        run.covers_to,
                        run.source_updated_at,
                        run.records_saved,
                        run_id,
                    ],
                )
        except BaseException as error:
            conn.execute(
                """
                UPDATE ingest_run SET
                    status = 'failed', finished_at = clock_timestamp(), error = %s
                WHERE id = %s
                """,
                [f"{type(error).__name__}: {error}", run_id],
            )
            raise
