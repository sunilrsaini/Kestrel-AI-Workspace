from collections.abc import AsyncIterator

import httpx

from app.core.config import Settings
from app.llm.base import BaseLLMClient
from app.models.llm import LLMRequest


class EchoClient(BaseLLMClient):
    """Offline stand-in for development and tests. It does not call a model."""

    def __init__(self, settings: Settings, http: httpx.AsyncClient) -> None:
        super().__init__(settings.llm_max_concurrency)

    async def _stream(self, request: LLMRequest) -> AsyncIterator[str]:
        yield "Echo: "
        yield request.messages[-1].content
