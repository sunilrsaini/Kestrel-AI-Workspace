from typing import get_args

from app.agents.base import BaseAgent, Stage
from app.core.exceptions import LLMError
from app.models.agent import AgentResult, AgentState, Table
from app.models.llm import LLMMessage, LLMRequest
from app.prompts.chart import CHART_SYSTEM
from app.schemas.chart import ChartSpec, ChartType
from app.utils.json import parse_json


class GraphAgent(BaseAgent):
    """Chooses how to draw each table. The data itself is never changed by the model."""

    name = "graph"
    description = "Draws database results as bar, line or pie charts. Choose it together with sql."
    stage = Stage.PRESENT

    async def run(self, state: AgentState) -> AgentResult:
        return AgentResult(charts=[await self._chart(state.query, t) for t in state.tables if t.rows])

    async def _chart(self, query: str, table: Table) -> ChartSpec:
        choice = {}
        request = LLMRequest(
            [
                LLMMessage("system", CHART_SYSTEM),
                LLMMessage("user", f"Question: {query}\nColumns: {table.columns}"),
            ],
            max_tokens=200,
            temperature=0.0,
        )
        try:
            parsed = parse_json(await self.llm.generate(request))
            choice = parsed if isinstance(parsed, dict) else {}
        except (LLMError, ValueError):
            pass

        numeric = [
            name
            for index, name in enumerate(table.columns)
            if all(isinstance(row[index], (int, float)) for row in table.rows)
        ]
        x = choice.get("x") if choice.get("x") in table.columns else table.columns[0]
        wanted = choice.get("y") if isinstance(choice.get("y"), list) else []
        y = [c for c in wanted if c in numeric] or [c for c in numeric if c != x]
        kind = choice.get("type") if choice.get("type") in get_args(ChartType) else "bar"
        return ChartSpec(
            type=kind if y else "table",
            title=table.title,
            x=x,
            y=y,
            columns=table.columns,
            rows=table.rows,
        )
