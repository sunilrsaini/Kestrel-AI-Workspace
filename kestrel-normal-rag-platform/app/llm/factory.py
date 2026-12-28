import logging

import httpx

from app.core.config import Settings
from app.core.exceptions import ConfigurationError
from app.llm.base import BaseLLMClient
from app.llm.providers.echo import EchoClient
from app.llm.providers.gemini import GeminiClient
from app.llm.providers.openai_compatible import OpenAICompatibleClient
from app.llm.providers.priority import PriorityLLMClient

logger = logging.getLogger(__name__)

# To add a provider: subclass BaseLLMClient and register it here.
PROVIDERS: dict[str, type[BaseLLMClient]] = {
    "echo": EchoClient,
    "gemini": GeminiClient,
    "openai": OpenAICompatibleClient,
    "openai_compatible": OpenAICompatibleClient,
    "priority": PriorityLLMClient,
}


def create_llm_client(settings: Settings, http: httpx.AsyncClient) -> BaseLLMClient:
    name = settings.llm_provider
    if name == "auto":
        has_key = any(
            key.get_secret_value() for key in (settings.openai_api_key, settings.gemini_api_key)
        )
        name = "priority" if has_key else "echo"
        if not has_key:
            logger.warning("No OpenAI or Gemini key is set; answers come from the echo stub.")
    provider = PROVIDERS.get(name)
    if provider is None:
        raise ConfigurationError(f"Unknown LLM provider: {name}")
    return provider(settings, http)
