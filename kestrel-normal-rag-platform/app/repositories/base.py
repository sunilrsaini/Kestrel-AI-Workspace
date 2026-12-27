from abc import ABC, abstractmethod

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
