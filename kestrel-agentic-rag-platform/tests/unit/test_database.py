from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app


def ready(keys, **changes):
    settings = Settings(_env_file=None, internal_public_key=keys[1], **changes)
    with TestClient(create_app(settings)) as client:
        return client.get("/health/ready")


def test_nothing_connects_without_a_database_url(keys):
    assert ready(keys, database_url="").status_code == 200


def test_unreachable_database_is_reported_as_unavailable(keys):
    response = ready(keys, database_url="postgresql://u:secret@127.0.0.1:1/kestrel")
    assert response.status_code == 503
    assert response.json()["title"] == "Database unavailable"
