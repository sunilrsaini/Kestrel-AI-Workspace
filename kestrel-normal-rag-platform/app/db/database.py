from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import Settings
from app.core.exceptions import DatabaseUnavailableError


class Database:
    """The only owner of PostgreSQL connections in this process.

    Connections open on first use, are reused from a capped pool, and are closed
    by the server once they stay idle for too long.
    """

    def __init__(self, settings: Settings) -> None:
        url = make_url(settings.database_url.get_secret_value())
        timeouts = {
            "statement_timeout": settings.db_statement_timeout_seconds,
            "idle_in_transaction_session_timeout": settings.db_idle_in_transaction_timeout_seconds,
            "idle_session_timeout": settings.db_idle_timeout_seconds,
        }
        server_settings = {"application_name": settings.service_name} | {
            name: str(seconds * 1000) for name, seconds in timeouts.items() if seconds
        }
        self._engine = create_async_engine(
            url.set(drivername="postgresql+asyncpg"),
            pool_size=settings.db_pool_size,
            max_overflow=settings.db_max_overflow,
            pool_timeout=settings.db_pool_timeout_seconds,
            pool_recycle=settings.db_pool_recycle_seconds,
            # Replaces connections the server has closed, without failing the request.
            pool_pre_ping=True,
            # Reuses the newest connection, so surplus ones stay idle and get closed.
            pool_use_lifo=True,
            connect_args={
                "timeout": settings.db_connect_timeout_seconds,
                "server_settings": server_settings,
            },
        )
        self._sessions = async_sessionmaker(self._engine, expire_on_commit=False)

    @asynccontextmanager
    async def session(self) -> AsyncIterator[AsyncSession]:
        """One transaction: commits on success, rolls back on error, then frees the connection.

        Keep the block short. Never call a model or stream a response inside it.
        """
        async with self._sessions.begin() as session:
            try:
                await session.connection()
            except (SQLAlchemyError, OSError) as error:
                raise DatabaseUnavailableError("No database connection is available.") from error
            yield session

    async def ping(self) -> None:
        async with self.session() as session:
            await session.execute(text("SELECT 1"))

    async def close(self) -> None:
        await self._engine.dispose()
