from abc import ABC, abstractmethod
from enum import IntEnum

from app.llm.base import BaseLLMClient
from app.models.agent import AgentResult, AgentState


class Stage(IntEnum):
    """Agents in one stage run in parallel. A later stage sees earlier results."""

    GATHER = 1
    PRESENT = 2


class BaseAgent(ABC):
    """An agent has one job and reaches models only through BaseLLMClient."""

    name: str
    description: str
    stage: Stage = Stage.GATHER

    def __init__(self, llm: BaseLLMClient) -> None:
        self.llm = llm

    def is_available(self, state: AgentState) -> bool:
        return True

    @abstractmethod
    async def run(self, state: AgentState) -> AgentResult: ...
