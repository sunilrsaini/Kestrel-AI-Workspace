import httpx

from app.core.config import Settings
from app.core.exceptions import ConfigurationError
from app.llm.embeddings import BaseEmbeddingClient
from app.repositories.base import DocumentRepository
from app.repositories.chroma import ChromaDocumentRepository
from app.repositories.elasticsearch import ElasticsearchDocumentRepository
from app.repositories.in_memory import InMemoryDocumentRepository
from app.repositories.priority import PriorityVectorRepository
from app.repositories.qdrant import QdrantDocumentRepository


def create_document_repository(
    settings: Settings,
    http: httpx.AsyncClient,
    embedding_client: BaseEmbeddingClient | None,
) -> DocumentRepository:
    """Build priority-ordered vector repository, or InMemoryDocumentRepository if unconfigured."""
    if embedding_client is None:
        return InMemoryDocumentRepository()

    builders = {
        "chromadb": ChromaDocumentRepository,
        "qdrant": QdrantDocumentRepository,
        "elasticsearch": ElasticsearchDocumentRepository,
    }
    stores: list[DocumentRepository] = []
    for name in settings.vector_store_priority:
        builder = builders.get(name.strip().lower())
        if builder is None:
            continue
        try:
            stores.append(builder(settings, http, embedding_client))
        except ConfigurationError:
            continue
    return PriorityVectorRepository(stores) if stores else InMemoryDocumentRepository()
