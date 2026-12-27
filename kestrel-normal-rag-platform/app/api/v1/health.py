from typing import Annotated

from fastapi import APIRouter, Depends

from app.api.dependencies import get_app_settings
from app.core.config import Settings
from app.core.exceptions import ConfigurationError

router = APIRouter(prefix="/health", tags=["health"])


@router.get("/live")
async def live() -> dict:
    return {"status": "ok"}


@router.get("/ready")
async def ready(settings: Annotated[Settings, Depends(get_app_settings)]) -> dict:
    if not settings.internal_public_key:
        raise ConfigurationError("Internal public key is not configured.")
    return {"status": "ok"}
