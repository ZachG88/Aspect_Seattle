import os
import uuid

import psycopg
import pytest
from psycopg import sql
from psycopg.conninfo import make_conninfo

from db import connect
from db.migrate import migrate


@pytest.fixture
def empty_database_url():
    """A temporary database with no tables, dropped afterwards."""
    server = os.environ.get("TEST_DATABASE_URL")
    if not server:
        pytest.fail("TEST_DATABASE_URL is not set. See .env.example.")
    name = f"aspect_test_{uuid.uuid4().hex}"
    with psycopg.connect(server, autocommit=True) as admin:
        admin.execute(
            sql.SQL("CREATE DATABASE {} TEMPLATE template0").format(
                sql.Identifier(name)
            )
        )
        try:
            yield make_conninfo(server, dbname=name)
        finally:
            admin.execute(
                sql.SQL("DROP DATABASE {} WITH (FORCE)").format(sql.Identifier(name))
            )


@pytest.fixture
def database_url(empty_database_url, monkeypatch):
    """A temporary migrated database holding one made-up dataset."""
    with connect(empty_database_url) as conn:
        migrate(conn)
        conn.execute(
            "INSERT INTO dataset (key, name, publisher, source_url) VALUES"
            " ('example', 'Example', 'Test publisher', 'https://example.org/data')"
        )
    monkeypatch.setenv("DATABASE_URL", empty_database_url)
    return empty_database_url


@pytest.fixture
def conn(database_url):
    with connect(database_url) as connection:
        yield connection
