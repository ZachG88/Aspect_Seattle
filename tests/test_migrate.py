from db import connect
from db.migrate import MIGRATIONS, migrate


def test_migrations_apply_once(empty_database_url):
    with connect(empty_database_url) as conn:
        assert migrate(conn) == sorted(p.name for p in MIGRATIONS.glob("*.sql"))
        assert migrate(conn) == []
