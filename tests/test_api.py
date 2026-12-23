from fastapi.testclient import TestClient

from api.main import app

client = TestClient(app)


def test_health_ok_with_migrated_database(database_url):
    response = client.get("/v1/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_health_503_when_database_is_not_migrated(empty_database_url, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", empty_database_url)
    response = client.get("/v1/health")
    assert response.status_code == 503
    assert response.json() == {"detail": "Database unavailable"}
