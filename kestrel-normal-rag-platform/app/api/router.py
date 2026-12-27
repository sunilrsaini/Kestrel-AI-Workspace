from fastapi import APIRouter

from app.api.v1 import answers, health

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(answers.router, prefix="/internal/v1")
