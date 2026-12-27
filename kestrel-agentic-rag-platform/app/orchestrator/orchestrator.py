import asyncio
import logging
from collections.abc import AsyncIterator

from app.agents.base import BaseAgent, Stage
from app.agents.response.agent import ResponseAgent
from app.agents.supervisor.agent import SupervisorAgent
from app.agents.supervisor.query_rewriter import QueryRewriter
from app.models.agent import AgentResult, AgentState
from app.schemas.answer import AnswerRequest
from app.schemas.context import InternalContext
from app.schemas.events import EventType, StreamEvent

logger = logging.getLogger(__name__)


def _step(name: str, status: str, **extra) -> StreamEvent:
    data = {"id": f"step-{name}", "kind": name, "status": status, **extra}
    return StreamEvent(type=EventType.AGENT_STEP, data=data)


class Orchestrator:
    """rewrite, supervisor plan, gather agents, present agents, response agent."""

    def __init__(
        self,
        rewriter: QueryRewriter,
        supervisor: SupervisorAgent,
        agents: list[BaseAgent],
        responder: ResponseAgent,
        *,
        max_output_tokens: int,
        agent_timeout_seconds: float,
    ) -> None:
        self._rewriter = rewriter
        self._supervisor = supervisor
        self._agents = agents
        self._responder = responder
        self._max_output_tokens = max_output_tokens
        self._agent_timeout = agent_timeout_seconds

    async def run(
        self, request: AnswerRequest, context: InternalContext
    ) -> AsyncIterator[StreamEvent]:
        """Enforces the run deadline and turns failures into a safe error event."""
        loop = asyncio.get_running_loop()
        deadline = loop.time() + request.limits.deadline_ms / 1000
        events = self._pipeline(request, context)
        try:
            while True:
                try:
                    yield await asyncio.wait_for(anext(events), max(deadline - loop.time(), 0))
                except StopAsyncIteration:
                    return
        except TimeoutError:
            yield StreamEvent(type=EventType.ERROR, data={"message": "The answer took too long."})
        except Exception:
            logger.exception("Answer run %s failed", request.run_id)
            yield StreamEvent(
                type=EventType.ERROR, data={"message": "The answer could not be completed."}
            )
        finally:
            await events.aclose()

    async def _pipeline(
        self, request: AnswerRequest, context: InternalContext
    ) -> AsyncIterator[StreamEvent]:
        query = await self._rewriter.run(request.question, request.history)
        state = AgentState(request, context, query)
        plan = await self._supervisor.plan(state, self._agents)
        yield _step("router", "completed", agents=[agent.name for agent in plan])

        for stage in Stage:
            tasks = [asyncio.create_task(self._run_agent(a, state)) for a in plan if a.stage == stage]
            results: list[AgentResult] = []
            try:
                for next_done in asyncio.as_completed(tasks):
                    name, result = await next_done
                    if result is None:
                        yield _step(name, "error")
                        continue
                    results.append(result)
                    yield _step(name, "completed", resultCount=len(result.evidence or result.charts))
                    for chart in result.charts:
                        yield StreamEvent(type=EventType.CHART, data=chart.model_dump())
            finally:
                for task in tasks:
                    task.cancel()
            for result in results:
                state.add(result)

        max_tokens = min(request.limits.max_tokens, self._max_output_tokens)
        async for text in self._responder.stream(state, max_tokens):
            yield StreamEvent(type=EventType.CHUNK, data={"text": text})

        citations = [
            {"sourceId": e.source_id, "documentId": e.id, "title": e.title} for e in state.evidence
        ]
        yield StreamEvent(type=EventType.CITATIONS, data={"citations": citations})
        yield StreamEvent(type=EventType.DONE, data={"runId": request.run_id})

    async def _run_agent(
        self, agent: BaseAgent, state: AgentState
    ) -> tuple[str, AgentResult | None]:
        """One failing or slow agent must not stop the others."""
        try:
            return agent.name, await asyncio.wait_for(agent.run(state), self._agent_timeout)
        except Exception:
            logger.exception("Agent %s failed in run %s", agent.name, state.request.run_id)
            return agent.name, None
