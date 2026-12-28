import hashlib
import hmac
import xml.etree.ElementTree as ET
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import quote, urlencode, urlparse

import httpx

from app.connectors.base import BaseConnector, ConnectorConfig, ConnectorFile
from app.core.exceptions import ConfigurationError

_EMPTY_SHA256 = hashlib.sha256(b"").hexdigest()


def _sign(key: bytes, msg: str) -> bytes:
    return hmac.new(key, msg.encode("utf-8"), hashlib.sha256).digest()


def _sigv4_headers(
    method: str,
    url: str,
    *,
    access_key: str,
    secret_key: str,
    region: str,
    service: str = "s3",
    session_token: str = "",
) -> dict[str, str]:
    parsed = urlparse(url)
    now = datetime.now(UTC)
    amz_date = now.strftime("%Y%m%dT%H%M%SZ")
    date_stamp = now.strftime("%Y%m%d")

    canonical_uri = quote(parsed.path or "/", safe="/~")
    query_pairs = []
    if parsed.query:
        for part in parsed.query.split("&"):
            k, _, v = part.partition("=")
            query_pairs.append((k, v))
    query_pairs.sort()
    canonical_qs = urlencode(query_pairs, safe="~")

    headers = {
        "host": parsed.netloc,
        "x-amz-content-sha256": _EMPTY_SHA256,
        "x-amz-date": amz_date,
    }
    if session_token:
        headers["x-amz-security-token"] = session_token

    signed_keys = sorted(headers)
    canonical_headers = "".join(f"{k}:{headers[k]}\n" for k in signed_keys)
    signed_headers = ";".join(signed_keys)
    canonical_request = "\n".join(
        [method, canonical_uri, canonical_qs, canonical_headers, signed_headers, _EMPTY_SHA256]
    )

    scope = f"{date_stamp}/{region}/{service}/aws4_request"
    string_to_sign = "\n".join(
        ["AWS4-HMAC-SHA256", amz_date, scope, hashlib.sha256(canonical_request.encode()).hexdigest()]
    )
    k_date = _sign(f"AWS4{secret_key}".encode(), date_stamp)
    k_region = _sign(k_date, region)
    k_service = _sign(k_region, service)
    k_signing = _sign(k_service, "aws4_request")
    signature = hmac.new(k_signing, string_to_sign.encode("utf-8"), hashlib.sha256).hexdigest()

    headers["Authorization"] = (
        f"AWS4-HMAC-SHA256 Credential={access_key}/{scope}, "
        f"SignedHeaders={signed_headers}, Signature={signature}"
    )
    return headers


class S3Connector(BaseConnector):
    """Native S3 / S3-compatible REST connector using AWS SigV4 signing."""

    connector_type = "s3"

    def __init__(self, config: ConnectorConfig, http: httpx.AsyncClient) -> None:
        super().__init__(config)
        self._http = http
        s = config.settings
        self._bucket = s.get("bucket", "").strip()
        self._region = s.get("region", "us-east-1").strip()
        self._access_key = s.get("access_key_id", "").strip()
        self._secret_key = s.get("secret_access_key", "").strip()
        self._session_token = s.get("session_token", "").strip()
        self._prefix = s.get("prefix", "").lstrip("/")
        endpoint = s.get("endpoint_url", "").strip().rstrip("/")
        if not self._bucket or not self._access_key or not self._secret_key:
            raise ConfigurationError("S3Connector requires bucket, access_key_id, and secret_access_key.")
        self._base_url = (
            f"{endpoint}/{self._bucket}"
            if endpoint
            else f"https://{self._bucket}.s3.{self._region}.amazonaws.com"
        )

    async def list_files(self) -> list[ConnectorFile]:
        files: list[ConnectorFile] = []
        continuation: str | None = None
        while True:
            params = {"list-type": "2"}
            if self._prefix:
                params["prefix"] = self._prefix
            if continuation:
                params["continuation-token"] = continuation
            url = f"{self._base_url}?{urlencode(params)}"
            headers = _sign_headers = _sigv4_headers(
                "GET",
                url,
                access_key=self._access_key,
                secret_key=self._secret_key,
                region=self._region,
                session_token=self._session_token,
            )
            resp = await self._http.get(url, headers=_sign_headers)
            resp.raise_for_status()
            root = ET.fromstring(resp.text)
            ns = {"s3": root.tag.split("}")[0].lstrip("{")} if "}" in root.tag else {}
            prefix = "s3:" if ns else ""
            for obj in root.findall(f"{prefix}Contents", ns):
                key_el = obj.find(f"{prefix}Key", ns)
                size_el = obj.find(f"{prefix}Size", ns)
                if key_el is None or not key_el.text or key_el.text.endswith("/"):
                    continue
                key = key_el.text
                files.append(
                    ConnectorFile(
                        file_id=key,
                        name=Path(key).name,
                        source_id=self.config.source_id,
                        tenant=self.config.tenant,
                        size_bytes=int(size_el.text) if size_el is not None and size_el.text else 0,
                        metadata={"s3_key": key, "bucket": self._bucket},
                    )
                )
            trunc = root.find(f"{prefix}IsTruncated", ns)
            token_el = root.find(f"{prefix}NextContinuationToken", ns)
            if trunc is not None and trunc.text == "true" and token_el is not None and token_el.text:
                continuation = token_el.text
            else:
                break
        return files

    async def download_file(self, file: ConnectorFile, dest_dir: Path) -> Path:
        key = quote(file.file_id.lstrip("/"), safe="/~")
        url = f"{self._base_url}/{key}"
        headers = _sigv4_headers(
            "GET",
            url,
            access_key=self._access_key,
            secret_key=self._secret_key,
            region=self._region,
            session_token=self._session_token,
        )
        target = dest_dir / (Path(file.name).name or "s3_object.bin")
        async with self._http.stream("GET", url, headers=headers) as resp:
            resp.raise_for_status()
            with target.open("wb") as handle:
                async for chunk in resp.aiter_bytes(65536):
                    handle.write(chunk)
        return target
