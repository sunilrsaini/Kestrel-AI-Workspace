import logging
import tempfile
from dataclasses import dataclass, field
from pathlib import Path

from app.connectors.base import ConnectorConfig
from app.connectors.registry import ConnectorRegistry
from app.core.config import Settings
from app.core.exceptions import ConfigurationError
from app.ingestion.chunking.chunker import DocumentChunk, ProviderAwareChunker
from app.ingestion.parsing.router import DocumentParser
from app.llm.embeddings import BaseEmbeddingClient
from app.repositories.base import DocumentRepository

logger = logging.getLogger(__name__)


@dataclass(slots=True)
class IngestionReport:
    connectors_resolved: int = 0
    files_processed: int = 0
    images_extracted: int = 0
    chunks_indexed: int = 0
    embedding_provider: str = ""
    vector_store: str = ""
    errors: list[str] = field(default_factory=list)


class IngestionPipeline:
    """Connect -> Download to temp -> Parse (+images) -> Chunk -> Embed -> Upsert."""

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
        upsert_fn = getattr(self._repository, "upsert_chunks", None)
        if upsert_fn is None:
            raise ConfigurationError(
                "Active document repository does not support vector upserts (configure ChromaDB, Qdrant, or Elasticsearch)."
            )

        active = self._connectors.resolve_connectors(connector_configs)
        report = IngestionReport(
            connectors_resolved=len(active),
            embedding_provider=self._embeddings.provider_name,
        )
        chunker = ProviderAwareChunker(
            chunk_size_tokens=self._settings.chunk_size_tokens,
            chunk_overlap_tokens=self._settings.chunk_overlap_tokens,
            provider_max_tokens=self._embeddings.max_input_tokens,
        )

        temp_root = self._settings.ingestion_temp_dir or None
        with tempfile.TemporaryDirectory(prefix="kestrel_ingest_", dir=temp_root) as tmp_dir:
            tmp_path = Path(tmp_dir)
            all_chunks: list[DocumentChunk] = []

            for connector in active:
                try:
                    files = await connector.list_files()
                except Exception as exc:
                    msg = f"Connector {connector.config.source_id} list_files failed: {exc}"
                    logger.warning(msg)
                    report.errors.append(msg)
                    continue

                for item in files:
                    if file_ids and item.file_id not in file_ids:
                        continue
                    try:
                        local_file = await connector.download_file(item, tmp_path)
                        parsed = await self._parser.parse(local_file)
                        chunks = chunker.chunk(
                            parsed,
                            document_id=item.file_id,
                            tenant=item.tenant,
                            source_id=item.source_id,
                        )
                        all_chunks.extend(chunks)
                        report.files_processed += 1
                        report.images_extracted += len(parsed.images)
                    except Exception as exc:
                        msg = f"Failed processing {item.name} ({item.file_id}): {exc}"
                        logger.warning(msg)
                        report.errors.append(msg)

            if all_chunks:
                vectors = await self._embeddings.embed_texts([c.content for c in all_chunks])
                result = await upsert_fn(all_chunks, vectors)
                if isinstance(result, tuple):
                    report.vector_store, report.chunks_indexed = result
                else:
                    report.vector_store = getattr(self._repository, "store_name", "vector_store")
                    report.chunks_indexed = int(result)

        return report
