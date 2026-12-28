import re

import httpx

from app.core.config import Settings
from app.core.exceptions import ConfigurationError
from app.llm.embeddings import BaseEmbeddingClient
from app.repositories.base import DocumentRepository
from app.repositories.chroma import ChromaDocumentRepository
from app.repositories.elasticsearch import ElasticsearchDocumentRepository
from app.repositories.in_memory import InMemoryDocumentRepository
from app.repositories.qdrant import QdrantDocumentRepository


def _index_name(base: str, embeddings: BaseEmbeddingClient) -> str:
    """One index per embedding model, so vectors from different models never mix."""
    name = f"{base}_{embeddings.provider_name}_{embeddings.model}_{embeddings.dimensions}"
    return re.sub(r"[^a-z0-9._-]+", "-", name.lower())


def create_document_repository(
    settings: Settings,
    http: httpx.AsyncClient,
    embedding_client: BaseEmbeddingClient | None,
) -> DocumentRepository:
    """Use the first configured store in priority order, for both writes and searches.

    There is no runtime failover: a second store would hold different documents.
    """
    builders = {
        "chromadb": (ChromaDocumentRepository, "chromadb_url", "chromadb_collection"),
        "qdrant": (QdrantDocumentRepository, "qdrant_url", "qdrant_collection"),
        "elasticsearch": (
            ElasticsearchDocumentRepository, "elasticsearch_url", "elasticsearch_index"
        ),
    }
    configured = []
    for name in settings.vector_store_priority:
        entry = builders.get(name.strip().lower())
        if entry is None:
            raise ConfigurationError(f"Unknown vector store: {name}")
        if getattr(settings, entry[1]).strip():
            configured.append(entry)
    if not configured:
        return InMemoryDocumentRepository()
    if embedding_client is None:
        raise ConfigurationError("A vector store is configured but no embedding API key is set.")
    builder, _, name_field = configured[0]
    named = settings.model_copy(
        update={name_field: _index_name(getattr(settings, name_field), embedding_client)}
    )
    return builder(named, http, embedding_client)
