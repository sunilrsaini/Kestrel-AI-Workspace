from app.llm.base import BaseLLMClient
from app.models.llm import LLMMessage, LLMRequest
from app.prompts.rewrite import REWRITE_SYSTEM
from app.schemas.answer import HistoryMessage


class QueryRewriter:
    def __init__(self, llm: BaseLLMClient) -> None:
        self._llm = llm

    async def run(self, question: str, history: list[HistoryMessage]) -> str:
        if not history:
            return question
        messages = [LLMMessage("system", REWRITE_SYSTEM)]
        messages += [LLMMessage(m.role, m.content) for m in history]
        messages.append(LLMMessage("user", question))
        rewritten = await self._llm.generate(LLMRequest(messages, max_tokens=200, temperature=0.0))
        return rewritten.strip() or question
