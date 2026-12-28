import httpx

from app.core.config import Settings
from app.core.exceptions import ConfigurationError
from app.ingestion.chunking.chunker import DocumentChunk
from app.llm.embeddings import BaseEmbeddingClient
from app.models.document import Document
from app.repositories.base import VectorStore
from app.retrieval.hybrid import bm25_rank, reciprocal_rank_fusion


class QdrantDocumentRepository(VectorStore):
    """Async REST client for Qdrant with payload pre-filtering and batch upsert."""

    store_name = "qdrant"

    def __init__(
        self,
        settings: Settings,
        http: httpx.AsyncClient,
        embedding_client: BaseEmbeddingClient,
    ) -> None:
        base = settings.qdrant_url.strip().rstrip("/")
        if not base:
            raise ConfigurationError("qdrant_url is required for QdrantDocumentRepository.")
        self._http = http
        self._base = base
        self._collection = settings.qdrant_collection
        self._embeddings = embedding_client
        self._timeout = settings.vector_store_timeout_seconds
        self._hybrid_enabled = settings.hybrid_search_enabled
        self._rrf_k = settings.hybrid_rrf_k
        key = settings.qdrant_api_key.get_secret_value()
        self._headers = {"api-key": key} if key else {}
        self._initialized = False

    async def _ensure_collection(self, vector_size: int) -> None:
        if self._initialized:
            return
        url = f"{self._base}/collections/{self._collection}"
        resp = await self._http.get(url, headers=self._headers, timeout=self._timeout)
        if resp.status_code == 404:
            create_resp = await self._http.put(
                url,
                headers=self._headers,
                json={"vectors": {"size": vector_size, "distance": "Cosine"}},
                timeout=self._timeout,
            )
            create_resp.raise_for_status()
            for field in ("tenant", "source_id", "document_id"):
                index_resp = await self._http.put(
                    f"{url}/index?wait=true",
                    headers=self._headers,
                    json={"field_name": field, "field_schema": "keyword"},
                    timeout=self._timeout,
                )
                index_resp.raise_for_status()
        else:
            resp.raise_for_status()
        self._initialized = True

    async def upsert_chunks(
        self, chunks: list[DocumentChunk], embeddings: list[list[float]]
    ) -> int:
        if not chunks:
            return 0
        await self._ensure_collection(len(embeddings[0]))
        url = f"{self._base}/collections/{self._collection}/points"
        batch_size = 200
        for start in range(0, len(chunks), batch_size):
            batch_c = chunks[start : start + batch_size]
            batch_e = embeddings[start : start + batch_size]
            points = [
                {
                    "id": c.chunk_id,
                    "vector": vec,
                    "payload": {
                        "tenant": c.tenant,
                        "source_id": c.source_id,
                        "document_id": c.document_id,
                        "title": c.title,
                        "content": c.content,
                        "chunk_index": c.chunk_index,
                        **c.metadata,
                    },
                }
                for c, vec in zip(batch_c, batch_e, strict=False)
            ]
            resp = await self._http.put(
                f"{url}?wait=true",
                headers=self._headers,
                json={"points": points},
                timeout=self._timeout,
            )
            resp.raise_for_status()
        return len(chunks)

    async def delete_stale(
        self, *, tenant: str, source_id: str, document_id: str, keep_ids: list[str]
    ) -> None:
        selector: dict = {
            "must": [
                {"key": "tenant", "match": {"value": tenant}},
                {"key": "source_id", "match": {"value": source_id}},
                {"key": "document_id", "match": {"value": document_id}},
            ]
        }
        if keep_ids:
            selector["must_not"] = [{"has_id": keep_ids}]
        resp = await self._http.post(
            f"{self._base}/collections/{self._collection}/points/delete?wait=true",
            headers=self._headers,
            json={"filter": selector},
            timeout=self._timeout,
        )
        if resp.status_code != 404:
            resp.raise_for_status()

    async def list_document_ids(self, *, tenant: str, source_id: str) -> set[str]:
        body: dict = {
            "filter": {
                "must": [
                    {"key": "tenant", "match": {"value": tenant}},
                    {"key": "source_id", "match": {"value": source_id}},
                ]
            },
            "limit": 1000,
            "with_payload": ["document_id"],
        }
        found: set[str] = set()
        while True:
            resp = await self._http.post(
                f"{self._base}/collections/{self._collection}/points/scroll",
                headers=self._headers,
                json=body,
                timeout=self._timeout,
            )
            if resp.status_code == 404:
                return found
            resp.raise_for_status()
            result = resp.json()["result"]
            found.update(str(point["payload"]["document_id"]) for point in result["points"])
            if result.get("next_page_offset") is None:
                return found
            body["offset"] = result["next_page_offset"]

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
        query_vec = await self._embeddings.embed_query(query)
        await self._ensure_collection(len(query_vec))
        must: list[dict] = [
            {"key": "tenant", "match": {"value": tenant}},
            {"key": "source_id", "match": {"any": sorted(source_ids)}},
        ]
        if document_ids:
            must.append({"key": "document_id", "match": {"any": sorted(document_ids)}})

        dense_limit = max(limit * 3, limit) if self._hybrid_enabled else limit
        resp = await self._http.post(
            f"{self._base}/collections/{self._collection}/points/query",
            headers=self._headers,
            json={
                "query": query_vec,
                "filter": {"must": must},
                "limit": dense_limit,
                "with_payload": True,
            },
            timeout=self._timeout,
        )
        resp.raise_for_status()
        points = resp.json().get("result", {}).get("points", [])
        dense_results = [
            Document(
                id=str(p["payload"].get("document_id", "")),
                tenant=str(p["payload"].get("tenant", tenant)),
                source_id=str(p["payload"].get("source_id", "")),
                title=str(p["payload"].get("title", "")),
                content=str(p["payload"].get("content", "")),
            )
            for p in points
            if p.get("payload")
        ]

        if not self._hybrid_enabled:
            return dense_results[:limit]

        lexical_pool = await self._fetch_lexical_pool(must, tenant)
        if not lexical_pool:
            return dense_results[:limit]
        bm25_results = bm25_rank(query, lexical_pool, limit=dense_limit)
        if not bm25_results:
            return dense_results[:limit]
        return reciprocal_rank_fusion(dense_results, bm25_results, k=self._rrf_k, limit=limit)

    async def _fetch_lexical_pool(
        self, must: list[dict], tenant: str, max_rows: int = 1000
    ) -> list[Document]:
        try:
            resp = await self._http.post(
                f"{self._base}/collections/{self._collection}/points/scroll",
                headers=self._headers,
                json={"filter": {"must": must}, "limit": max_rows, "with_payload": True},
                timeout=self._timeout,
            )
            if resp.status_code != 200:
                return []
            points = resp.json().get("result", {}).get("points", [])
            return [
                Document(
                    id=str(p["payload"].get("document_id", "")),
                    tenant=str(p["payload"].get("tenant", tenant)),
                    source_id=str(p["payload"].get("source_id", "")),
                    title=str(p["payload"].get("title", "")),
                    content=str(p["payload"].get("content", "")),
                )
                for p in points
                if p.get("payload")
            ]
        except Exception as exc:
            return []
