from typing import Annotated

from fastapi import Depends, Header, Request

from app.core.config import Settings
from app.core.exceptions import AuthenticationError
from app.core.security import verify_context
from app.db.database import Database
from app.ingestion.pipeline import IngestionPipeline
from app.schemas.context import InternalContext
from app.services.answer_service import AnswerService
from app.workers.ingestion_worker import IngestionJobManager


def get_app_settings(request: Request) -> Settings:
    return request.app.state.settings


def get_answer_service(request: Request) -> AnswerService:
    return request.app.state.answer_service


def get_ingestion_pipeline(request: Request) -> IngestionPipeline:
    return request.app.state.ingestion_pipeline


def get_ingestion_job_manager(request: Request) -> IngestionJobManager:
    return request.app.state.ingestion_jobs


def get_database(request: Request) -> Database | None:
    return request.app.state.database


def get_context(
    settings: Annotated[Settings, Depends(get_app_settings)],
    x_internal_context: Annotated[str | None, Header()] = None,
) -> InternalContext:
    if not x_internal_context:
        raise AuthenticationError("X-Internal-Context header is required.")
    return verify_context(x_internal_context, settings.internal_public_key)
