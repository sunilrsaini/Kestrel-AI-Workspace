from collections.abc import AsyncIterator

from app.core.exceptions import PermissionDeniedError
from app.orchestrator.orchestrator import Orchestrator
from app.schemas.answer import AnswerRequest
from app.schemas.context import InternalContext
from app.schemas.events import StreamEvent


class AnswerService:
    """Business rules for who may ask. The orchestrator does the work."""

    def __init__(self, orchestrator: Orchestrator) -> None:
        self._orchestrator = orchestrator

    def authorize(self, request: AnswerRequest, context: InternalContext) -> None:
        if "chat:use" not in context.permissions:
            raise PermissionDeniedError("chat:use is required.")
        if context.run_id != request.run_id:
            raise PermissionDeniedError("The signed context belongs to another run.")

    def answer(
        self, request: AnswerRequest, context: InternalContext
    ) -> AsyncIterator[StreamEvent]:
        return self._orchestrator.run(request, context)
