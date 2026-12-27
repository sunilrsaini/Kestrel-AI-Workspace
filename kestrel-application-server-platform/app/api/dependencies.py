from fastapi import Request

from app.db.database import Database


def get_database(request: Request) -> Database | None:
    return request.app.state.database
