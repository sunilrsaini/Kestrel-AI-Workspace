from app.agents.base import BaseAgent
from app.llm.base import BaseLLMClient
from app.models.agent import AgentResult, AgentState
from app.tools.base import WebSearchTool


class WebSearchAgent(BaseAgent):
    """Sends the question outside the company, so it is off unless a tool is configured."""

    name = "web_search"
    description = "Searches the public web for current or external information."

    def __init__(self, llm: BaseLLMClient, tool: WebSearchTool | None) -> None:
        super().__init__(llm)
        self._tool = tool

    def is_available(self, state: AgentState) -> bool:
        return self._tool is not None

    async def run(self, state: AgentState) -> AgentResult:
        return AgentResult(evidence=await self._tool.search(state.query, limit=5))
