import asyncio
import json
from abc import ABC, abstractmethod
from collections.abc import AsyncIterator

import httpx

from app.core.exceptions import LLMError
from app.models.llm import LLMRequest


class BaseLLMClient(ABC):
    """Common entry point for every provider. Callers use only `stream` and `generate`."""

    def __init__(self, max_concurrency: int = 32) -> None:
        self._slots = asyncio.Semaphore(max_concurrency)

    async def stream(self, request: LLMRequest) -> AsyncIterator[str]:
        async with self._slots:
            try:
                async for text in self._stream(request):
                    yield text
            except (httpx.HTTPError, json.JSONDecodeError, KeyError, IndexError) as error:
                raise LLMError("The model provider request failed.") from error

    async def generate(self, request: LLMRequest) -> str:
        return "".join([text async for text in self.stream(request)])

    @abstractmethod
    def _stream(self, request: LLMRequest) -> AsyncIterator[str]:
        """Provider-specific streaming call."""
