from typing import Annotated

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse

from app.api.dependencies import get_answer_service, get_context
from app.schemas.answer import AnswerRequest
from app.schemas.context import InternalContext
from app.services.answer_service import AnswerService
from app.utils.sse import to_sse

router = APIRouter(tags=["answers"])


@router.post("/answers")
async def create_answer(
    body: AnswerRequest,
    context: Annotated[InternalContext, Depends(get_context)],
    service: Annotated[AnswerService, Depends(get_answer_service)],
) -> StreamingResponse:
    # Checked before streaming starts so that refusals keep their HTTP status.
    service.authorize(body, context)
    return StreamingResponse(
        (to_sse(event) async for event in service.answer(body, context)),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
