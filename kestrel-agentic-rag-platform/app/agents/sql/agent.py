from app.agents.base import BaseAgent
from app.agents.sql.guard import is_read_only
from app.llm.base import BaseLLMClient
from app.models.agent import AgentResult, AgentState, Evidence
from app.models.llm import LLMMessage, LLMRequest
from app.prompts.sql import SQL_SYSTEM
from app.tools.base import SqlDatabaseTool

MAX_ROWS = 200


class SqlAgent(BaseAgent):
    name = "sql"
    description = "Queries the database for counts, totals, lists and trends."

    def __init__(self, llm: BaseLLMClient, tool: SqlDatabaseTool | None) -> None:
        super().__init__(llm)
        self._tool = tool

    def is_available(self, state: AgentState) -> bool:
        return self._tool is not None and self._tool.source_id in state.permitted_sources

    async def run(self, state: AgentState) -> AgentResult:
        system = SQL_SYSTEM.format(schema=self._tool.schema_description)
        sql = await self.llm.generate(
            LLMRequest(
                [LLMMessage("system", system), LLMMessage("user", state.query)],
                max_tokens=500,
                temperature=0.0,
            )
        )
        sql = sql.strip().removeprefix("```sql").removeprefix("```").removesuffix("```").strip()
        if not is_read_only(sql):
            raise ValueError("Generated SQL is not a single read-only statement.")

        table = await self._tool.query(
            sql, tenant=state.context.tenant, user_id=state.context.user_id, max_rows=MAX_ROWS
        )
        text = "\n".join(
            " | ".join(map(str, row)) for row in [table.columns, *table.rows[:MAX_ROWS]]
        )
        return AgentResult(
            evidence=[Evidence("sql-result", table.source_id, table.title, text)], tables=[table]
        )
