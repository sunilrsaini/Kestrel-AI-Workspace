import httpx

from app.core.config import Settings
from app.core.exceptions import ConfigurationError
from app.llm.base import BaseLLMClient
from app.llm.providers.echo import EchoClient
from app.llm.providers.gemini import GeminiClient
from app.llm.providers.openai_compatible import OpenAICompatibleClient
from app.llm.providers.priority import PriorityLLMClient

# To add a provider: subclass BaseLLMClient and register it here.
PROVIDERS: dict[str, type[BaseLLMClient]] = {
    "echo": EchoClient,
    "gemini": GeminiClient,
    "openai": OpenAICompatibleClient,
    "openai_compatible": OpenAICompatibleClient,
    "priority": PriorityLLMClient,
}


def create_llm_client(settings: Settings, http: httpx.AsyncClient) -> BaseLLMClient:
    provider = PROVIDERS.get(settings.llm_provider)
    if provider is None:
        raise ConfigurationError(f"Unknown LLM provider: {settings.llm_provider}")
    return provider(settings, http)
