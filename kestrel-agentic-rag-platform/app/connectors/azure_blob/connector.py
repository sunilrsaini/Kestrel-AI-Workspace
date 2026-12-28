import base64
import hashlib
import hmac
import xml.etree.ElementTree as ET
from datetime import UTC, datetime
from email.utils import format_datetime
from pathlib import Path
from urllib.parse import quote, urlencode, urlparse

import httpx

from app.connectors.base import BaseConnector, ConnectorConfig, ConnectorFile
from app.core.exceptions import ConfigurationError

_MS_VERSION = "2023-11-03"


def _shared_key_auth(
    method: str,
    url: str,
    headers: dict[str, str],
    *,
    account_name: str,
    account_key: str,
) -> str:
    parsed = urlparse(url)
    x_ms = "".join(f"{k.lower()}:{headers[k]}\n" for k in sorted(headers) if k.lower().startswith("x-ms-"))
    params = []
    if parsed.query:
        for part in parsed.query.split("&"):
            k, _, v = part.partition("=")
            params.append(f"{k.lower()}:{v}")
    params.sort()
    canonical_res = f"/{account_name}{parsed.path}" + ("".join(f"\n{p}" for p in params) if params else "")
    string_to_sign = f"{method}\n\n\n\n\n\n\n\n\n\n\n\n{x_ms}{canonical_res}"
    sig = base64.b64encode(
        hmac.new(base64.b64decode(account_key), string_to_sign.encode("utf-8"), hashlib.sha256).digest()
    ).decode("ascii")
    return f"SharedKey {account_name}:{sig}"


class AzureBlobConnector(BaseConnector):
    """Native Azure Blob Storage REST connector (SAS, Bearer, or SharedKey auth)."""

    connector_type = "azure_blob"

    def __init__(self, config: ConnectorConfig, http: httpx.AsyncClient) -> None:
        super().__init__(config)
        self._http = http
        s = config.settings
        self._account_url = s.get("account_url", "").strip().rstrip("/")
        self._container = s.get("container", "").strip()
        self._prefix = s.get("prefix", "").lstrip("/")
        self._sas_token = s.get("sas_token", "").lstrip("?").strip()
        self._access_token = s.get("access_token", "").strip()
        self._account_name = s.get("account_name", "").strip()
        self._account_key = s.get("account_key", "").strip()
        if not self._account_url or not self._container:
            raise ConfigurationError("AzureBlobConnector requires account_url and container.")
        if not (self._sas_token or self._access_token or (self._account_name and self._account_key)):
            raise ConfigurationError(
                "AzureBlobConnector requires sas_token, access_token, or account_name + account_key."
            )

    def _build_request(self, method: str, path: str, query: dict[str, str] | None = None) -> tuple[str, dict[str, str]]:
        q = dict(query or {})
        qs = urlencode(q)
        url = f"{self._account_url}/{self._container}{path}"
        if qs:
            url = f"{url}?{qs}"
        headers = {
            "x-ms-date": format_datetime(datetime.now(UTC), usegmt=True),
            "x-ms-version": _MS_VERSION,
        }
        if self._sas_token:
            sep = "&" if "?" in url else "?"
            url = f"{url}{sep}{self._sas_token}"
        elif self._access_token:
            headers["Authorization"] = f"Bearer {self._access_token}"
        else:
            headers["Authorization"] = _shared_key_auth(
                method,
                url,
                headers,
                account_name=self._account_name,
                account_key=self._account_key,
            )
        return url, headers

    async def list_files(self) -> list[ConnectorFile]:
        files: list[ConnectorFile] = []
        marker: str | None = None
        while True:
            params = {"restype": "container", "comp": "list"}
            if self._prefix:
                params["prefix"] = self._prefix
            if marker:
                params["marker"] = marker
            url, headers = self._build_request("GET", "", params)
            resp = await self._http.get(url, headers=headers)
            resp.raise_for_status()
            root = ET.fromstring(resp.text)
            for blob in root.findall(".//Blob"):
                name_el = blob.find("Name")
                size_el = blob.find("./Properties/Content-Length")
                ctype_el = blob.find("./Properties/Content-Type")
                if name_el is None or not name_el.text:
                    continue
                blob_name = name_el.text
                files.append(
                    ConnectorFile(
                        file_id=blob_name,
                        name=Path(blob_name).name,
                        source_id=self.config.source_id,
                        tenant=self.config.tenant,
                        mime_type=ctype_el.text if ctype_el is not None and ctype_el.text else "",
                        size_bytes=int(size_el.text) if size_el is not None and size_el.text else 0,
                        metadata={"container": self._container, "blob": blob_name},
                    )
                )
            next_marker = root.find("NextMarker")
            if next_marker is not None and next_marker.text:
                marker = next_marker.text
            else:
                break
        return files

    async def download_file(self, file: ConnectorFile, dest_dir: Path) -> Path:
        blob_path = "/" + quote(file.file_id.lstrip("/"), safe="/~")
        url, headers = self._build_request("GET", blob_path)
        target = dest_dir / (Path(file.name).name or "azure_blob.bin")
        async with self._http.stream("GET", url, headers=headers) as resp:
            resp.raise_for_status()
            with target.open("wb") as handle:
                async for chunk in resp.aiter_bytes(65536):
                    handle.write(chunk)
        return target
