from app.agents.base import BaseAgent
from app.llm.base import BaseLLMClient
from app.models.agent import AgentResult, AgentState, Evidence
from app.services.retrieval_service import RetrievalService


class RagAgent(BaseAgent):
    name = "rag"
    description = "Searches internal documents such as policies, architecture and guides."

    def __init__(self, llm: BaseLLMClient, retrieval: RetrievalService) -> None:
        super().__init__(llm)
        self._retrieval = retrieval

    async def run(self, state: AgentState) -> AgentResult:
        documents = await self._retrieval.retrieve(state.query, state.request, state.context)
        return AgentResult(
            evidence=[Evidence(d.id, d.source_id, d.title, d.content) for d in documents]
        )
