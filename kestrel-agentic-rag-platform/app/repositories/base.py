from abc import ABC, abstractmethod

from app.ingestion.chunking.chunker import DocumentChunk
from app.models.document import Document


class DocumentRepository(ABC):
    @abstractmethod
    async def search(
        self,
        *,
        tenant: str,
        query: str,
        source_ids: set[str],
        document_ids: set[str],
        limit: int,
    ) -> list[Document]:
        """Return matches only from the given tenant and sources."""


class VectorStore(DocumentRepository):
    """A repository that ingestion can write to."""

    store_name: str

    @abstractmethod
    async def upsert_chunks(
        self, chunks: list[DocumentChunk], embeddings: list[list[float]]
    ) -> int:
        """Insert or replace chunks."""

    @abstractmethod
    async def delete_stale(
        self, *, tenant: str, source_id: str, document_id: str, keep_ids: list[str]
    ) -> None:
        """Delete a document's chunks except `keep_ids`; an empty list removes the document."""

    @abstractmethod
    async def list_document_ids(self, *, tenant: str, source_id: str) -> set[str]:
        """Return the ids of all indexed documents of one source."""
