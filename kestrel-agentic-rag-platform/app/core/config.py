from functools import lru_cache
from typing import Literal

from pydantic import BaseModel, Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class ConnectorDefinition(BaseModel):
    """A datasource a tenant is connected to. Set by operators, never by API callers."""

    tenant: str = Field(min_length=1)
    source_id: str = Field(min_length=1)
    type: Literal[
        "local", "third_party_api", "s3", "azure_blob", "sharepoint", "confluence", "database"
    ]
    enabled: bool = True
    # Remove indexed documents that the source no longer lists. Defaults to on for "local" only,
    # because a remote API that pages its results would look like mass deletion.
    sync_deletions: bool | None = None
    settings: dict[str, str] = Field(default_factory=dict, repr=False)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="KESTREL_", env_file=".env", extra="ignore")

    service_name: str = "kestrel-agentic-rag"
    log_level: str = "INFO"

    # PEM public key of the Application Server. Requests are refused until it is set.
    internal_public_key: str = ""

    # "auto" uses the priority list when an OpenAI or Gemini key is set, otherwise "echo".
    # The llm_* address, key and model apply only to a single named provider.
    llm_provider: str = "auto"
    llm_base_url: str = ""
    llm_api_key: SecretStr = SecretStr("")
    llm_model: str = ""
    llm_timeout_seconds: float = 60.0
    llm_max_concurrency: int = 32
    llm_max_output_tokens: int = 2048

    # Chat and image reading fall back down this list. Embeddings use only the first provider
    # with a key, because vectors from different models cannot be compared.
    llm_provider_priority: list[str] = Field(default_factory=lambda: ["openai", "gemini"])
    embedding_provider_priority: list[str] = Field(default_factory=lambda: ["openai", "gemini"])

    # OpenAI configuration.
    openai_api_key: SecretStr = SecretStr("")
    openai_base_url: str = "https://api.openai.com/v1"
    openai_chat_model: str = "gpt-6-luna"
    openai_vision_model: str = "gpt-6-luna"
    # Sent to api.openai.com only. Empty uses the model's default.
    openai_reasoning_effort: str = "none"
    openai_embedding_model: str = "text-embedding-3-small"
    openai_embedding_dimensions: int = Field(768, ge=64, le=3072)

    # Google Gemini configuration.
    gemini_api_key: SecretStr = SecretStr("")
    gemini_base_url: str = "https://generativelanguage.googleapis.com"
    gemini_chat_model: str = "gemini-3.5-flash-lite"
    gemini_vision_model: str = "gemini-3.5-flash-lite"
    gemini_embedding_model: str = "gemini-embedding-001"
    gemini_embedding_dimensions: int = Field(768, ge=64, le=3072)

    # Embedding execution & resilience.
    embedding_batch_size: int = Field(64, ge=1, le=2048)
    embedding_max_concurrency: int = Field(8, ge=1)
    embedding_timeout_seconds: float = Field(30.0, gt=0)
    embedding_max_retries: int = Field(3, ge=1)

    # The first store in this list that has a URL is used for both indexing and search.
    # The collection/index name gets the embedding model appended.
    vector_store_priority: list[str] = Field(
        default_factory=lambda: ["chromadb", "qdrant", "elasticsearch"]
    )
    vector_store_timeout_seconds: float = Field(15.0, gt=0)

    # ChromaDB (Docker HTTP API).
    chromadb_url: str = ""
    chromadb_collection: str = "kestrel_documents"
    chromadb_tenant: str = "default_tenant"
    chromadb_database: str = "default_database"
    chromadb_api_key: SecretStr = SecretStr("")

    # Qdrant (HTTP REST API).
    qdrant_url: str = ""
    qdrant_collection: str = "kestrel_documents"
    qdrant_api_key: SecretStr = SecretStr("")

    # Elasticsearch (HTTP REST API).
    elasticsearch_url: str = ""
    elasticsearch_index: str = "kestrel_documents"
    elasticsearch_api_key: SecretStr = SecretStr("")
    elasticsearch_username: str = ""
    elasticsearch_password: SecretStr = SecretStr("")

    # Ingestion, temp storage & chunking.
    ingestion_temp_dir: str = ""
    ingestion_max_file_bytes: int = Field(50 * 1024 * 1024, ge=1024)
    ingestion_parse_images: bool = True
    ingestion_max_images_per_file: int = Field(50, ge=0)
    parser_backend: str = "auto"  # "auto", "unstructured", "native"
    unstructured_strategy: str = "fast"  # "auto", "fast", "hi_res", "ocr_only"
    unstructured_api_url: str = ""
    unstructured_api_key: SecretStr = SecretStr("")
    vision_max_concurrency: int = Field(4, ge=1)
    vision_max_output_tokens: int = Field(2000, ge=100)
    # JSON list, for example [{"tenant":"t1","source_id":"hr","type":"local",
    # "settings":{"root_path":"/data/hr"}}]
    connectors: list[ConnectorDefinition] = Field(default_factory=list)
    chunk_size_tokens: int = Field(512, ge=64, le=4096)
    chunk_overlap_tokens: int = Field(64, ge=0, le=1024)
    ingestion_worker_concurrency: int = Field(2, ge=1, le=16)

    # Hybrid search & Reranking.
    hybrid_search_enabled: bool = True
    hybrid_rrf_k: int = Field(60, ge=1)
    rerank_enabled: bool = False
    rerank_provider: str = "lexical"  # "lexical", "cohere", "openai_compatible", "http", "llm"
    rerank_api_url: str = ""
    rerank_api_key: SecretStr = SecretStr("")
    rerank_model: str = "rerank-v3.5"
    rerank_candidate_multiplier: int = Field(4, ge=1, le=20)

    retrieval_top_k: int = 6
    agent_timeout_seconds: float = 20.0

    # PostgreSQL. Nothing connects while the URL is empty.
    database_url: SecretStr = SecretStr("")
    # Limits are per process: at most db_pool_size + db_max_overflow connections.
    db_pool_size: int = Field(5, ge=1)
    db_max_overflow: int = Field(5, ge=0)
    db_pool_timeout_seconds: int = Field(10, ge=1)
    db_connect_timeout_seconds: int = Field(10, ge=1)
    db_pool_recycle_seconds: int = Field(1800, ge=1)
    # The next three are enforced by PostgreSQL. 0 turns one off.
    db_idle_timeout_seconds: int = Field(300, ge=0)
    db_statement_timeout_seconds: int = Field(30, ge=0)
    db_idle_in_transaction_timeout_seconds: int = Field(60, ge=0)


@lru_cache
def get_settings() -> Settings:
    return Settings()
