import json
from collections.abc import AsyncIterator

import httpx

from app.core.config import Settings
from app.core.exceptions import ConfigurationError
from app.llm.base import BaseLLMClient
from app.models.llm import LLMRequest

DEFAULT_URL = "https://generativelanguage.googleapis.com"


class GeminiClient(BaseLLMClient):
    def __init__(self, settings: Settings, http: httpx.AsyncClient) -> None:
        super().__init__(settings.llm_max_concurrency)
        key = settings.llm_api_key.get_secret_value()
        if not key or not settings.llm_model:
            raise ConfigurationError("llm_api_key and llm_model are required.")
        base = (settings.llm_base_url or DEFAULT_URL).rstrip("/")
        self._http = http
        self._url = f"{base}/v1beta/models/{settings.llm_model}:streamGenerateContent?alt=sse"
        self._headers = {"x-goog-api-key": key}

    async def _stream(self, request: LLMRequest) -> AsyncIterator[str]:
        body: dict = {
            "contents": [
                {"role": "model" if m.role == "assistant" else "user", "parts": [{"text": m.content}]}
                for m in request.messages
                if m.role != "system"
            ],
            "generationConfig": {
                "maxOutputTokens": request.max_tokens,
                "temperature": request.temperature,
            },
        }
        system = "\n".join(m.content for m in request.messages if m.role == "system")
        if system:
            body["systemInstruction"] = {"parts": [{"text": system}]}

        async with self._http.stream("POST", self._url, json=body, headers=self._headers) as response:
            response.raise_for_status()
            async for line in response.aiter_lines():
                if not line.startswith("data:"):
                    continue
                for candidate in json.loads(line[5:]).get("candidates", []):
                    for part in candidate.get("content", {}).get("parts", []):
                        if text := part.get("text"):
                            yield text
