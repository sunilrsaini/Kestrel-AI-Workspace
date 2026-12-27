import json

from app.schemas.events import StreamEvent


def to_sse(event: StreamEvent) -> str:
    return f"event: {event.type}\ndata: {json.dumps(event.data)}\n\n"
