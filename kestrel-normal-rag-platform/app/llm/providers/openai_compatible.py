import json
from collections.abc import AsyncIterator
from urllib.parse import urlsplit

import httpx

from app.core.config import Settings
from app.core.exceptions import ConfigurationError
from app.llm.base import BaseLLMClient
from app.models.llm import LLMRequest


def chat_limits(url: str, max_tokens: int, temperature: float, reasoning_effort: str) -> dict:
    """OpenAI's reasoning models reject `max_tokens`; other compatible servers still expect it."""
    if urlsplit(url).hostname and urlsplit(url).hostname.endswith("api.openai.com"):
        effort = {"reasoning_effort": reasoning_effort} if reasoning_effort else {}
        return {"max_completion_tokens": max_tokens, **effort}
    return {"max_tokens": max_tokens, "temperature": temperature}

class OpenAICompatibleClient(BaseLLMClient):
    """For vLLM and other servers that expose /v1/chat/completions."""

    def __init__(self, settings: Settings, http: httpx.AsyncClient) -> None:
        super().__init__(settings.llm_max_concurrency)
        if not settings.llm_base_url or not settings.llm_model:
            raise ConfigurationError("llm_base_url and llm_model are required.")
        self._http = http
        base = settings.llm_base_url.rstrip("/")
        self._url = f"{base}/chat/completions" if base.endswith("/v1") else f"{base}/v1/chat/completions"
        self._model = settings.llm_model
        key = settings.llm_api_key.get_secret_value()
        self._headers = {"Authorization": f"Bearer {key}"} if key else {}
        self._reasoning_effort = settings.openai_reasoning_effort

    async def _stream(self, request: LLMRequest) -> AsyncIterator[str]:
        body = {
            "model": self._model,
            "messages": [{"role": m.role, "content": m.content} for m in request.messages],
            **chat_limits(
                self._url, request.max_tokens, request.temperature, self._reasoning_effort
            ),
            "stream": True,
        }
        async with self._http.stream("POST", self._url, json=body, headers=self._headers) as response:
            response.raise_for_status()
            async for line in response.aiter_lines():
                if not line.startswith("data:"):
                    continue
                payload = line[5:].strip()
                if payload == "[DONE]":
                    return
                choices = json.loads(payload).get("choices") or []
                if choices and (text := choices[0].get("delta", {}).get("content")):
                    yield text
