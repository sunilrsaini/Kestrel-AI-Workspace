import json
import re
from pathlib import Path

from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.connectors.base import BaseConnector, ConnectorConfig, ConnectorFile
from app.core.exceptions import ConfigurationError, PermissionDeniedError

_FORBIDDEN_SQL = re.compile(
    r"\b(insert|update|delete|drop|alter|create|truncate|grant|revoke|exec|execute)\b",
    re.IGNORECASE,
)


class DatabaseConnector(BaseConnector):
    """Native SQLAlchemy async read-only connector exporting query rows to JSON in temp storage."""

    connector_type = "database"

    def __init__(self, config: ConnectorConfig) -> None:
        super().__init__(config)
        s = config.settings
        self._dsn = s.get("connection_url", "").strip()
        self._query = s.get("query", "").strip()
        self._table = s.get("table", "").strip()
        self._limit = int(s.get("row_limit", "1000"))
        if not self._dsn:
            raise ConfigurationError("DatabaseConnector requires connection_url.")
        if not self._query and not self._table:
            raise ConfigurationError("DatabaseConnector requires either query or table.")
        if self._query:
            if not self._query.lstrip().lower().startswith("select") or _FORBIDDEN_SQL.search(self._query):
                raise PermissionDeniedError("DatabaseConnector only permits read-only SELECT queries.")
        elif not re.fullmatch(r"[a-zA-Z_][a-zA-Z0-9_.]*", self._table):
            raise PermissionDeniedError("Invalid table identifier in DatabaseConnector.")

    async def list_files(self) -> list[ConnectorFile]:
        return [
            ConnectorFile(
                file_id=f"{self.config.source_id}_rows",
                name=f"{self.config.source_id}.json",
                source_id=self.config.source_id,
                tenant=self.config.tenant,
                mime_type="application/json",
            )
        ]

    async def download_file(self, file: ConnectorFile, dest_dir: Path) -> Path:
        sql = self._query or f"SELECT * FROM {self._table} LIMIT {self._limit}"
        engine = create_async_engine(self._dsn)
        try:
            async with engine.connect() as conn:
                result = await conn.execute(text(sql))
                rows = [dict(row._mapping) for row in result.fetchmany(self._limit)]
        finally:
            await engine.dispose()

        target = dest_dir / (Path(file.name).name or f"{self.config.source_id}.json")
        target.write_text(json.dumps(rows, default=str, ensure_ascii=False, indent=2), encoding="utf-8")
        return target
