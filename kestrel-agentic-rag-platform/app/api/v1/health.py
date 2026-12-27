from typing import Annotated

from fastapi import APIRouter, Depends

from app.api.dependencies import get_app_settings, get_database
from app.core.config import Settings
from app.core.exceptions import ConfigurationError
from app.db.database import Database

router = APIRouter(prefix="/health", tags=["health"])


@router.get("/live")
async def live() -> dict:
    return {"status": "ok"}


@router.get("/ready")
async def ready(
    settings: Annotated[Settings, Depends(get_app_settings)],
    database: Annotated[Database | None, Depends(get_database)],
) -> dict:
    if not settings.internal_public_key:
        raise ConfigurationError("Internal public key is not configured.")
    if database:
        await database.ping()
    return {"status": "ok"}
