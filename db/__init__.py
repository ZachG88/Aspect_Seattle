"""Database connection shared by ingestion and the API."""

import os

import psycopg


def database_url() -> str:
    url = os.environ.get("DATABASE_URL")
    if not url:
        raise RuntimeError("DATABASE_URL is not set. See .env.example.")
    return url


def connect(url: str | None = None) -> psycopg.Connection:
    """Open an autocommit connection; group writes with conn.transaction()."""
    return psycopg.connect(url or database_url(), autocommit=True, connect_timeout=10)
