import json
import logging
from abc import ABC, abstractmethod

import httpx

from app.core.config import Settings
from app.core.exceptions import ConfigurationError
from app.llm.base import BaseLLMClient
from app.models.document import Document
from app.models.llm import LLMMessage, LLMRequest
from app.retrieval.hybrid import bm25_rank

logger = logging.getLogger(__name__)


class BaseReranker(ABC):
    @abstractmethod
    async def rerank(self, query: str, documents: list[Document], top_k: int) -> list[Document]:
        """Re-score and return the top_k most relevant documents."""


class LexicalReranker(BaseReranker):
    """Fast zero-external-call reranker using BM25 + exact query term scoring."""

    async def rerank(self, query: str, documents: list[Document], top_k: int) -> list[Document]:
        if len(documents) <= 1:
            return documents[:top_k]
        ranked = bm25_rank(query, documents, limit=top_k)
        if len(ranked) < min(top_k, len(documents)):
            seen = {(d.tenant, d.source_id, d.content) for d in ranked}
            for doc in documents:
                key = (doc.tenant, doc.source_id, doc.content)
                if key not in seen:
                    ranked.append(doc)
                    seen.add(key)
                if len(ranked) >= top_k:
                    break
        return ranked[:top_k]


class HTTPReranker(BaseReranker):
    """Cross-encoder REST reranker (Cohere / Jina / vLLM / TEI /v1/rerank)."""

    def __init__(self, settings: Settings, http: httpx.AsyncClient) -> None:
        url = settings.rerank_api_url.strip()
        if not url:
            raise ConfigurationError("rerank_api_url is required for HTTP reranking.")
        self._http = http
        self._url = url
        self._model = settings.rerank_model
        self._timeout = settings.vector_store_timeout_seconds
        key = settings.rerank_api_key.get_secret_value()
        self._headers = {"Authorization": f"Bearer {key}"} if key else {}

    async def rerank(self, query: str, documents: list[Document], top_k: int) -> list[Document]:
        if not documents:
            return []
        payload = {
            "model": self._model,
            "query": query,
            "documents": [f"{d.title}\n{d.content}" for d in documents],
            "top_n": min(top_k, len(documents)),
        }
        try:
            resp = await self._http.post(
                self._url, headers=self._headers, json=payload, timeout=self._timeout
            )
            resp.raise_for_status()
            results = resp.json().get("results", [])
            ordered = sorted(results, key=lambda r: -float(r.get("relevance_score", 0.0)))
            return [documents[int(r["index"])] for r in ordered[:top_k]]
        except Exception as exc:
            logger.warning("HTTP reranker failed (%s); returning original order.", exc)
            return documents[:top_k]


class LLMReranker(BaseReranker):
    """Uses the configured LLM client to rank candidate passages by relevance."""

    def __init__(self, llm: BaseLLMClient) -> None:
        self._llm = llm

    async def rerank(self, query: str, documents: list[Document], top_k: int) -> list[Document]:
        if len(documents) <= 1:
            return documents[:top_k]
        numbered = "\n\n".join(
            f"[{i}] {doc.title}: {doc.content[:500]}" for i, doc in enumerate(documents)
        )
        prompt = (
            "Rank the following passages by relevance to the query. "
            f"Return ONLY a JSON array of the top {min(top_k, len(documents))} passage indices "
            "(integers), most relevant first.\n\n"
            f"Query: {query}\n\nPassages:\n{numbered}"
        )
        try:
            raw = await self._llm.generate(
                LLMRequest([LLMMessage("user", prompt)], max_tokens=150, temperature=0.0)
            )
            indices = json.loads(raw.strip())
            if isinstance(indices, list):
                picked: list[Document] = []
                seen: set[int] = set()
                for idx in indices:
                    if isinstance(idx, int) and 0 <= idx < len(documents) and idx not in seen:
                        picked.append(documents[idx])
                        seen.add(idx)
                if picked:
                    return picked[:top_k]
        except Exception as exc:
            logger.warning("LLM reranker failed (%s); returning original order.", exc)
        return documents[:top_k]


def create_reranker(
    settings: Settings, http: httpx.AsyncClient, llm: BaseLLMClient
) -> BaseReranker | None:
    if not settings.rerank_enabled:
        return None
    provider = settings.rerank_provider.strip().lower()
    if provider in {"cohere", "openai_compatible", "http"}:
        return HTTPReranker(settings, http)
    if provider == "llm":
        return LLMReranker(llm)
    return LexicalReranker()
