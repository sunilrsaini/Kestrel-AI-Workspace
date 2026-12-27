import asyncio

from app.agents.registry import build_agents
from app.agents.response.agent import ResponseAgent
from app.agents.sql.guard import is_read_only
from app.agents.supervisor.agent import SupervisorAgent
from app.agents.supervisor.query_rewriter import QueryRewriter
from app.llm.base import BaseLLMClient
from app.models.agent import Table
from app.orchestrator.orchestrator import Orchestrator
from app.repositories.in_memory import InMemoryDocumentRepository
from app.schemas.answer import AnswerRequest
from app.schemas.context import InternalContext
from app.services.retrieval_service import RetrievalService
from app.tools.base import SqlDatabaseTool, Tools


class ScriptedLLM(BaseLLMClient):
    def __init__(self, plan: str, sql: str = "SELECT team, total FROM tickets") -> None:
        super().__init__()
        self.plan, self.sql = plan, sql

    async def _stream(self, request):
        system = request.messages[0].content
        if system.startswith("Choose the agents"):
            yield self.plan
        elif system.startswith("Write one read-only SQL"):
            yield self.sql
        else:
            yield "answer"


class FakeDatabase(SqlDatabaseTool):
    source_id = "db"
    schema_description = "tickets(team, total)"

    def __init__(self) -> None:
        self.queries = []

    async def query(self, sql, *, tenant, user_id, max_rows):
        self.queries.append(sql)
        return Table("db", "Tickets", ["team", "total"], [["a", 3], ["b", 5]])


def run(llm, database, allowed=("db",)):
    agents = build_agents(llm, RetrievalService(InMemoryDocumentRepository(), 6), Tools(sql=database))
    orchestrator = Orchestrator(
        QueryRewriter(llm), SupervisorAgent(llm), agents, ResponseAgent(llm),
        max_output_tokens=100, agent_timeout_seconds=5,
    )
    request = AnswerRequest(run_id="r", question="tickets per team", source_ids=["db"])
    context = InternalContext(
        tenant="t", user_id="u", role="member", permissions=["chat:use"],
        allowed_source_ids=list(allowed), run_id="r",
    )

    async def collect():
        return [event async for event in orchestrator.run(request, context)]

    events = asyncio.run(collect())
    plan = events[0].data["agents"]
    return plan, events


def test_sql_result_is_drawn_as_a_chart():
    plan, events = run(ScriptedLLM('["graph", "sql"]'), FakeDatabase())

    assert plan == ["sql", "graph"]
    chart = next(e.data for e in events if e.type == "chart")
    assert (chart["type"], chart["x"], chart["y"]) == ("bar", "team", ["total"])
    assert events[-1].type == "done"


def test_supervisor_cannot_use_a_database_the_user_may_not_access():
    database = FakeDatabase()

    plan, _ = run(ScriptedLLM('["sql"]'), database, allowed=())

    assert plan == ["rag"]
    assert database.queries == []


def test_unusable_plan_falls_back_to_rag():
    assert run(ScriptedLLM("not json"), FakeDatabase())[0] == ["rag"]


def test_failed_agent_is_reported_and_the_answer_continues():
    database = FakeDatabase()

    _, events = run(ScriptedLLM('["sql"]', sql="DROP TABLE tickets"), database)

    assert database.queries == []
    assert any(e.data.get("status") == "error" for e in events if e.type == "agent_step")
    assert events[-1].type == "done"


def test_only_single_read_statements_are_allowed():
    assert is_read_only("SELECT * FROM t;")
    for sql in ("DELETE FROM t", "SELECT 1; DROP TABLE t", "SELECT * INTO x FROM t", "-- hi"):
        assert not is_read_only(sql)
