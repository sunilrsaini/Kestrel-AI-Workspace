import asyncio

import httpx
import pytest

from app.core.config import Settings
from app.core.exceptions import ConfigurationError, LLMError
from app.llm.factory import create_llm_client
from app.models.llm import LLMMessage, LLMRequest

REQUEST = LLMRequest([LLMMessage("user", "hi")], max_tokens=10)


def run(settings, handler):
    async def call():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
            return await create_llm_client(settings, http).generate(REQUEST)

    return asyncio.run(call())


def settings(**values):
    return Settings(_env_file=None, llm_model="m", llm_api_key="k", **values)


def test_openai_compatible_stream_is_joined():
    body = (
        'data: {"choices":[{"delta":{"content":"Hel"}}]}\n\n'
        'data: {"choices":[{"delta":{"content":"lo"}}]}\n\n'
        "data: [DONE]\n\n"
    )
    config = settings(llm_provider="openai_compatible", llm_base_url="http://model")

    assert run(config, lambda request: httpx.Response(200, text=body)) == "Hello"


def test_gemini_stream_is_joined():
    body = 'data: {"candidates":[{"content":{"parts":[{"text":"Hello"}]}}]}\n\n'

    assert run(settings(llm_provider="gemini"), lambda r: httpx.Response(200, text=body)) == "Hello"


def test_provider_failure_becomes_llm_error():
    with pytest.raises(LLMError):
        run(settings(llm_provider="gemini"), lambda request: httpx.Response(500))


def test_unknown_provider_is_refused():
    with pytest.raises(ConfigurationError):
        run(settings(llm_provider="nope"), lambda request: httpx.Response(200))
