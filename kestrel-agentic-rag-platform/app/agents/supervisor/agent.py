import logging

from app.agents.base import BaseAgent
from app.core.exceptions import LLMError
from app.llm.base import BaseLLMClient
from app.models.agent import AgentState
from app.models.llm import LLMMessage, LLMRequest
from app.prompts.supervisor import SUPERVISOR_SYSTEM
from app.utils.json import parse_json

logger = logging.getLogger(__name__)

FALLBACK = "rag"


class SupervisorAgent:
    def __init__(self, llm: BaseLLMClient) -> None:
        self._llm = llm

    async def plan(self, state: AgentState, agents: list[BaseAgent]) -> list[BaseAgent]:
        """Choose from the available agents only. Falls back to RAG when the choice is unusable."""
        available = {agent.name: agent for agent in agents if agent.is_available(state)}
        listing = "\n".join(f"- {a.name}: {a.description}" for a in available.values())
        request = LLMRequest(
            [
                LLMMessage("system", SUPERVISOR_SYSTEM.format(agents=listing)),
                LLMMessage("user", state.query),
            ],
            max_tokens=100,
            temperature=0.0,
        )
        try:
            names = parse_json(await self._llm.generate(request))
        except (LLMError, ValueError):
            logger.warning("Supervisor plan failed; using %s", FALLBACK)
            names = None

        chosen = []
        if isinstance(names, list):
            chosen = [available[n] for n in available if n in names]
        if not chosen and FALLBACK in available:
            chosen = [available[FALLBACK]]
        return chosen
