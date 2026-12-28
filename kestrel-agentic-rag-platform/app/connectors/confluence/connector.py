import base64
import re
from pathlib import Path

import httpx

from app.connectors.base import BaseConnector, ConnectorConfig, ConnectorFile
from app.core.exceptions import ConfigurationError


def _slug(text: str) -> str:
    clean = re.sub(r"[^a-zA-Z0-9._-]+", "_", text).strip("_")
    return clean[:80] or "page"


class ConfluenceConnector(BaseConnector):
    """Native Atlassian Confluence REST API connector for pages and attachments."""

    connector_type = "confluence"

    def __init__(self, config: ConnectorConfig, http: httpx.AsyncClient) -> None:
        super().__init__(config)
        self._http = http
        s = config.settings
        self._base_url = s.get("base_url", "").strip().rstrip("/")
        self._space_key = s.get("space_key", "").strip()
        self._email = s.get("email", "").strip()
        self._api_token = s.get("api_token", "").strip()
        self._access_token = s.get("access_token", "").strip()
        if not self._base_url:
            raise ConfigurationError("ConfluenceConnector requires base_url.")
        if not self._access_token and not (self._email and self._api_token):
            raise ConfigurationError(
                "ConfluenceConnector requires access_token or email + api_token."
            )

    def _headers(self) -> dict[str, str]:
        if self._access_token:
            return {"Authorization": f"Bearer {self._access_token}"}
        creds = base64.b64encode(f"{self._email}:{self._api_token}".encode()).decode("ascii")
        return {"Authorization": f"Basic {creds}"}

    async def list_files(self) -> list[ConnectorFile]:
        files: list[ConnectorFile] = []
        start = 0
        limit = 50
        while True:
            params: dict[str, str | int] = {
                "type": "page",
                "expand": "version",
                "start": start,
                "limit": limit,
            }
            if self._space_key:
                params["spaceKey"] = self._space_key
            resp = await self._http.get(
                f"{self._base_url}/rest/api/content",
                headers=self._headers(),
                params=params,
            )
            resp.raise_for_status()
            data = resp.json()
            results = data.get("results", [])
            for page in results:
                title = str(page.get("title") or page["id"])
                files.append(
                    ConnectorFile(
                        file_id=str(page["id"]),
                        name=f"{_slug(title)}.html",
                        source_id=self.config.source_id,
                        tenant=self.config.tenant,
                        mime_type="text/html",
                        metadata={"title": title, "page_id": str(page["id"])},
                    )
                )
            if len(results) < limit or not data.get("_links", {}).get("next"):
                break
            start += limit
        return files

    async def download_file(self, file: ConnectorFile, dest_dir: Path) -> Path:
        resp = await self._http.get(
            f"{self._base_url}/rest/api/content/{file.file_id}",
            headers=self._headers(),
            params={"expand": "body.storage"},
        )
        resp.raise_for_status()
        data = resp.json()
        title = str(data.get("title") or file.name)
        html_body = data.get("body", {}).get("storage", {}).get("value", "")
        document_html = f"<html><head><title>{title}</title></head><body><h1>{title}</h1>{html_body}</body></html>"
        target = dest_dir / (Path(file.name).name or f"{file.file_id}.html")
        target.write_text(document_html, encoding="utf-8")
        return target
