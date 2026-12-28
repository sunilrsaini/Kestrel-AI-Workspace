from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status

from app.api.dependencies import (
    get_app_settings,
    get_context,
    get_ingestion_job_manager,
    get_ingestion_pipeline,
)
from app.connectors.base import ConnectorConfig
from app.core.config import Settings
from app.core.exceptions import PermissionDeniedError
from app.ingestion.pipeline import IngestionPipeline, IngestionReport
from app.schemas.context import InternalContext
from app.schemas.ingestion import IngestJobResponse, IngestRequest, IngestResponse
from app.workers.ingestion_worker import IngestionJob, IngestionJobManager

router = APIRouter()


def _resolve_configs(
    body: IngestRequest, context: InternalContext, settings: Settings
) -> list[ConnectorConfig]:
    if "knowledge:ingest" not in context.permissions:
        raise PermissionDeniedError("knowledge:ingest is required.")
    if context.run_id != body.run_id:
        raise PermissionDeniedError("run_id does not match signed context.")

    wanted = set(context.allowed_source_ids)
    if body.source_ids:
        wanted &= set(body.source_ids)
    return [
        ConnectorConfig(
            source_id=c.source_id,
            connector_type=c.type,
            tenant=c.tenant,
            enabled=c.enabled,
            settings=c.settings,
            sync_deletions=c.type == "local" if c.sync_deletions is None else c.sync_deletions,
        )
        for c in settings.connectors
        if c.tenant == context.tenant and c.source_id in wanted
    ]


def _to_ingest_response(report: IngestionReport) -> IngestResponse:
    return IngestResponse(
        connectors_resolved=report.connectors_resolved,
        files_processed=report.files_processed,
        images_extracted=report.images_extracted,
        chunks_indexed=report.chunks_indexed,
        documents_removed=report.documents_removed,
        embedding_provider=report.embedding_provider,
        vector_store=report.vector_store,
        errors=report.errors,
    )


def _to_job_response(job: IngestionJob) -> IngestJobResponse:
    return IngestJobResponse(
        job_id=job.job_id,
        status=str(job.status),
        created_at=job.created_at,
        started_at=job.started_at,
        finished_at=job.finished_at,
        report=_to_ingest_response(job.report) if job.report else None,
        error=job.error,
    )


@router.post("/ingest", response_model=IngestResponse)
async def ingest_documents(
    body: IngestRequest,
    context: Annotated[InternalContext, Depends(get_context)],
    pipeline: Annotated[IngestionPipeline, Depends(get_ingestion_pipeline)],
    settings: Annotated[Settings, Depends(get_app_settings)],
) -> IngestResponse:
    configs = _resolve_configs(body, context, settings)
    report = await pipeline.run(configs, file_ids=set(body.file_ids) or None)
    return _to_ingest_response(report)


@router.post(
    "/ingest/jobs",
    response_model=IngestJobResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def enqueue_ingestion_job(
    body: IngestRequest,
    context: Annotated[InternalContext, Depends(get_context)],
    jobs: Annotated[IngestionJobManager, Depends(get_ingestion_job_manager)],
    settings: Annotated[Settings, Depends(get_app_settings)],
) -> IngestJobResponse:
    configs = _resolve_configs(body, context, settings)
    job = jobs.enqueue(
        tenant=context.tenant,
        run_id=body.run_id,
        configs=configs,
        file_ids=set(body.file_ids) or None,
    )
    return _to_job_response(job)


@router.get("/ingest/jobs", response_model=list[IngestJobResponse])
async def list_ingestion_jobs(
    context: Annotated[InternalContext, Depends(get_context)],
    jobs: Annotated[IngestionJobManager, Depends(get_ingestion_job_manager)],
) -> list[IngestJobResponse]:
    return [_to_job_response(job) for job in jobs.list_jobs(tenant=context.tenant)]


@router.get("/ingest/jobs/{job_id}", response_model=IngestJobResponse)
async def get_ingestion_job(
    job_id: str,
    context: Annotated[InternalContext, Depends(get_context)],
    jobs: Annotated[IngestionJobManager, Depends(get_ingestion_job_manager)],
) -> IngestJobResponse:
    job = jobs.get_job(job_id, tenant=context.tenant)
    if job is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ingestion job not found.")
    return _to_job_response(job)
