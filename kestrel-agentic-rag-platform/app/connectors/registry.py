import asyncio
import shutil
from pathlib import Path
from urllib.parse import quote, urljoin, urlsplit

import httpx

from app.connectors.azure_blob.connector import AzureBlobConnector
from app.connectors.base import BaseConnector, ConnectorConfig, ConnectorFile
from app.connectors.confluence.connector import ConfluenceConnector
from app.connectors.database.connector import DatabaseConnector
from app.connectors.s3.connector import S3Connector
from app.connectors.sharepoint.connector import SharePointConnector
from app.core.exceptions import ConfigurationError

DEFAULT_MAX_FILE_BYTES = 50 * 1024 * 1024


def _origin(url: str) -> tuple[str, str, int | None]:
    parts = urlsplit(url)
    default_port = {"http": 80, "https": 443}.get(parts.scheme)
    return parts.scheme, (parts.hostname or "").lower(), parts.port or default_port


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
        return await asyncio.to_thread(self._list)

    def _list(self) -> list[ConnectorFile]:
        # A missing folder is an error: treating it as empty would delete its indexed documents.
        if not self._root.is_dir():
            raise FileNotFoundError("The local connector folder does not exist.")
        files: list[ConnectorFile] = []
        for path in sorted(self._root.rglob("*")):
            relative = path.relative_to(self._root)
            if any(part.startswith(".") for part in relative.parts):
                continue
            if path.is_file() and path.resolve().is_relative_to(self._root):
                rel = relative.as_posix()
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
        await asyncio.to_thread(shutil.copy2, src, target)
        return target


class ThirdPartyAPIConnector(BaseConnector):
    connector_type = "third_party_api"

    def __init__(
        self,
        config: ConnectorConfig,
        http: httpx.AsyncClient,
        max_file_bytes: int = DEFAULT_MAX_FILE_BYTES,
    ) -> None:
        super().__init__(config)
        self._http = http
        self._max_file_bytes = max_file_bytes
        self._base_url = config.settings.get("base_url", "").rstrip("/")
        self._token = config.settings.get("api_token", "")
        # Extra hosts that serve files, for example presigned storage URLs (comma separated).
        self._download_hosts = {
            host.strip().lower()
            for host in config.settings.get("allowed_download_hosts", "").split(",")
            if host.strip()
        }
        if not self._base_url:
            raise ConfigurationError("ThirdPartyAPIConnector requires 'base_url'.")

    def _headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self._token}"} if self._token else {}

    def _download_request(self, file: ConnectorFile) -> tuple[str, dict[str, str]]:
        if not file.download_url:
            path = f"/files/{quote(file.file_id, safe='')}/content"
            return f"{self._base_url}{path}", self._headers()
        url = urljoin(f"{self._base_url}/", file.download_url)
        if _origin(url) == _origin(self._base_url):
            return url, self._headers()
        scheme, host, _ = _origin(url)
        if scheme != "https" or host not in self._download_hosts:
            raise ConfigurationError(f"Download host is not allowed: {host}")
        return url, {}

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
        url, headers = self._download_request(file)
        target = dest_dir / _safe_filename(file.name, "document.bin")
        async with self._http.stream("GET", url, headers=headers, follow_redirects=False) as resp:
            resp.raise_for_status()
            received = 0
            with target.open("wb") as handle:
                async for chunk in resp.aiter_bytes(65536):
                    received += len(chunk)
                    if received > self._max_file_bytes:
                        raise ValueError("File exceeds the maximum allowed size.")
                    handle.write(chunk)
        return target


class HTTPCloudConnector(BaseConnector):
    """For S3, Azure Blob, SharePoint, Confluence and databases behind a REST file gateway.

    It does not speak those services' native APIs.
    """

    def __init__(
        self,
        config: ConnectorConfig,
        http: httpx.AsyncClient,
        max_file_bytes: int = DEFAULT_MAX_FILE_BYTES,
    ) -> None:
        super().__init__(config)
        self.connector_type = config.connector_type
        self._delegate = ThirdPartyAPIConnector(config, http, max_file_bytes)

    async def list_files(self) -> list[ConnectorFile]:
        return await self._delegate.list_files()

    async def download_file(self, file: ConnectorFile, dest_dir: Path) -> Path:
        return await self._delegate.download_file(file, dest_dir)


class ConnectorRegistry:
    """Builds the connector for each configured datasource."""

    def __init__(
        self, http: httpx.AsyncClient, max_file_bytes: int = DEFAULT_MAX_FILE_BYTES
    ) -> None:
        self._http = http
        self._max_file_bytes = max_file_bytes

    def build(self, config: ConnectorConfig) -> BaseConnector:
        ctype = config.connector_type.strip().lower()
        if ctype == "local":
            return LocalConnector(config)
        if ctype == "third_party_api":
            return ThirdPartyAPIConnector(config, self._http, self._max_file_bytes)
        if ctype == "s3":
            return S3Connector(config, self._http)
        if ctype == "azure_blob":
            return AzureBlobConnector(config, self._http)
        if ctype == "sharepoint":
            return SharePointConnector(config, self._http)
        if ctype == "confluence":
            return ConfluenceConnector(config, self._http)
        if ctype == "database":
            return DatabaseConnector(config)
        return HTTPCloudConnector(config, self._http, self._max_file_bytes)
