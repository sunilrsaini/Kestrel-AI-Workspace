import base64
import json

import httpx

from app.core.config import Settings
from app.core.exceptions import ConfigurationError, VectorStoreError
from app.ingestion.chunking.chunker import DocumentChunk
from app.llm.embeddings import BaseEmbeddingClient
from app.models.document import Document
from app.repositories.base import VectorStore


class ElasticsearchDocumentRepository(VectorStore):
    """Async REST client for Elasticsearch supporting hybrid k-NN + BM25 search."""

    store_name = "elasticsearch"

    def __init__(
        self,
        settings: Settings,
        http: httpx.AsyncClient,
        embedding_client: BaseEmbeddingClient,
    ) -> None:
        base = settings.elasticsearch_url.strip().rstrip("/")
        if not base:
            raise ConfigurationError("elasticsearch_url is required.")
        self._http = http
        self._base = base
        self._index = settings.elasticsearch_index
        self._embeddings = embedding_client
        self._timeout = settings.vector_store_timeout_seconds
        self._headers = self._build_headers(settings)
        self._initialized = False

    @staticmethod
    def _build_headers(settings: Settings) -> dict[str, str]:
        api_key = settings.elasticsearch_api_key.get_secret_value()
        if api_key:
            return {"Authorization": f"ApiKey {api_key}"}
        user = settings.elasticsearch_username
        pwd = settings.elasticsearch_password.get_secret_value()
        if user and pwd:
            token = base64.b64encode(f"{user}:{pwd}".encode()).decode("ascii")
            return {"Authorization": f"Basic {token}"}
        return {}

    async def _ensure_index(self, dims: int) -> None:
        if self._initialized:
            return
        url = f"{self._base}/{self._index}"
        resp = await self._http.head(url, headers=self._headers, timeout=self._timeout)
        if resp.status_code == 404:
            mapping = {
                "mappings": {
                    "properties": {
                        "tenant": {"type": "keyword"},
                        "source_id": {"type": "keyword"},
                        "document_id": {"type": "keyword"},
                        "title": {"type": "text"},
                        "content": {"type": "text"},
                        "vector": {
                            "type": "dense_vector",
                            "dims": dims,
                            "index": True,
                            "similarity": "cosine",
                        },
                    }
                }
            }
            create_resp = await self._http.put(
                url, headers=self._headers, json=mapping, timeout=self._timeout
            )
            create_resp.raise_for_status()
        elif resp.status_code != 200:
            resp.raise_for_status()
        self._initialized = True

    async def upsert_chunks(
        self, chunks: list[DocumentChunk], embeddings: list[list[float]]
    ) -> int:
        if not chunks:
            return 0
        await self._ensure_index(len(embeddings[0]))
        pairs = list(zip(chunks, embeddings, strict=True))
        for start in range(0, len(pairs), 200):
            lines: list[str] = []
            for c, vec in pairs[start : start + 200]:
                lines.append(json.dumps({"index": {"_index": self._index, "_id": c.chunk_id}}))
                lines.append(
                    json.dumps(
                        {
                            "tenant": c.tenant,
                            "source_id": c.source_id,
                            "document_id": c.document_id,
                            "title": c.title,
                            "content": c.content,
                            "vector": vec,
                            "chunk_index": c.chunk_index,
                        }
                    )
                )
            resp = await self._http.post(
                f"{self._base}/_bulk?refresh=wait_for",
                headers={**self._headers, "Content-Type": "application/x-ndjson"},
                content="\n".join(lines) + "\n",
                timeout=self._timeout,
            )
            resp.raise_for_status()
            # Bulk answers 200 even when individual documents are rejected.
            if resp.json().get("errors"):
                raise VectorStoreError("Elasticsearch rejected one or more chunks.")
        return len(chunks)

    async def delete_stale(
        self, *, tenant: str, source_id: str, document_id: str, keep_ids: list[str]
    ) -> None:
        query: dict = {
            "bool": {
                "filter": [
                    {"term": {"tenant": tenant}},
                    {"term": {"source_id": source_id}},
                    {"term": {"document_id": document_id}},
                ]
            }
        }
        if keep_ids:
            query["bool"]["must_not"] = [{"ids": {"values": keep_ids}}]
        resp = await self._http.post(
            f"{self._base}/{self._index}/_delete_by_query?refresh=true&conflicts=proceed",
            headers=self._headers,
            json={"query": query},
            timeout=self._timeout,
        )
        if resp.status_code == 404:
            return
        resp.raise_for_status()
        if resp.json().get("failures"):
            raise VectorStoreError("Elasticsearch could not delete old chunks.")

    async def list_document_ids(self, *, tenant: str, source_id: str) -> set[str]:
        composite: dict = {
            "size": 1000,
            "sources": [{"id": {"terms": {"field": "document_id"}}}],
        }
        body = {
            "size": 0,
            "query": {
                "bool": {
                    "filter": [{"term": {"tenant": tenant}}, {"term": {"source_id": source_id}}]
                }
            },
            "aggs": {"documents": {"composite": composite}},
        }
        found: set[str] = set()
        while True:
            resp = await self._http.post(
                f"{self._base}/{self._index}/_search",
                headers=self._headers,
                json=body,
                timeout=self._timeout,
            )
            if resp.status_code == 404:
                return found
            resp.raise_for_status()
            page = resp.json()["aggregations"]["documents"]
            found.update(str(bucket["key"]["id"]) for bucket in page["buckets"])
            if "after_key" not in page:
                return found
            composite["after"] = page["after_key"]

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
        await self._ensure_index(len(query_vec))
        filters: list[dict] = [
            {"term": {"tenant": tenant}},
            {"terms": {"source_id": sorted(source_ids)}},
        ]
        if document_ids:
            filters.append({"terms": {"document_id": sorted(document_ids)}})

        body = {
            "size": limit,
            "_source": ["document_id", "tenant", "source_id", "title", "content"],
            "query": {
                "bool": {
                    "must": [{"multi_match": {"query": query, "fields": ["title^2", "content"]}}],
                    "filter": filters,
                }
            },
            "knn": {
                "field": "vector",
                "query_vector": query_vec,
                "k": limit,
                "num_candidates": max(limit * 5, 50),
                "filter": filters,
            },
        }
        resp = await self._http.post(
            f"{self._base}/{self._index}/_search",
            headers=self._headers,
            json=body,
            timeout=self._timeout,
        )
        resp.raise_for_status()
        hits = resp.json().get("hits", {}).get("hits", [])
        return [
            Document(
                id=str(hit["_source"].get("document_id", "")),
                tenant=str(hit["_source"].get("tenant", tenant)),
                source_id=str(hit["_source"].get("source_id", "")),
                title=str(hit["_source"].get("title", "")),
                content=str(hit["_source"].get("content", "")),
            )
            for hit in hits
            if hit.get("_source")
        ]
