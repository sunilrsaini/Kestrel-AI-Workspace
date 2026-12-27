from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from app.api.router import api_router
from app.core.config import Settings, get_settings
from app.core.exceptions import AppError
from app.db.database import Database


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        database = Database(settings) if settings.database_url.get_secret_value() else None
        app.state.database = database
        try:
            yield
        finally:
            if database:
                await database.close()

    app = FastAPI(title=settings.service_name, lifespan=lifespan)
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
