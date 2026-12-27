from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from app.agents.registry import build_agents
from app.agents.response.agent import ResponseAgent
from app.agents.supervisor.agent import SupervisorAgent
from app.agents.supervisor.query_rewriter import QueryRewriter
from app.api.router import api_router
from app.core.config import Settings, get_settings
from app.core.exceptions import AppError
from app.core.logging import configure_logging
from app.db.database import Database
from app.llm.factory import create_llm_client
from app.orchestrator.orchestrator import Orchestrator
from app.repositories.base import DocumentRepository
from app.repositories.in_memory import InMemoryDocumentRepository
from app.services.answer_service import AnswerService
from app.services.retrieval_service import RetrievalService
from app.tools.base import Tools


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
            retrieval = RetrievalService(
                repository or InMemoryDocumentRepository(), settings.retrieval_top_k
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
            database = Database(settings) if settings.database_url.get_secret_value() else None
            app.state.database = database
            try:
                yield
            finally:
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
