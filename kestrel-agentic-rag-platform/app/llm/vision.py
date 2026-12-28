import asyncio
import base64
import logging
from abc import ABC, abstractmethod

import httpx

from app.core.config import Settings
from app.core.exceptions import ConfigurationError, LLMError
from app.llm.providers.openai_compatible import chat_limits

logger = logging.getLogger(__name__)

IMAGE_PROMPT = (
    "Describe the content of this image concisely and accurately for search indexing. "
    "Extract any visible text, numbers, labels, table values, or diagram relationships."
)


class BaseVisionClient(ABC):
    provider_name: str

    @abstractmethod
    async def describe_image(self, image_bytes: bytes, mime_type: str) -> str:
        """Return a searchable text description / OCR summary of an image."""


class OpenAIVisionClient(BaseVisionClient):
    provider_name = "openai"

    def __init__(self, settings: Settings, http: httpx.AsyncClient) -> None:
        key = settings.openai_api_key.get_secret_value()
        if not key:
            raise ConfigurationError("openai_api_key is required for OpenAI vision.")
        self._http = http
        self._url = f"{settings.openai_base_url.rstrip('/')}/chat/completions"
        self._model = settings.openai_vision_model
        self._timeout = settings.llm_timeout_seconds
        self._semaphore = asyncio.Semaphore(settings.vision_max_concurrency)
        self._limits = chat_limits(self._url, settings.vision_max_output_tokens, 0.0,
                                   settings.openai_reasoning_effort)
        self._headers = {
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
        }

    async def describe_image(self, image_bytes: bytes, mime_type: str) -> str:
        b64 = base64.b64encode(image_bytes).decode("ascii")
        payload = {
            "model": self._model,
            "messages": [
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": IMAGE_PROMPT},
                        {
                            "type": "image_url",
                            "image_url": {"url": f"data:{mime_type};base64,{b64}"},
                        },
                    ],
                }
            ],
            **self._limits,
        }
        async with self._semaphore:
            response = await self._http.post(
                self._url, headers=self._headers, json=payload, timeout=self._timeout
            )
            if response.status_code != 200:
                raise LLMError(f"OpenAI vision returned {response.status_code}")
            data = response.json()
            choices = data.get("choices") or []
            return (choices[0].get("message", {}).get("content") or "").strip() if choices else ""


class GeminiVisionClient(BaseVisionClient):
    provider_name = "gemini"

    def __init__(self, settings: Settings, http: httpx.AsyncClient) -> None:
        key = settings.gemini_api_key.get_secret_value()
        if not key:
            raise ConfigurationError("gemini_api_key is required for Gemini vision.")
        self._http = http
        base = settings.gemini_base_url.rstrip("/")
        self._url = f"{base}/v1beta/models/{settings.gemini_vision_model}:generateContent"
        self._timeout = settings.llm_timeout_seconds
        self._max_tokens = settings.vision_max_output_tokens
        self._semaphore = asyncio.Semaphore(settings.vision_max_concurrency)
        self._headers = {
            "x-goog-api-key": key,
            "Content-Type": "application/json",
        }

    async def describe_image(self, image_bytes: bytes, mime_type: str) -> str:
        b64 = base64.b64encode(image_bytes).decode("ascii")
        payload = {
            "contents": [
                {
                    "role": "user",
                    "parts": [
                        {"text": IMAGE_PROMPT},
                        {"inlineData": {"mimeType": mime_type, "data": b64}},
                    ],
                }
            ],
            "generationConfig": {"maxOutputTokens": self._max_tokens, "temperature": 0.0},
        }
        async with self._semaphore:
            response = await self._http.post(
                self._url, headers=self._headers, json=payload, timeout=self._timeout
            )
            if response.status_code != 200:
                raise LLMError(f"Gemini vision returned {response.status_code}")
            data = response.json()
            candidates = data.get("candidates") or []
            if not candidates:
                return ""
            parts = candidates[0].get("content", {}).get("parts", [])
            return " ".join(p.get("text", "") for p in parts).strip()


class PriorityVisionClient(BaseVisionClient):
    """Describes images using configured vision providers in priority order."""

    def __init__(self, clients: list[BaseVisionClient]) -> None:
        if not clients:
            raise ConfigurationError("At least one vision provider must be configured.")
        self._clients = clients
        self.provider_name = clients[0].provider_name

    async def describe_image(self, image_bytes: bytes, mime_type: str) -> str:
        last_error: Exception | None = None
        for client in self._clients:
            try:
                text = await client.describe_image(image_bytes, mime_type)
                if text:
                    return text
            except Exception as exc:
                logger.warning(
                    "Vision provider '%s' failed (%s); trying next priority.",
                    client.provider_name,
                    exc,
                )
                last_error = exc
        if last_error:
            raise LLMError("No vision provider could read the image.") from last_error
        return ""


def create_vision_client(
    settings: Settings, http: httpx.AsyncClient
) -> PriorityVisionClient | None:
    builders = {
        "openai": OpenAIVisionClient,
        "gemini": GeminiVisionClient,
    }
    clients: list[BaseVisionClient] = []
    for name in settings.llm_provider_priority:
        builder = builders.get(name.strip().lower())
        if builder is None:
            continue
        try:
            clients.append(builder(settings, http))
        except ConfigurationError:
            continue
    return PriorityVisionClient(clients) if clients else None
