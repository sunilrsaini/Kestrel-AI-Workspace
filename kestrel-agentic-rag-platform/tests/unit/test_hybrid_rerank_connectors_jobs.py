import asyncio
import json
from pathlib import Path

import httpx
import pytest

from app.connectors.azure_blob.connector import AzureBlobConnector
from app.connectors.base import ConnectorConfig
from app.connectors.confluence.connector import ConfluenceConnector
from app.connectors.database.connector import DatabaseConnector
from app.connectors.registry import ConnectorRegistry
from app.connectors.s3.connector import S3Connector
from app.connectors.sharepoint.connector import SharePointConnector
from app.core.config import Settings
from app.core.exceptions import PermissionDeniedError
from app.ingestion.parsing.router import DocumentParser
from app.ingestion.pipeline import IngestionPipeline
from app.llm.embeddings import BaseEmbeddingClient
from app.models.document import Document
from app.repositories.chroma import ChromaDocumentRepository
from app.repositories.in_memory import InMemoryDocumentRepository
from app.repositories.qdrant import QdrantDocumentRepository
from app.retrieval.hybrid import bm25_rank, reciprocal_rank_fusion
from app.retrieval.reranker import HTTPReranker, LexicalReranker
from app.schemas.answer import AnswerRequest
from app.schemas.context import InternalContext
from app.services.retrieval_service import RetrievalService
from app.workers.ingestion_worker import IngestionJobManager, JobStatus


class FakeEmbedding(BaseEmbeddingClient):
    provider_name = "fake"
    max_input_tokens = 2048
    dimensions = 4

    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        return [[0.1, 0.2, 0.3, 0.4] for _ in texts]


@pytest.mark.anyio
async def test_chroma_hybrid_search_combines_dense_and_bm25():
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/collections"):
            return httpx.Response(200, json={"id": "col-1", "name": "kestrel_documents"})
        if request.url.path.endswith("/query"):
            # Dense puts generic doc first, exact error-code doc second
            return httpx.Response(
                200,
                json={
                    "documents": [["General gateway overview", "Gateway error TS-999 reset fix"]],
                    "metadatas": [[
                        {"document_id": "d1", "tenant": "t1", "source_id": "s1", "title": "Overview"},
                        {"document_id": "d2", "tenant": "t1", "source_id": "s1", "title": "TS-999 Guide"},
                    ]],
                },
            )
        if request.url.path.endswith("/get"):
            return httpx.Response(
                200,
                json={
                    "ids": ["c1", "c2"],
                    "documents": ["General gateway overview", "Gateway error TS-999 reset fix"],
                    "metadatas": [
                        {"document_id": "d1", "tenant": "t1", "source_id": "s1", "title": "Overview"},
                        {"document_id": "d2", "tenant": "t1", "source_id": "s1", "title": "TS-999 Guide"},
                    ],
                },
            )
        return httpx.Response(404)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
        repo = ChromaDocumentRepository(
            Settings(chromadb_url="http://chromadb:8000", hybrid_search_enabled=True),
            http,
            FakeEmbedding(),
        )
        docs = await repo.search(
            tenant="t1",
            query="TS-999",
            source_ids={"s1"},
            document_ids=set(),
            limit=2,
        )
        assert len(docs) == 2
        assert docs[0].id == "d2"


@pytest.mark.anyio
async def test_qdrant_hybrid_search_combines_dense_and_bm25():
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/collections/kestrel_documents") and request.method == "GET":
            return httpx.Response(200, json={"result": {}})
        if request.url.path.endswith("/points/query"):
            return httpx.Response(
                200,
                json={
                    "result": {
                        "points": [
                            {"payload": {"document_id": "d1", "tenant": "t1", "source_id": "s1", "title": "Intro", "content": "General info"}},
                            {"payload": {"document_id": "d2", "tenant": "t1", "source_id": "s1", "title": "ERR-42", "content": "Fix ERR-42 timeout"}},
                        ]
                    }
                },
            )
        if request.url.path.endswith("/points/scroll"):
            return httpx.Response(
                200,
                json={
                    "result": {
                        "points": [
                            {"payload": {"document_id": "d1", "tenant": "t1", "source_id": "s1", "title": "Intro", "content": "General info"}},
                            {"payload": {"document_id": "d2", "tenant": "t1", "source_id": "s1", "title": "ERR-42", "content": "Fix ERR-42 timeout"}},
                        ]
                    }
                },
            )
        return httpx.Response(404)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
        repo = QdrantDocumentRepository(
            Settings(qdrant_url="http://qdrant:6333", hybrid_search_enabled=True),
            http,
            FakeEmbedding(),
        )
        docs = await repo.search(
            tenant="t1",
            query="ERR-42",
            source_ids={"s1"},
            document_ids=set(),
            limit=2,
        )
        assert docs[0].id == "d2"


@pytest.mark.anyio
async def test_rerankers_and_retrieval_service():
    docs = [
        Document(id="1", tenant="t1", source_id="s1", title="Misc", content="Unrelated text"),
        Document(id="2", tenant="t1", source_id="s1", title="Target", content="Rate limit policy is 100 rps"),
    ]
    lexical = LexicalReranker()
    reranked = await lexical.rerank("rate limit policy", docs, top_k=1)
    assert [d.id for d in reranked] == ["2"]

    def rerank_handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={"results": [{"index": 1, "relevance_score": 0.99}, {"index": 0, "relevance_score": 0.1}]},
        )

    async with httpx.AsyncClient(transport=httpx.MockTransport(rerank_handler)) as http:
        http_reranker = HTTPReranker(
            Settings(rerank_enabled=True, rerank_provider="cohere", rerank_api_url="https://rerank.test/v1/rerank"),
            http,
        )
        service = RetrievalService(
            InMemoryDocumentRepository(docs),
            top_k=1,
            reranker=http_reranker,
            candidate_multiplier=4,
        )
        ctx = InternalContext(
            tenant="t1", user_id="u1", role="user", permissions=[], allowed_source_ids=["s1"], run_id="r1"
        )
        req = AnswerRequest(run_id="r1", question="rate limit", source_ids=["s1"])
        result = await service.retrieve("rate limit", req, ctx)
        assert len(result) == 1
        assert result[0].id == "2"


@pytest.mark.anyio
async def test_native_connectors_list_and_download(tmp_path: Path):
    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        # S3
        if "s3.us-east-1.amazonaws.com" in url:
            if "list-type=2" in url:
                return httpx.Response(
                    200,
                    text='<ListBucketResult><Contents><Key>docs/a.txt</Key><Size>5</Size></Contents><IsTruncated>false</IsTruncated></ListBucketResult>',
                )
            return httpx.Response(200, content=b"hello")
        # Azure Blob
        if "blob.core.windows.net" in url:
            if "comp=list" in url:
                return httpx.Response(
                    200,
                    text='<EnumerationResults><Blobs><Blob><Name>b.txt</Name><Properties><Content-Length>5</Content-Length></Properties></Blob></Blobs></EnumerationResults>',
                )
            return httpx.Response(200, content=b"azure")
        # SharePoint / Graph
        if "graph.microsoft.com" in url:
            if url.endswith("/children"):
                return httpx.Response(200, json={"value": [{"id": "sp1", "name": "sp.txt", "size": 2, "file": {"mimeType": "text/plain"}}]})
            return httpx.Response(200, content=b"sp")
        # Confluence
        if "confluence.example.com" in url:
            if "/rest/api/content?" in url or url.endswith("/rest/api/content"):
                return httpx.Response(200, json={"results": [{"id": "101", "title": "Runbook"}]})
            return httpx.Response(200, json={"id": "101", "title": "Runbook", "body": {"storage": {"value": "<p>Restart</p>"}}})
        return httpx.Response(404)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
        registry = ConnectorRegistry(http)

        s3 = registry.build(ConnectorConfig(source_id="s3", connector_type="s3", tenant="t1", settings={
            "bucket": "mybucket", "access_key_id": "AKIA", "secret_access_key": "SECRET"
        }))
        assert isinstance(s3, S3Connector)
        s3_files = await s3.list_files()
        assert len(s3_files) == 1
        assert (await s3.download_file(s3_files[0], tmp_path)).read_bytes() == b"hello"

        az = registry.build(ConnectorConfig(source_id="az", connector_type="azure_blob", tenant="t1", settings={
            "account_url": "https://acct.blob.core.windows.net", "container": "docs", "sas_token": "sv=2023"
        }))
        assert isinstance(az, AzureBlobConnector)
        az_files = await az.list_files()
        assert (await az.download_file(az_files[0], tmp_path)).read_bytes() == b"azure"

        sp = registry.build(ConnectorConfig(source_id="sp", connector_type="sharepoint", tenant="t1", settings={
            "drive_id": "drv1", "access_token": "tok"
        }))
        assert isinstance(sp, SharePointConnector)
        sp_files = await sp.list_files()
        assert (await sp.download_file(sp_files[0], tmp_path)).read_bytes() == b"sp"

        cf = registry.build(ConnectorConfig(source_id="cf", connector_type="confluence", tenant="t1", settings={
            "base_url": "https://confluence.example.com", "access_token": "pat"
        }))
        assert isinstance(cf, ConfluenceConnector)
        cf_files = await cf.list_files()
        cf_path = await cf.download_file(cf_files[0], tmp_path)
        assert "Restart" in cf_path.read_text(encoding="utf-8")

    # Database connector read-only guard
    with pytest.raises(PermissionDeniedError):
        DatabaseConnector(ConnectorConfig(
            source_id="db", connector_type="database", tenant="t1",
            settings={"connection_url": "sqlite+aiosqlite:///:memory:", "query": "DELETE FROM users"},
        ))


@pytest.mark.anyio
async def test_background_ingestion_job_manager(tmp_path: Path):
    src = tmp_path / "src"
    src.mkdir()
    (src / "note.md").write_text("# Note\nBackground job test.", encoding="utf-8")

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/collections"):
            return httpx.Response(200, json={"id": "col-1", "name": "kestrel_documents"})
        if request.url.path.endswith("/upsert") or request.url.path.endswith("/get"):
            return httpx.Response(200, json={"ids": [], "metadatas": []})
        return httpx.Response(404)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
        settings = Settings(chromadb_url="http://chromadb:8000", ingestion_parse_images=False)
        emb = FakeEmbedding()
        repo = ChromaDocumentRepository(settings, http, emb)
        pipeline = IngestionPipeline(
            settings=settings,
            connectors=ConnectorRegistry(http),
            parser=DocumentParser(parse_images=False),
            embeddings=emb,
            repository=repo,
        )
        manager = IngestionJobManager(pipeline, concurrency=1)
        await manager.start()
        try:
            job = manager.enqueue(
                tenant="t1",
                run_id="run-bg",
                configs=[ConnectorConfig(source_id="s1", connector_type="local", tenant="t1", settings={"root_path": str(src)})],
            )
            for _ in range(50):
                if job.status in {JobStatus.COMPLETED, JobStatus.FAILED}:
                    break
                await asyncio.sleep(0.02)
            assert job.status == JobStatus.COMPLETED
            assert job.report is not None
            assert job.report.files_processed == 1
            assert manager.get_job(job.job_id, tenant="other") is None
            assert manager.get_job(job.job_id, tenant="t1") is job
        finally:
            await manager.stop()
