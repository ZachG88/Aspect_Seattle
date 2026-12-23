"""Apply the SQL files in db/migrations in order: python -m db.migrate

Never edit a migration that has been merged. Add a new numbered file instead.
"""

from pathlib import Path

import psycopg

from db import connect

MIGRATIONS = Path(__file__).parent / "migrations"


def migrate(conn: psycopg.Connection) -> list[str]:
    """Apply migrations not yet applied, all or none. Return their names."""
    applied = []
    with conn.transaction():
        # Two deploys migrating at once would otherwise race.
        conn.execute("SELECT pg_advisory_xact_lock(hashtext('schema_migration'))")
        conn.execute(
            "CREATE TABLE IF NOT EXISTS schema_migration ("
            " name text PRIMARY KEY,"
            " applied_at timestamptz NOT NULL DEFAULT now())"
        )
        done = {name for (name,) in conn.execute("SELECT name FROM schema_migration")}
        for path in sorted(MIGRATIONS.glob("*.sql")):
            if path.name in done:
                continue
            conn.execute(path.read_bytes())
            conn.execute("INSERT INTO schema_migration (name) VALUES (%s)", [path.name])
            applied.append(path.name)
    return applied


if __name__ == "__main__":
    with connect() as connection:
        names = migrate(connection)
    print("Applied: " + ", ".join(names) if names else "Already up to date.")
