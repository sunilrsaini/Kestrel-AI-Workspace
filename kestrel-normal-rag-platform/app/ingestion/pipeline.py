import logging
import tempfile
from dataclasses import dataclass, field
from pathlib import Path

import httpx

from app.connectors.base import BaseConnector, ConnectorConfig, ConnectorFile
from app.connectors.registry import ConnectorRegistry
from app.core.config import Settings
from app.core.exceptions import ConfigurationError
from app.ingestion.chunking.chunker import ProviderAwareChunker
from app.ingestion.parsing.router import DocumentParser, UnsupportedFileType
from app.llm.embeddings import BaseEmbeddingClient
from app.repositories.base import DocumentRepository, VectorStore

logger = logging.getLogger(__name__)


def _reason(error: Exception) -> str:
    """Describe an error without URLs, which can carry signed tokens."""
    if isinstance(error, httpx.HTTPStatusError):
        return f"HTTP {error.response.status_code}"
    if isinstance(error, httpx.HTTPError):
        return type(error).__name__
    return str(error)


@dataclass(slots=True)
class IngestionReport:
    connectors_resolved: int = 0
    files_processed: int = 0
    images_extracted: int = 0
    chunks_indexed: int = 0
    documents_removed: int = 0
    embedding_provider: str = ""
    vector_store: str = ""
    errors: list[str] = field(default_factory=list)

    def fail(self, message: str) -> None:
        logger.warning(message)
        self.errors.append(message)


class IngestionPipeline:
    """Connect -> Download to temp -> Parse (+images) -> Chunk -> Embed -> Upsert, file by file."""

    def __init__(
        self,
        *,
        settings: Settings,
        connectors: ConnectorRegistry,
        parser: DocumentParser,
        embeddings: BaseEmbeddingClient | None,
        repository: DocumentRepository,
    ) -> None:
        self._settings = settings
        self._connectors = connectors
        self._parser = parser
        self._embeddings = embeddings
        self._repository = repository

    async def run(
        self,
        connector_configs: list[ConnectorConfig],
        *,
        file_ids: set[str] | None = None,
    ) -> IngestionReport:
        if self._embeddings is None:
            raise ConfigurationError(
                "No embedding provider (openai/gemini) is configured for ingestion."
            )
        if not isinstance(self._repository, VectorStore):
            raise ConfigurationError("Configure ChromaDB, Qdrant or Elasticsearch for ingestion.")

        report = IngestionReport(
            embedding_provider=self._embeddings.provider_name,
            vector_store=self._repository.store_name,
        )
        chunker = ProviderAwareChunker(
            chunk_size_tokens=self._settings.chunk_size_tokens,
            chunk_overlap_tokens=self._settings.chunk_overlap_tokens,
            provider_max_tokens=self._embeddings.max_input_tokens,
        )
        temp_root = self._settings.ingestion_temp_dir or None

        for config in connector_configs:
            if not config.enabled:
                continue
            try:
                connector = self._connectors.build(config)
                files = await connector.list_files()
            except Exception as exc:
                report.fail(f"Connector {config.source_id} failed: {_reason(exc)}")
                continue
            report.connectors_resolved += 1

            for item in files:
                if file_ids and item.file_id not in file_ids:
                    continue
                with tempfile.TemporaryDirectory(prefix="kestrel_ingest_", dir=temp_root) as tmp:
                    try:
                        await self._ingest(connector, item, Path(tmp), chunker, report)
                    except Exception as exc:
                        report.fail(
                            f"Failed processing {item.name} ({item.file_id}): {_reason(exc)}"
                        )

            if config.sync_deletions and not file_ids:
                try:
                    await self._remove_deleted(config, files, report)
                except Exception as exc:
                    report.fail(f"Cleanup of {config.source_id} failed: {_reason(exc)}")
        return report

    async def _ingest(
        self,
        connector: BaseConnector,
        item: ConnectorFile,
        folder: Path,
        chunker: ProviderAwareChunker,
        report: IngestionReport,
    ) -> None:
        document = {
            "tenant": item.tenant,
            "source_id": item.source_id,
            "document_id": item.file_id,
        }
        local_file = await connector.download_file(item, folder)
        try:
            parsed = await self._parser.parse(local_file)
        except UnsupportedFileType as exc:
            report.fail(f"Skipped {item.name}: {exc}")
            await self._repository.delete_stale(**document, keep_ids=[])
            return

        chunks = chunker.chunk(parsed, **document)
        if chunks:
            vectors = await self._embeddings.embed_texts([c.content for c in chunks])
            report.chunks_indexed += await self._repository.upsert_chunks(chunks, vectors)
        # Old chunks go only after the new ones are stored.
        if not parsed.incomplete:
            await self._repository.delete_stale(**document, keep_ids=[c.chunk_id for c in chunks])
        report.errors.extend(f"{item.name}: {warning}" for warning in parsed.warnings)
        report.files_processed += 1
        report.images_extracted += len(parsed.images)

    async def _remove_deleted(
        self, config: ConnectorConfig, files: list[ConnectorFile], report: IngestionReport
    ) -> None:
        indexed = await self._repository.list_document_ids(
            tenant=config.tenant, source_id=config.source_id
        )
        for document_id in indexed - {item.file_id for item in files}:
            await self._repository.delete_stale(
                tenant=config.tenant,
                source_id=config.source_id,
                document_id=document_id,
                keep_ids=[],
            )
            report.documents_removed += 1
