import asyncio
import logging
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from enum import StrEnum

from app.connectors.base import ConnectorConfig
from app.ingestion.pipeline import IngestionPipeline, IngestionReport

logger = logging.getLogger(__name__)


class JobStatus(StrEnum):
    QUEUED = "queued"
    RUNNING = "running"
    COMPLETED = "completed"
    FAILED = "failed"


@dataclass(slots=True)
class IngestionJob:
    job_id: str
    tenant: str
    run_id: str
    configs: list[ConnectorConfig]
    file_ids: set[str] | None
    status: JobStatus
    created_at: datetime
    started_at: datetime | None = None
    finished_at: datetime | None = None
    report: IngestionReport | None = None
    error: str = ""


class IngestionJobManager:
    """In-process async worker pool for non-blocking background ingestion jobs."""

    def __init__(self, pipeline: IngestionPipeline, *, concurrency: int = 2) -> None:
        self._pipeline = pipeline
        self._concurrency = max(1, concurrency)
        self._queue: asyncio.Queue[str] = asyncio.Queue()
        self._jobs: dict[str, IngestionJob] = {}
        self._workers: list[asyncio.Task[None]] = []

    async def start(self) -> None:
        if self._workers:
            return
        self._workers = [
            asyncio.create_task(self._worker_loop(i), name=f"ingest-worker-{i}")
            for i in range(self._concurrency)
        ]

    async def stop(self) -> None:
        for task in self._workers:
            task.cancel()
        if self._workers:
            await asyncio.gather(*self._workers, return_exceptions=True)
        self._workers.clear()

    def enqueue(
        self,
        *,
        tenant: str,
        run_id: str,
        configs: list[ConnectorConfig],
        file_ids: set[str] | None = None,
    ) -> IngestionJob:
        job = IngestionJob(
            job_id=str(uuid.uuid4()),
            tenant=tenant,
            run_id=run_id,
            configs=configs,
            file_ids=file_ids,
            status=JobStatus.QUEUED,
            created_at=datetime.now(UTC),
        )
        self._jobs[job.job_id] = job
        self._queue.put_nowait(job.job_id)
        return job

    def get_job(self, job_id: str, *, tenant: str) -> IngestionJob | None:
        job = self._jobs.get(job_id)
        if job is None or job.tenant != tenant:
            return None
        return job

    def list_jobs(self, *, tenant: str) -> list[IngestionJob]:
        return [job for job in self._jobs.values() if job.tenant == tenant]

    async def _worker_loop(self, worker_id: int) -> None:
        while True:
            job_id = await self._queue.get()
            job = self._jobs.get(job_id)
            if job is None:
                self._queue.task_done()
                continue
            job.status = JobStatus.RUNNING
            job.started_at = datetime.now(UTC)
            try:
                job.report = await self._pipeline.run(job.configs, file_ids=job.file_ids)
                job.status = JobStatus.COMPLETED
            except Exception as exc:
                logger.exception("Background ingestion job %s failed on worker %d", job_id, worker_id)
                job.status = JobStatus.FAILED
                job.error = str(exc)
            finally:
                job.finished_at = datetime.now(UTC)
                self._queue.task_done()
