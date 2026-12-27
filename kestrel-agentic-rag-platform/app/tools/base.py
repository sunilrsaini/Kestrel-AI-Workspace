"""Interfaces to outside systems. An agent is offered only when its tool is configured."""

from abc import ABC, abstractmethod
from dataclasses import dataclass

from app.models.agent import Evidence, Table


class WebSearchTool(ABC):
    @abstractmethod
    async def search(self, query: str, limit: int) -> list[Evidence]: ...


class ApiConnectorTool(ABC):
    @abstractmethod
    def describe(self) -> dict[str, str]:
        """Registered connector ids and what each one returns."""

    @abstractmethod
    async def call(self, connector_id: str, query: str) -> str:
        """Call a registered, read-only connector."""


class SqlDatabaseTool(ABC):
    source_id: str
    schema_description: str

    @abstractmethod
    async def query(self, sql: str, *, tenant: str, user_id: str, max_rows: int) -> Table:
        """Run with a read-only account that limits rows to this tenant and user."""


@dataclass(frozen=True, slots=True)
class Tools:
    web_search: WebSearchTool | None = None
    api: ApiConnectorTool | None = None
    sql: SqlDatabaseTool | None = None
