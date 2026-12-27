import logging

from app.core.exceptions import AppError, ConfigurationError
from app.ingestion.chunking.chunker import DocumentChunk
from app.models.document import Document
from app.repositories.base import DocumentRepository

logger = logging.getLogger(__name__)


class PriorityVectorRepository(DocumentRepository):
    """Routes vector upserts and searches across configured stores in priority order."""

    def __init__(self, stores: list[DocumentRepository]) -> None:
        if not stores:
            raise ConfigurationError("At least one vector store must be configured.")
        self._stores = stores

    @property
    def active_stores(self) -> list[str]:
        return [getattr(s, "store_name", type(s).__name__) for s in self._stores]

    async def upsert_chunks(
        self, chunks: list[DocumentChunk], embeddings: list[list[float]]
    ) -> tuple[str, int]:
        last_error: Exception | None = None
        for store in self._stores:
            name = getattr(store, "store_name", type(store).__name__)
            upsert = getattr(store, "upsert_chunks", None)
            if upsert is None:
                continue
            try:
                count = await upsert(chunks, embeddings)
                return name, count
            except Exception as exc:
                logger.warning("Vector store '%s' upsert failed (%s); trying next.", name, exc)
                last_error = exc
        raise AppError(f"All configured vector stores failed during upsert: {last_error}")

    async def search(
        self,
        *,
        tenant: str,
        query: str,
        source_ids: set[str],
        document_ids: set[str],
        limit: int,
    ) -> list[Document]:
        last_error: Exception | None = None
        for store in self._stores:
            name = getattr(store, "store_name", type(store).__name__)
            try:
                return await store.search(
                    tenant=tenant,
                    query=query,
                    source_ids=source_ids,
                    document_ids=document_ids,
                    limit=limit,
                )
            except Exception as exc:
                logger.warning("Vector store '%s' search failed (%s); trying next.", name, exc)
                last_error = exc
        raise AppError(f"All configured vector stores failed during search: {last_error}")
