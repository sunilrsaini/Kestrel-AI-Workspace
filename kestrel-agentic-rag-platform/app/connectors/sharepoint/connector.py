from pathlib import Path

import httpx

from app.connectors.base import BaseConnector, ConnectorConfig, ConnectorFile
from app.core.exceptions import ConfigurationError


class SharePointConnector(BaseConnector):
    """Native Microsoft Graph API connector for SharePoint document libraries."""

    connector_type = "sharepoint"

    def __init__(self, config: ConnectorConfig, http: httpx.AsyncClient) -> None:
        super().__init__(config)
        self._http = http
        s = config.settings
        self._site_id = s.get("site_id", "").strip()
        self._drive_id = s.get("drive_id", "").strip()
        self._folder_path = s.get("folder_path", "").strip("/")
        self._access_token = s.get("access_token", "").strip()
        self._tenant_id = s.get("tenant_id", "").strip()
        self._client_id = s.get("client_id", "").strip()
        self._client_secret = s.get("client_secret", "").strip()
        self._graph_base = s.get("graph_base_url", "https://graph.microsoft.com/v1.0").rstrip("/")
        if not self._drive_id and not self._site_id:
            raise ConfigurationError("SharePointConnector requires drive_id or site_id.")
        if not self._access_token and not (self._tenant_id and self._client_id and self._client_secret):
            raise ConfigurationError(
                "SharePointConnector requires access_token or tenant_id + client_id + client_secret."
            )

    async def _get_token(self) -> str:
        if self._access_token:
            return self._access_token
        token_url = f"https://login.microsoftonline.com/{self._tenant_id}/oauth2/v2.0/token"
        resp = await self._http.post(
            token_url,
            data={
                "client_id": self._client_id,
                "client_secret": self._client_secret,
                "scope": "https://graph.microsoft.com/.default",
                "grant_type": "client_credentials",
            },
        )
        resp.raise_for_status()
        self._access_token = str(resp.json()["access_token"])
        return self._access_token

    def _drive_prefix(self) -> str:
        if self._drive_id:
            return f"{self._graph_base}/drives/{self._drive_id}"
        return f"{self._graph_base}/sites/{self._site_id}/drive"

    async def list_files(self) -> list[ConnectorFile]:
        token = await self._get_token()
        headers = {"Authorization": f"Bearer {token}"}
        base = self._drive_prefix()
        url = (
            f"{base}/root:/{self._folder_path}:/children"
            if self._folder_path
            else f"{base}/root/children"
        )
        files: list[ConnectorFile] = []
        while url:
            resp = await self._http.get(url, headers=headers)
            resp.raise_for_status()
            data = resp.json()
            for item in data.get("value", []):
                if "file" not in item:
                    continue
                files.append(
                    ConnectorFile(
                        file_id=str(item["id"]),
                        name=str(item["name"]),
                        source_id=self.config.source_id,
                        tenant=self.config.tenant,
                        mime_type=str(item.get("file", {}).get("mimeType", "")),
                        size_bytes=int(item.get("size", 0)),
                        download_url=str(item.get("@microsoft.graph.downloadUrl", "")),
                    )
                )
            url = data.get("@odata.nextLink")
        return files

    async def download_file(self, file: ConnectorFile, dest_dir: Path) -> Path:
        token = await self._get_token()
        url = file.download_url or f"{self._drive_prefix()}/items/{file.file_id}/content"
        headers = {} if file.download_url else {"Authorization": f"Bearer {token}"}
        target = dest_dir / (Path(file.name).name or f"{file.file_id}.bin")
        async with self._http.stream("GET", url, headers=headers, follow_redirects=True) as resp:
            resp.raise_for_status()
            with target.open("wb") as handle:
                async for chunk in resp.aiter_bytes(65536):
                    handle.write(chunk)
        return target
