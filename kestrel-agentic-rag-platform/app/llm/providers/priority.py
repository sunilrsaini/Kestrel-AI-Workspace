import logging
from collections.abc import AsyncIterator

import httpx

from app.core.config import Settings
from app.core.exceptions import ConfigurationError, LLMError
from app.llm.base import BaseLLMClient
from app.llm.providers.gemini import GeminiClient
from app.llm.providers.openai_compatible import OpenAICompatibleClient
from app.models.llm import LLMRequest

logger = logging.getLogger(__name__)


def _openai_settings(settings: Settings) -> Settings:
    key = settings.openai_api_key.get_secret_value() or settings.llm_api_key.get_secret_value()
    if not key:
        raise ConfigurationError("openai_api_key is required.")
    return settings.model_copy(
        update={
            "llm_base_url": settings.openai_base_url,
            "llm_api_key": key,
            "llm_model": settings.openai_chat_model,
        }
    )


def _gemini_settings(settings: Settings) -> Settings:
    key = settings.gemini_api_key.get_secret_value() or settings.llm_api_key.get_secret_value()
    if not key:
        raise ConfigurationError("gemini_api_key is required.")
    return settings.model_copy(
        update={
            "llm_base_url": settings.gemini_base_url,
            "llm_api_key": key,
            "llm_model": settings.gemini_chat_model,
        }
    )


class PriorityLLMClient(BaseLLMClient):
    """Tries OpenAI and Gemini chat providers in configured priority order."""

    def __init__(self, settings: Settings, http: httpx.AsyncClient) -> None:
        super().__init__(settings.llm_max_concurrency)
        clients: list[tuple[str, BaseLLMClient]] = []
        for name in settings.llm_provider_priority:
            key = name.strip().lower()
            try:
                if key == "openai":
                    clients.append(("openai", OpenAICompatibleClient(_openai_settings(settings), http)))
                elif key == "gemini":
                    clients.append(("gemini", GeminiClient(_gemini_settings(settings), http)))
            except ConfigurationError:
                continue
        if not clients:
            raise ConfigurationError(
                "No prioritized LLM provider (openai, gemini) is configured with an API key."
            )
        self._clients = clients

    async def _stream(self, request: LLMRequest) -> AsyncIterator[str]:
        last_error: Exception | None = None
        for name, client in self._clients:
            yielded = False
            try:
                async for chunk in client.stream(request):
                    yielded = True
                    yield chunk
                return
            except Exception as exc:
                if yielded:
                    raise
                logger.warning("LLM provider '%s' failed (%s); falling back.", name, exc)
                last_error = exc
        raise LLMError(f"All prioritized LLM providers failed: {last_error}") from last_error
