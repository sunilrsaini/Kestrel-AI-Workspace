import logging

import httpx

from app.core.config import Settings
from app.core.exceptions import ConfigurationError
from app.ingestion.chunking.chunker import DocumentChunk
from app.llm.embeddings import BaseEmbeddingClient
from app.models.document import Document
from app.repositories.base import DocumentRepository

logger = logging.getLogger(__name__)


class ChromaDocumentRepository(DocumentRepository):
    """Async REST client for ChromaDB (Docker v2 HTTP API) with metadata pre-filtering."""

    store_name = "chromadb"

    def __init__(
        self,
        settings: Settings,
        http: httpx.AsyncClient,
        embedding_client: BaseEmbeddingClient,
    ) -> None:
        base = settings.chromadb_url.strip().rstrip("/")
        if not base:
            raise ConfigurationError("chromadb_url is required for ChromaDocumentRepository.")
        self._http = http
        self._embeddings = embedding_client
        self._timeout = settings.vector_store_timeout_seconds
        self._collection_name = settings.chromadb_collection
        self._tenant = settings.chromadb_tenant
        self._database = settings.chromadb_database
        self._collections_url = (
            f"{base}/api/v2/tenants/{self._tenant}/databases/{self._database}/collections"
        )
        token = settings.chromadb_api_key.get_secret_value()
        self._headers = {"Authorization": f"Bearer {token}"} if token else {}
        self._collection_id: str | None = None

    async def _ensure_collection(self) -> str:
        if self._collection_id:
            return self._collection_id
        resp = await self._http.post(
            self._collections_url,
            headers=self._headers,
            json={"name": self._collection_name, "get_or_create": True},
            timeout=self._timeout,
        )
        resp.raise_for_status()
        self._collection_id = str(resp.json()["id"])
        return self._collection_id

    async def upsert_chunks(
        self, chunks: list[DocumentChunk], embeddings: list[list[float]]
    ) -> int:
        if not chunks:
            return 0
        col_id = await self._ensure_collection()
        url = f"{self._collections_url}/{col_id}/upsert"
        batch_size = 200
        for start in range(0, len(chunks), batch_size):
            batch_c = chunks[start : start + batch_size]
            batch_e = embeddings[start : start + batch_size]
            payload = {
                "ids": [c.chunk_id for c in batch_c],
                "embeddings": batch_e,
                "documents": [c.content for c in batch_c],
                "metadatas": [
                    {
                        "tenant": c.tenant,
                        "source_id": c.source_id,
                        "document_id": c.document_id,
                        "title": c.title,
                        "chunk_index": c.chunk_index,
                        **{k: str(v) for k, v in c.metadata.items()},
                    }
                    for c in batch_c
                ],
            }
            resp = await self._http.post(url, headers=self._headers, json=payload, timeout=self._timeout)
            resp.raise_for_status()
        return len(chunks)

    async def search(
        self,
        *,
        tenant: str,
        query: str,
        source_ids: set[str],
        document_ids: set[str],
        limit: int,
    ) -> list[Document]:
        if not source_ids:
            return []
        col_id = await self._ensure_collection()
        query_vec = await self._embeddings.embed_query(query)
        clauses: list[dict] = [
            {"tenant": {"$eq": tenant}},
            {"source_id": {"$in": sorted(source_ids)}},
        ]
        if document_ids:
            clauses.append({"document_id": {"$in": sorted(document_ids)}})
        where = {"$and": clauses} if len(clauses) > 1 else clauses[0]

        resp = await self._http.post(
            f"{self._collections_url}/{col_id}/query",
            headers=self._headers,
            json={
                "query_embeddings": [query_vec],
                "n_results": limit,
                "where": where,
                "include": ["documents", "metadatas"],
            },
            timeout=self._timeout,
        )
        resp.raise_for_status()
        data = resp.json()
        docs_list = (data.get("documents") or [[]])[0]
        metas_list = (data.get("metadatas") or [[]])[0]
        results: list[Document] = []
        for content, meta in zip(docs_list, metas_list, strict=False):
            meta = meta or {}
            results.append(
                Document(
                    id=str(meta.get("document_id", "")),
                    tenant=str(meta.get("tenant", tenant)),
                    source_id=str(meta.get("source_id", "")),
                    title=str(meta.get("title", "")),
                    content=str(content or ""),
                )
            )
        return results
