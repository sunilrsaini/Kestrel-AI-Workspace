from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

Style = Literal["balanced", "concise", "technical"]


class HistoryMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class Limits(BaseModel):
    max_tokens: int = Field(default=20_000, gt=0)
    deadline_ms: int = Field(default=60_000, gt=0)


class AnswerRequest(BaseModel):
    """Body of POST /internal/v1/answers. Identity travels in the signed header only."""

    model_config = ConfigDict(extra="forbid")

    run_id: str
    question: str = Field(min_length=1, max_length=20_000)
    history: list[HistoryMessage] = Field(default_factory=list, max_length=8)
    source_ids: list[str] = Field(default_factory=list)
    document_ids: list[str] = Field(default_factory=list)
    style: Style = "balanced"
    limits: Limits = Field(default_factory=Limits)
