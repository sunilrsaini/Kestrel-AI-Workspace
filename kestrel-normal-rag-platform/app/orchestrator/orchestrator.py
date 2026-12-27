import asyncio
import logging
from collections.abc import AsyncIterator

from app.llm.base import BaseLLMClient
from app.models.llm import LLMMessage, LLMRequest
from app.prompts.answer import ANSWER_SYSTEM, STYLES, WITH_EVIDENCE
from app.schemas.answer import AnswerRequest
from app.schemas.context import InternalContext
from app.schemas.events import EventType, StreamEvent
from app.services.retrieval_service import RetrievalService

logger = logging.getLogger(__name__)


class Orchestrator:
    """Run retrieval and answer generation in a fixed order."""

    def __init__(
        self,
        retrieval: RetrievalService,
        llm: BaseLLMClient,
        *,
        max_output_tokens: int,
    ) -> None:
        self._retrieval = retrieval
        self._llm = llm
        self._max_output_tokens = max_output_tokens

    async def run(
        self, request: AnswerRequest, context: InternalContext
    ) -> AsyncIterator[StreamEvent]:
        deadline = asyncio.get_running_loop().time() + request.limits.deadline_ms / 1000
        events = self._pipeline(request, context)
        try:
            while True:
                try:
                    remaining = max(deadline - asyncio.get_running_loop().time(), 0)
                    yield await asyncio.wait_for(anext(events), remaining)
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
        documents = await self._retrieval.retrieve(request.question, request, context)
        yield StreamEvent(
            type=EventType.AGENT_STEP,
            data={
                "id": "step-rag",
                "kind": "rag",
                "status": "completed",
                "resultCount": len(documents),
            },
        )

        if documents:
            evidence = "\n\n".join(
                f"[{number}] {doc.title}\n{doc.content}"
                for number, doc in enumerate(documents, 1)
            )
            system = ANSWER_SYSTEM.format(
                style=STYLES[request.style], evidence_rule=WITH_EVIDENCE, evidence=evidence
            )
            messages = [LLMMessage("system", system)]
            messages.extend(LLMMessage(m.role, m.content) for m in request.history)
            messages.append(LLMMessage("user", request.question))
            max_tokens = min(request.limits.max_tokens, self._max_output_tokens)
            async for text in self._llm.stream(LLMRequest(messages, max_tokens=max_tokens)):
                yield StreamEvent(type=EventType.CHUNK, data={"text": text})
        else:
            yield StreamEvent(
                type=EventType.CHUNK,
                data={"text": "No supporting source was found for this question."},
            )

        citations = [
            {"sourceId": doc.source_id, "documentId": doc.id, "title": doc.title}
            for doc in documents
        ]
        yield StreamEvent(type=EventType.CITATIONS, data={"citations": citations})
        yield StreamEvent(type=EventType.DONE, data={"runId": request.run_id})
