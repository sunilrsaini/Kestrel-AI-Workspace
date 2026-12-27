from typing import Annotated

from fastapi import APIRouter, Depends

from app.api.dependencies import get_context, get_ingestion_pipeline
from app.connectors.base import ConnectorConfig
from app.core.exceptions import PermissionDeniedError
from app.ingestion.pipeline import IngestionPipeline
from app.schemas.context import InternalContext
from app.schemas.ingestion import IngestRequest, IngestResponse

router = APIRouter()


@router.post("/ingest", response_model=IngestResponse)
async def ingest_documents(
    body: IngestRequest,
    context: Annotated[InternalContext, Depends(get_context)],
    pipeline: Annotated[IngestionPipeline, Depends(get_ingestion_pipeline)],
) -> IngestResponse:
    if context.run_id != body.run_id:
        raise PermissionDeniedError("run_id does not match signed context.")

    allowed = set(context.allowed_source_ids)
    configs = [
        ConnectorConfig(
            source_id=c.source_id,
            connector_type=c.connector_type,
            tenant=context.tenant,
            enabled=c.enabled,
            settings=c.settings,
        )
        for c in body.connectors
        if c.source_id in allowed
    ]
    report = await pipeline.run(configs, file_ids=set(body.file_ids) or None)
    return IngestResponse(
        connectors_resolved=report.connectors_resolved,
        files_processed=report.files_processed,
        images_extracted=report.images_extracted,
        chunks_indexed=report.chunks_indexed,
        embedding_provider=report.embedding_provider,
        vector_store=report.vector_store,
        errors=report.errors,
    )
