import logging
import shutil
from pathlib import Path
from urllib.parse import urlparse

import httpx

from app.connectors.base import BaseConnector, ConnectorConfig, ConnectorFile
from app.core.exceptions import ConfigurationError

logger = logging.getLogger(__name__)


def _safe_filename(name: str, fallback: str) -> str:
    clean = Path(name).name.strip()
    return clean if clean and clean not in {".", ".."} else fallback


class LocalConnector(BaseConnector):
    connector_type = "local"

    def __init__(self, config: ConnectorConfig) -> None:
        super().__init__(config)
        root = config.settings.get("root_path", "").strip()
        if not root:
            raise ConfigurationError("LocalConnector requires 'root_path' in settings.")
        self._root = Path(root).resolve()

    async def list_files(self) -> list[ConnectorFile]:
        if not self._root.exists():
            return []
        files: list[ConnectorFile] = []
        for path in sorted(self._root.rglob("*")):
            if path.is_file():
                rel = path.relative_to(self._root).as_posix()
                files.append(
                    ConnectorFile(
                        file_id=rel,
                        name=path.name,
                        source_id=self.config.source_id,
                        tenant=self.config.tenant,
                        size_bytes=path.stat().st_size,
                        metadata={"relative_path": rel},
                    )
                )
        return files

    async def download_file(self, file: ConnectorFile, dest_dir: Path) -> Path:
        src = (self._root / file.file_id).resolve()
        if not src.is_relative_to(self._root) or not src.is_file():
            raise FileNotFoundError(f"File not found in local connector: {file.file_id}")
        target = dest_dir / _safe_filename(file.name, "document.bin")
        shutil.copy2(src, target)
        return target


class ThirdPartyAPIConnector(BaseConnector):
    connector_type = "third_party_api"

    def __init__(self, config: ConnectorConfig, http: httpx.AsyncClient) -> None:
        super().__init__(config)
        self._http = http
        self._base_url = config.settings.get("base_url", "").rstrip("/")
        self._token = config.settings.get("api_token", "")
        if not self._base_url:
            raise ConfigurationError("ThirdPartyAPIConnector requires 'base_url'.")

    def _headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self._token}"} if self._token else {}

    async def list_files(self) -> list[ConnectorFile]:
        list_endpoint = self.config.settings.get("list_endpoint", "/files")
        resp = await self._http.get(f"{self._base_url}{list_endpoint}", headers=self._headers())
        resp.raise_for_status()
        items = resp.json()
        if isinstance(items, dict):
            items = items.get("files", [])
        return [
            ConnectorFile(
                file_id=str(item["id"]),
                name=str(item.get("name") or item["id"]),
                source_id=self.config.source_id,
                tenant=self.config.tenant,
                mime_type=str(item.get("mime_type", "")),
                size_bytes=int(item.get("size_bytes", 0)),
                download_url=str(item.get("download_url", "")),
            )
            for item in items
        ]

    async def download_file(self, file: ConnectorFile, dest_dir: Path) -> Path:
        url = file.download_url or f"{self._base_url}/files/{file.file_id}/content"
        parsed = urlparse(url)
        if parsed.scheme not in {"http", "https"}:
            raise ConfigurationError(f"Unsupported download URL scheme: {parsed.scheme}")
        target = dest_dir / _safe_filename(file.name, f"{file.file_id}.bin")
        async with self._http.stream("GET", url, headers=self._headers()) as resp:
            resp.raise_for_status()
            with target.open("wb") as handle:
                async for chunk in resp.aiter_bytes(65536):
                    handle.write(chunk)
        return target


class HTTPCloudConnector(BaseConnector):
    """Unified REST/presigned-URL connector for S3, Azure Blob, SharePoint, Confluence, and DB exports."""

    def __init__(self, config: ConnectorConfig, http: httpx.AsyncClient) -> None:
        super().__init__(config)
        self.connector_type = config.connector_type
        self._delegate = ThirdPartyAPIConnector(config, http)

    async def list_files(self) -> list[ConnectorFile]:
        return await self._delegate.list_files()

    async def download_file(self, file: ConnectorFile, dest_dir: Path) -> Path:
        return await self._delegate.download_file(file, dest_dir)


class ConnectorRegistry:
    """Resolves connected datasources for a client/tenant and downloads files to temp storage."""

    SUPPORTED_TYPES = {
        "local",
        "third_party_api",
        "s3",
        "azure_blob",
        "sharepoint",
        "confluence",
        "database",
    }

    def __init__(self, http: httpx.AsyncClient) -> None:
        self._http = http

    def resolve_connectors(self, configs: list[ConnectorConfig]) -> list[BaseConnector]:
        active: list[BaseConnector] = []
        for cfg in configs:
            if not cfg.enabled:
                continue
            ctype = cfg.connector_type.strip().lower()
            if ctype not in self.SUPPORTED_TYPES:
                logger.warning("Skipping unknown connector type '%s' for source %s", ctype, cfg.source_id)
                continue
            if ctype == "local":
                active.append(LocalConnector(cfg))
            elif ctype == "third_party_api":
                active.append(ThirdPartyAPIConnector(cfg, self._http))
            else:
                active.append(HTTPCloudConnector(cfg, self._http))
        return active
