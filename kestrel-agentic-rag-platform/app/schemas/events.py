from enum import StrEnum

from pydantic import BaseModel


class EventType(StrEnum):
    AGENT_STEP = "agent_step"
    CHUNK = "chunk"
    CHART = "chart"
    CITATIONS = "citations"
    USAGE = "usage"
    SUGGESTIONS = "suggestions"
    DONE = "done"
    ERROR = "error"


class StreamEvent(BaseModel):
    type: EventType
    data: dict
