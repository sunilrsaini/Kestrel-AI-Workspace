import asyncio

from app.agents.base import BaseAgent
from app.llm.base import BaseLLMClient
from app.models.agent import AgentResult, AgentState, Evidence
from app.tools.base import ApiConnectorTool


class ApiAgent(BaseAgent):
    """Calls only registered connectors that the user selected and may use."""

    name = "api"
    description = "Reads current data from live business APIs."

    def __init__(self, llm: BaseLLMClient, tool: ApiConnectorTool | None) -> None:
        super().__init__(llm)
        self._tool = tool

    def _connectors(self, state: AgentState) -> dict[str, str]:
        if self._tool is None:
            return {}
        permitted = state.permitted_sources
        return {key: text for key, text in self._tool.describe().items() if key in permitted}

    def is_available(self, state: AgentState) -> bool:
        return bool(self._connectors(state))

    async def run(self, state: AgentState) -> AgentResult:
        connectors = self._connectors(state)
        responses = await asyncio.gather(
            *(self._tool.call(key, state.query) for key in connectors), return_exceptions=True
        )
        evidence = [
            Evidence(key, key, connectors[key], body)
            for key, body in zip(connectors, responses)
            if isinstance(body, str)
        ]
        if connectors and not evidence:
            raise RuntimeError("Every API connector failed.")
        return AgentResult(evidence=evidence)
