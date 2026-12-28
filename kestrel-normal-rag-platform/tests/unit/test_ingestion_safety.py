import json
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from app.connectors.base import ConnectorConfig, ConnectorFile
from app.connectors.registry import ConnectorRegistry
from app.core.config import Settings
from app.core.exceptions import ConfigurationError, VectorStoreError
from app.ingestion.chunking.chunker import DocumentChunk
from app.ingestion.parsing.router import DocumentParser, UnsupportedFileType
from app.ingestion.pipeline import IngestionPipeline
from app.llm.embeddings import BaseEmbeddingClient
from app.llm.providers.openai_compatible import chat_limits
from app.main import create_app
from app.repositories.base import VectorStore
from app.repositories.elasticsearch import ElasticsearchDocumentRepository


class Embeddings(BaseEmbeddingClient):
    provider_name = "fake"
    max_input_tokens = 2048
    dimensions = 2

    async def embed_texts(self, texts):
        return [[1.0, 0.0] for _ in texts]


class Store(VectorStore):
    store_name = "memory"

    def __init__(self):
        self.chunks: dict[str, DocumentChunk] = {}

    async def upsert_chunks(self, chunks, embeddings):
        self.chunks.update({c.chunk_id: c for c in chunks})
        return len(chunks)

    async def delete_stale(self, *, tenant, source_id, document_id, keep_ids):
        for key, c in list(self.chunks.items()):
            if (c.tenant, c.source_id, c.document_id) == (tenant, source_id, document_id):
                if key not in keep_ids:
                    del self.chunks[key]

    async def list_document_ids(self, *, tenant, source_id):
        return {c.document_id for c in self.chunks.values() if c.source_id == source_id}

    async def search(self, **_):
        return []

    def text(self):
        return " ".join(c.content for c in self.chunks.values())


@pytest.mark.anyio
async def test_reingestion_replaces_changed_and_removes_deleted_files(tmp_path: Path):
    (tmp_path / "a.md").write_text("old rule", encoding="utf-8")
    (tmp_path / "b.md").write_text("to be deleted", encoding="utf-8")
    (tmp_path / ".env").write_text("SECRET=1", encoding="utf-8")
    store = Store()
    config = ConnectorConfig("s", "local", "t", settings={"root_path": str(tmp_path)},
                             sync_deletions=True)
    async with httpx.AsyncClient() as http:
        pipeline = IngestionPipeline(
            settings=Settings(_env_file=None), connectors=ConnectorRegistry(http),
            parser=DocumentParser(), embeddings=Embeddings(), repository=store,
        )
        await pipeline.run([config])
        assert "SECRET" not in store.text()

        (tmp_path / "a.md").write_text("new rule", encoding="utf-8")
        (tmp_path / "b.md").unlink()
        report = await pipeline.run([config])

    assert "new rule" in store.text()
    assert "old rule" not in store.text() and "deleted" not in store.text()
    assert report.documents_removed == 1


@pytest.mark.anyio
async def test_download_links_cannot_reach_other_hosts_or_exceed_the_size_limit(tmp_path: Path):
    requested: list[tuple[str, str | None]] = []

    def handler(request):
        requested.append((request.url.host, request.headers.get("authorization")))
        return httpx.Response(200, content=b"x" * 20)

    config = ConnectorConfig("s", "s3", "t", settings={
        "base_url": "https://api.example", "api_token": "T",
        "allowed_download_hosts": "files.example",
    })
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
        connector = ConnectorRegistry(http, max_file_bytes=10).build(config)

        def file(url):
            return ConnectorFile("1", "a.txt", "s", "t", download_url=url)

        with pytest.raises(ConfigurationError):
            await connector.download_file(file("http://169.254.169.254/latest"), tmp_path)
        assert requested == []
        with pytest.raises(ValueError):
            await connector.download_file(file("https://files.example/a"), tmp_path)

    assert requested == [("files.example", None)]


@pytest.mark.anyio
async def test_unknown_types_are_rejected_and_email_attachments_are_read(tmp_path: Path):
    legacy = tmp_path / "old.doc"
    legacy.write_bytes(b"\xd0\xcf\x11\xe0")
    with pytest.raises(UnsupportedFileType):
        await DocumentParser().parse(legacy)

    from email.message import EmailMessage

    message = EmailMessage()
    message.set_content("see attached")
    message.add_attachment("quarterly target is 42", filename="notes.txt")
    mail = tmp_path / "m.eml"
    mail.write_bytes(message.as_bytes())
    assert "target is 42" in (await DocumentParser().parse(mail)).full_text()


@pytest.mark.anyio
async def test_rejected_elasticsearch_bulk_is_an_error():
    def handler(request):
        if request.method == "HEAD":
            return httpx.Response(200)
        return httpx.Response(200, json={"errors": True, "items": []})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
        repo = ElasticsearchDocumentRepository(
            Settings(_env_file=None, elasticsearch_url="http://es"), http, Embeddings()
        )
        with pytest.raises(VectorStoreError):
            await repo.upsert_chunks(
                [DocumentChunk("1", "d", "t", "s", "title", "text", 0)], [[1.0, 0.0]]
            )


def test_ingest_needs_permission_and_uses_only_configured_connectors(keys, token, tmp_path):
    settings = Settings(
        _env_file=None, internal_public_key=keys[1], llm_provider="echo",
        connectors=json.loads(json.dumps([
            {"tenant": "other", "source_id": "open", "type": "local",
             "settings": {"root_path": str(tmp_path)}}
        ])),
    )
    body = {"run_id": "run-1"}
    with TestClient(create_app(settings)) as client:
        client.app.state.ingestion_pipeline._embeddings = Embeddings()
        client.app.state.ingestion_pipeline._repository = Store()

        def post(payload, permissions):
            headers = {"X-Internal-Context": token(permissions=permissions)}
            return client.post("/internal/v1/ingest", json=payload, headers=headers)

        assert post(body, ["chat:use"]).status_code == 403
        assert post(body | {"connectors": []}, ["knowledge:ingest"]).status_code == 422
        response = post(body, ["knowledge:ingest"])

    # The only configured connector belongs to another tenant.
    assert response.json()["connectors_resolved"] == 0


def test_openai_gets_reasoning_model_parameters_and_others_do_not():
    openai = chat_limits("https://api.openai.com/v1/chat/completions", 10, 0.2, "none")
    assert openai == {"max_completion_tokens": 10, "reasoning_effort": "none"}
    local = chat_limits("http://vllm:8000/v1/chat/completions", 10, 0.2, "none")
    assert local == {"max_tokens": 10, "temperature": 0.2}
