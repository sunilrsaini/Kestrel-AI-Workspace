"""The one place where agents are listed. Add a new agent here."""

from app.agents.api.agent import ApiAgent
from app.agents.base import BaseAgent
from app.agents.graph.agent import GraphAgent
from app.agents.rag.agent import RagAgent
from app.agents.sql.agent import SqlAgent
from app.agents.web_search.agent import WebSearchAgent
from app.llm.base import BaseLLMClient
from app.services.retrieval_service import RetrievalService
from app.tools.base import Tools


def build_agents(llm: BaseLLMClient, retrieval: RetrievalService, tools: Tools) -> list[BaseAgent]:
    return [
        RagAgent(llm, retrieval),
        WebSearchAgent(llm, tools.web_search),
        ApiAgent(llm, tools.api),
        SqlAgent(llm, tools.sql),
        GraphAgent(llm),
    ]
