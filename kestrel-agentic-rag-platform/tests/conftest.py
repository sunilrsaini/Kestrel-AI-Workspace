import time

import jwt
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app
from app.models.document import Document
from app.repositories.in_memory import InMemoryDocumentRepository


@pytest.fixture(scope="session")
def keys() -> tuple[str, str]:
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    private = key.private_bytes(
        serialization.Encoding.PEM,
        serialization.PrivateFormat.PKCS8,
        serialization.NoEncryption(),
    )
    public = key.public_key().public_bytes(
        serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo
    )
    return private.decode(), public.decode()


@pytest.fixture
def token(keys):
    def make(**changes) -> str:
        claims = {
            "tenant": "t1", "user_id": "u1", "role": "member", "permissions": ["chat:use"],
            "allowed_source_ids": ["open"], "run_id": "run-1",
            "aud": "kestrel-internal", "exp": int(time.time()) + 60,
        } | changes
        return jwt.encode(claims, keys[0], algorithm="RS256")

    return make


@pytest.fixture
def client(keys):
    repository = InMemoryDocumentRepository([
        Document("d1", "t1", "open", "Open policy", "rate limit policy"),
        Document("d2", "t1", "secret", "Secret policy", "rate limit secret"),
        Document("d3", "t2", "open", "Other tenant", "rate limit other"),
    ])
    settings = Settings(_env_file=None, internal_public_key=keys[1], llm_provider="echo")
    with TestClient(create_app(settings, repository)) as test_client:
        yield test_client
