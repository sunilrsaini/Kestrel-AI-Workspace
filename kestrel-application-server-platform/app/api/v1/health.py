from typing import Annotated

from fastapi import APIRouter, Depends

from app.api.dependencies import get_database
from app.db.database import Database

router = APIRouter(prefix="/health", tags=["health"])


@router.get("/live")
async def live() -> dict:
    return {"status": "ok"}


@router.get("/ready")
async def ready(database: Annotated[Database | None, Depends(get_database)]) -> dict:
    if database:
        await database.ping()
    return {"status": "ok"}
