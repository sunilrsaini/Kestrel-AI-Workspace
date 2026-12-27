from collections.abc import AsyncIterator

from app.llm.base import BaseLLMClient
from app.models.agent import AgentState
from app.models.llm import LLMMessage, LLMRequest
from app.prompts.answer import ANSWER_SYSTEM, STYLES, WITH_EVIDENCE, WITHOUT_EVIDENCE


class ResponseAgent:
    """Always runs last and streams one answer from everything the other agents found."""

    def __init__(self, llm: BaseLLMClient) -> None:
        self._llm = llm

    def stream(self, state: AgentState, max_tokens: int) -> AsyncIterator[str]:
        evidence = "\n\n".join(
            f"[{number}] {item.title}\n{item.content}"
            for number, item in enumerate(state.evidence, 1)
        )
        system = ANSWER_SYSTEM.format(
            style=STYLES[state.request.style],
            evidence_rule=WITH_EVIDENCE if state.evidence else WITHOUT_EVIDENCE,
            evidence=evidence or "(none)",
        )
        messages = [LLMMessage("system", system)]
        messages += [LLMMessage(m.role, m.content) for m in state.request.history]
        messages.append(LLMMessage("user", state.request.question))
        return self._llm.stream(LLMRequest(messages, max_tokens=max_tokens))
