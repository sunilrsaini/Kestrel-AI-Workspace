from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class IngestRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    run_id: str = Field(min_length=1)
    # Empty means every configured source the caller may access.
    source_ids: list[str] = Field(default_factory=list)
    file_ids: list[str] = Field(default_factory=list)


class IngestResponse(BaseModel):
    connectors_resolved: int
    files_processed: int
    images_extracted: int
    chunks_indexed: int
    documents_removed: int
    embedding_provider: str
    vector_store: str
    errors: list[str] = Field(default_factory=list)


class IngestJobResponse(BaseModel):
    job_id: str
    status: str
    created_at: datetime
    started_at: datetime | None = None
    finished_at: datetime | None = None
    report: IngestResponse | None = None
    error: str = ""
