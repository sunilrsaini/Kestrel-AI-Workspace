import asyncio
import logging
import math
from abc import ABC, abstractmethod

import httpx

from app.core.config import Settings
from app.core.exceptions import ConfigurationError, LLMError

logger = logging.getLogger(__name__)


async def _post_with_retry(
    http: httpx.AsyncClient,
    url: str,
    *,
    headers: dict[str, str],
    payload: dict,
    semaphore: asyncio.Semaphore,
    timeout: float,
    max_retries: int,
) -> dict:
    """POST JSON with semaphore throttling and exponential backoff on 429/5xx."""
    delay = 0.5
    async with semaphore:
        for attempt in range(max_retries):
            try:
                response = await http.post(url, headers=headers, json=payload, timeout=timeout)
            except httpx.HTTPError as exc:
                if attempt == max_retries - 1:
                    raise LLMError(f"Embedding request failed: {exc}") from exc
                await asyncio.sleep(delay)
                delay *= 2
                continue

            if response.status_code == 200:
                return response.json()
            if response.status_code in (429, 500, 502, 503, 504) and attempt < max_retries - 1:
                await asyncio.sleep(delay)
                delay *= 2
                continue
            raise LLMError(f"Embedding API returned {response.status_code}: {response.text[:200]}")
    raise LLMError("Embedding request exceeded max retries.")


class BaseEmbeddingClient(ABC):
    provider_name: str
    model: str = ""
    max_input_tokens: int
    dimensions: int

    @abstractmethod
    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        """Generate unit-length embedding vectors for a batch of documents."""

    async def embed_query(self, text: str) -> list[float]:
        """Generate a single embedding vector for a search query."""
        vectors = await self.embed_texts([text])
        return vectors[0]


def _normalize(vector: list[float]) -> list[float]:
    length = math.sqrt(sum(value * value for value in vector))
    return [value / length for value in vector] if length else vector


class OpenAIEmbeddingClient(BaseEmbeddingClient):
    provider_name = "openai"
    max_input_tokens = 8192

    def __init__(self, settings: Settings, http: httpx.AsyncClient) -> None:
        key = settings.openai_api_key.get_secret_value()
        if not key:
            raise ConfigurationError("openai_api_key is required for OpenAI embeddings.")
        self._http = http
        self._url = f"{settings.openai_base_url.rstrip('/')}/embeddings"
        self.model = settings.openai_embedding_model
        self.dimensions = settings.openai_embedding_dimensions
        self._batch_size = settings.embedding_batch_size
        self._timeout = settings.embedding_timeout_seconds
        self._max_retries = settings.embedding_max_retries
        self._semaphore = asyncio.Semaphore(settings.embedding_max_concurrency)
        self._headers = {
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
        }

    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        results: list[list[float]] = []
        for start in range(0, len(texts), self._batch_size):
            batch = texts[start : start + self._batch_size]
            payload = {
                "model": self.model,
                "input": batch,
                "dimensions": self.dimensions,
            }
            data = await _post_with_retry(
                self._http,
                self._url,
                headers=self._headers,
                payload=payload,
                semaphore=self._semaphore,
                timeout=self._timeout,
                max_retries=self._max_retries,
            )
            ordered = sorted(data.get("data", []), key=lambda item: item["index"])
            if len(ordered) != len(batch):
                raise LLMError("OpenAI embedding response count mismatch.")
            results.extend(_normalize(item["embedding"]) for item in ordered)
        return results


class GeminiEmbeddingClient(BaseEmbeddingClient):
    provider_name = "gemini"
    max_input_tokens = 2048

    def __init__(self, settings: Settings, http: httpx.AsyncClient) -> None:
        key = settings.gemini_api_key.get_secret_value()
        if not key:
            raise ConfigurationError("gemini_api_key is required for Gemini embeddings.")
        self._http = http
        base = settings.gemini_base_url.rstrip("/")
        self.model = settings.gemini_embedding_model
        self._batch_url = f"{base}/v1beta/models/{self.model}:batchEmbedContents"
        self.dimensions = settings.gemini_embedding_dimensions
        self._batch_size = min(settings.embedding_batch_size, 100)
        self._timeout = settings.embedding_timeout_seconds
        self._max_retries = settings.embedding_max_retries
        self._semaphore = asyncio.Semaphore(settings.embedding_max_concurrency)
        self._headers = {
            "x-goog-api-key": key,
            "Content-Type": "application/json",
        }

    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        return await self._embed(texts, "RETRIEVAL_DOCUMENT")

    async def embed_query(self, text: str) -> list[float]:
        return (await self._embed([text], "RETRIEVAL_QUERY"))[0]

    async def _embed(self, texts: list[str], task_type: str) -> list[list[float]]:
        if not texts:
            return []
        results: list[list[float]] = []
        for start in range(0, len(texts), self._batch_size):
            batch = texts[start : start + self._batch_size]
            payload = {
                "requests": [
                    {
                        "model": f"models/{self.model}",
                        "content": {"parts": [{"text": text}]},
                        "taskType": task_type,
                        "outputDimensionality": self.dimensions,
                    }
                    for text in batch
                ]
            }
            data = await _post_with_retry(
                self._http,
                self._batch_url,
                headers=self._headers,
                payload=payload,
                semaphore=self._semaphore,
                timeout=self._timeout,
                max_retries=self._max_retries,
            )
            embeddings = data.get("embeddings", [])
            if len(embeddings) != len(batch):
                raise LLMError("Gemini batchEmbedContents response count mismatch.")
            results.extend(_normalize(item["values"]) for item in embeddings)
        return results


def create_embedding_client(
    settings: Settings, http: httpx.AsyncClient
) -> BaseEmbeddingClient | None:
    """Return the first provider in priority order that has a key.

    There is deliberately no runtime fallback: another model's vectors would not match the index.
    """
    builders = {
        "openai": OpenAIEmbeddingClient,
        "gemini": GeminiEmbeddingClient,
    }
    for name in settings.embedding_provider_priority:
        builder = builders.get(name.strip().lower())
        if builder is None:
            continue
        try:
            return builder(settings, http)
        except ConfigurationError:
            continue
    return None
