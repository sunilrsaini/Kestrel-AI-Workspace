from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from pathlib import Path


@dataclass(frozen=True, slots=True)
class ConnectorConfig:
    """Datasource connection definition for a tenant/client."""

    source_id: str
    connector_type: str  # local, third_party_api, s3, azure_blob, sharepoint, confluence, database
    tenant: str
    enabled: bool = True
    settings: dict[str, str] = field(default_factory=dict, repr=False)
    sync_deletions: bool = False


@dataclass(frozen=True, slots=True)
class ConnectorFile:
    """Metadata for a remote or local file discovered by a connector."""

    file_id: str
    name: str
    source_id: str
    tenant: str
    mime_type: str = ""
    size_bytes: int = 0
    download_url: str = ""
    metadata: dict[str, str] = field(default_factory=dict)


class BaseConnector(ABC):
    connector_type: str

    def __init__(self, config: ConnectorConfig) -> None:
        self.config = config

    @abstractmethod
    async def list_files(self) -> list[ConnectorFile]:
        """List files currently available in this datasource."""

    @abstractmethod
    async def download_file(self, file: ConnectorFile, dest_dir: Path) -> Path:
        """Download file into temp storage `dest_dir` and return the local path."""
