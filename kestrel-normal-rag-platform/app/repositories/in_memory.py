import re

from app.models.document import Document
from app.repositories.base import DocumentRepository


def _words(text: str) -> set[str]:
    return {word for word in re.findall(r"[a-z0-9]+", text.lower()) if len(word) > 2}


class InMemoryDocumentRepository(DocumentRepository):
    """Keyword search for development. Replace with Qdrant and OpenSearch."""

    def __init__(self, documents: list[Document] | None = None) -> None:
        self._documents = documents or []

    async def search(self, *, tenant, query, source_ids, document_ids, limit):
        terms = _words(query)
        scored = [
            (len(terms & _words(f"{doc.title} {doc.content}")), doc)
            for doc in self._documents
            if doc.tenant == tenant
            and doc.source_id in source_ids
            and (not document_ids or doc.id in document_ids)
        ]
        ranked = sorted((item for item in scored if item[0]), key=lambda item: -item[0])
        return [doc for _, doc in ranked[:limit]]
