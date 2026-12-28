import logging

import httpx

from app.core.config import Settings
from app.core.exceptions import ConfigurationError
from app.ingestion.chunking.chunker import DocumentChunk
from app.llm.embeddings import BaseEmbeddingClient
from app.models.document import Document
from app.repositories.base import VectorStore
from app.retrieval.hybrid import bm25_rank, reciprocal_rank_fusion

logger = logging.getLogger(__name__)


class ChromaDocumentRepository(VectorStore):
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
        self._hybrid_enabled = settings.hybrid_search_enabled
        self._rrf_k = settings.hybrid_rrf_k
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
            json={
                "name": self._collection_name,
                "get_or_create": True,
                "configuration": {"hnsw": {"space": "cosine"}},
            },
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

    async def _get(self, where: dict, include: list[str]) -> list[tuple[str, dict]]:
        url = f"{self._collections_url}/{await self._ensure_collection()}/get"
        rows: list[tuple[str, dict]] = []
        page = 500
        while True:
            resp = await self._http.post(
                url,
                headers=self._headers,
                json={"where": where, "include": include, "limit": page, "offset": len(rows)},
                timeout=self._timeout,
            )
            resp.raise_for_status()
            data = resp.json()
            ids = data.get("ids") or []
            metadatas = data.get("metadatas") or [{}] * len(ids)
            rows.extend(zip(ids, metadatas, strict=True))
            if len(ids) < page:
                return rows

    async def delete_stale(
        self, *, tenant: str, source_id: str, document_id: str, keep_ids: list[str]
    ) -> None:
        where = {
            "$and": [
                {"tenant": {"$eq": tenant}},
                {"source_id": {"$eq": source_id}},
                {"document_id": {"$eq": document_id}},
            ]
        }
        keep = set(keep_ids)
        stale = [row_id for row_id, _ in await self._get(where, []) if row_id not in keep]
        if not stale:
            return
        resp = await self._http.post(
            f"{self._collections_url}/{await self._ensure_collection()}/delete",
            headers=self._headers,
            json={"ids": stale},
            timeout=self._timeout,
        )
        resp.raise_for_status()

    async def list_document_ids(self, *, tenant: str, source_id: str) -> set[str]:
        where = {"$and": [{"tenant": {"$eq": tenant}}, {"source_id": {"$eq": source_id}}]}
        return {str(meta["document_id"]) for _, meta in await self._get(where, ["metadatas"])}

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

        dense_limit = max(limit * 3, limit) if self._hybrid_enabled else limit
        resp = await self._http.post(
            f"{self._collections_url}/{col_id}/query",
            headers=self._headers,
            json={
                "query_embeddings": [query_vec],
                "n_results": dense_limit,
                "where": where,
                "include": ["documents", "metadatas"],
            },
            timeout=self._timeout,
        )
        resp.raise_for_status()
        data = resp.json()
        docs_list = (data.get("documents") or [[]])[0]
        metas_list = (data.get("metadatas") or [[]])[0]
        dense_results: list[Document] = []
        for content, meta in zip(docs_list, metas_list, strict=False):
            meta = meta or {}
            dense_results.append(
                Document(
                    id=str(meta.get("document_id", "")),
                    tenant=str(meta.get("tenant", tenant)),
                    source_id=str(meta.get("source_id", "")),
                    title=str(meta.get("title", "")),
                    content=str(content or ""),
                )
            )

        if not self._hybrid_enabled:
            return dense_results[:limit]

        lexical_pool = await self._fetch_lexical_pool(col_id, where, tenant)
        if not lexical_pool:
            return dense_results[:limit]
        bm25_results = bm25_rank(query, lexical_pool, limit=dense_limit)
        if not bm25_results:
            return dense_results[:limit]
        return reciprocal_rank_fusion(dense_results, bm25_results, k=self._rrf_k, limit=limit)

    async def _fetch_lexical_pool(
        self, col_id: str, where: dict, tenant: str, max_rows: int = 1000
    ) -> list[Document]:
        try:
            resp = await self._http.post(
                f"{self._collections_url}/{col_id}/get",
                headers=self._headers,
                json={
                    "where": where,
                    "include": ["documents", "metadatas"],
                    "limit": max_rows,
                    "offset": 0,
                },
                timeout=self._timeout,
            )
            if resp.status_code != 200:
                return []
            data = resp.json()
            docs_list = data.get("documents") or []
            metas_list = data.get("metadatas") or [{}] * len(docs_list)
            return [
                Document(
                    id=str((meta or {}).get("document_id", "")),
                    tenant=str((meta or {}).get("tenant", tenant)),
                    source_id=str((meta or {}).get("source_id", "")),
                    title=str((meta or {}).get("title", "")),
                    content=str(content or ""),
                )
                for content, meta in zip(docs_list, metas_list, strict=False)
            ]
        except Exception as exc:
            logger.debug("Chroma lexical pool fetch skipped: %s", exc)
            return []
