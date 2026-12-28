from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from app.agents.registry import build_agents
from app.agents.response.agent import ResponseAgent
from app.agents.supervisor.agent import SupervisorAgent
from app.agents.supervisor.query_rewriter import QueryRewriter
from app.api.router import api_router
from app.connectors.registry import ConnectorRegistry
from app.core.config import Settings, get_settings
from app.core.exceptions import AppError
from app.core.logging import configure_logging
from app.db.database import Database
from app.ingestion.parsing.router import DocumentParser
from app.ingestion.pipeline import IngestionPipeline
from app.llm.embeddings import create_embedding_client
from app.llm.factory import create_llm_client
from app.llm.vision import create_vision_client
from app.orchestrator.orchestrator import Orchestrator
from app.repositories.base import DocumentRepository
from app.repositories.factory import create_document_repository
from app.retrieval.reranker import create_reranker
from app.services.answer_service import AnswerService
from app.services.retrieval_service import RetrievalService
from app.tools.base import Tools
from app.workers.ingestion_worker import IngestionJobManager


def create_app(
    settings: Settings | None = None,
    repository: DocumentRepository | None = None,
    tools: Tools | None = None,
) -> FastAPI:
    settings = settings or get_settings()
    configure_logging(settings.log_level)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        # One pooled HTTP client for the whole process.
        async with httpx.AsyncClient(timeout=settings.llm_timeout_seconds) as http:
            llm = create_llm_client(settings, http)
            embeddings = create_embedding_client(settings, http)
            vision = create_vision_client(settings, http)
            repo = repository or create_document_repository(settings, http, embeddings)
            reranker = create_reranker(settings, http, llm)

            retrieval = RetrievalService(
                repo,
                settings.retrieval_top_k,
                reranker=reranker,
                candidate_multiplier=settings.rerank_candidate_multiplier,
            )
            app.state.answer_service = AnswerService(
                Orchestrator(
                    QueryRewriter(llm),
                    SupervisorAgent(llm),
                    build_agents(llm, retrieval, tools or Tools()),
                    ResponseAgent(llm),
                    max_output_tokens=settings.llm_max_output_tokens,
                    agent_timeout_seconds=settings.agent_timeout_seconds,
                )
            )
            pipeline = IngestionPipeline(
                settings=settings,
                connectors=ConnectorRegistry(http, settings.ingestion_max_file_bytes),
                parser=DocumentParser(
                    max_file_bytes=settings.ingestion_max_file_bytes,
                    parse_images=settings.ingestion_parse_images,
                    vision_client=vision,
                    max_images=settings.ingestion_max_images_per_file,
                    image_concurrency=settings.vision_max_concurrency,
                    parser_backend=settings.parser_backend,
                    unstructured_strategy=settings.unstructured_strategy,
                    unstructured_api_url=settings.unstructured_api_url,
                    unstructured_api_key=settings.unstructured_api_key.get_secret_value(),
                ),
                embeddings=embeddings,
                repository=repo,
            )
            app.state.ingestion_pipeline = pipeline
            job_manager = IngestionJobManager(
                pipeline, concurrency=settings.ingestion_worker_concurrency
            )
            await job_manager.start()
            app.state.ingestion_jobs = job_manager
            database = Database(settings) if settings.database_url.get_secret_value() else None
            app.state.database = database
            try:
                yield
            finally:
                await job_manager.stop()
                if database:
                    await database.close()

    app = FastAPI(title=settings.service_name, lifespan=lifespan)
    app.state.settings = settings
    app.include_router(api_router)

    @app.exception_handler(AppError)
    async def handle_app_error(request: Request, error: AppError) -> JSONResponse:
        return JSONResponse(
            {"type": "about:blank", "title": error.title, "status": error.status_code},
            status_code=error.status_code,
            media_type="application/problem+json",
        )

    return app


app = create_app()
