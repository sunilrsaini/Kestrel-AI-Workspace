from pydantic import BaseModel, ConfigDict, Field


class ConnectorInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source_id: str = Field(min_length=1)
    connector_type: str = Field(min_length=1)
    enabled: bool = True
    settings: dict[str, str] = Field(default_factory=dict)


class IngestRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    run_id: str = Field(min_length=1)
    connectors: list[ConnectorInput] = Field(min_length=1)
    file_ids: list[str] = Field(default_factory=list)


class IngestResponse(BaseModel):
    connectors_resolved: int
    files_processed: int
    images_extracted: int
    chunks_indexed: int
    embedding_provider: str
    vector_store: str
    errors: list[str] = Field(default_factory=list)
