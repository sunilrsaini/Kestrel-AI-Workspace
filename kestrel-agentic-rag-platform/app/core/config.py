from functools import lru_cache

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="KESTREL_", env_file=".env", extra="ignore")

    service_name: str = "kestrel-agentic-rag"
    log_level: str = "INFO"

    # PEM public key of the Application Server. Requests are refused until it is set.
    internal_public_key: str = ""

    # Legacy single-provider LLM settings (still supported, including "echo").
    llm_provider: str = "echo"
    llm_base_url: str = ""
    llm_api_key: SecretStr = SecretStr("")
    llm_model: str = ""
    llm_timeout_seconds: float = 60.0
    llm_max_concurrency: int = 32
    llm_max_output_tokens: int = 2048

    # Priority-ordered LLM & Embedding providers ("openai", "gemini").
    llm_provider_priority: list[str] = Field(default_factory=lambda: ["openai", "gemini"])
    embedding_provider_priority: list[str] = Field(default_factory=lambda: ["openai", "gemini"])

    # OpenAI configuration.
    openai_api_key: SecretStr = SecretStr("")
    openai_base_url: str = "https://api.openai.com/v1"
    openai_chat_model: str = "gpt-4o-mini"
    openai_vision_model: str = "gpt-4o-mini"
    openai_embedding_model: str = "text-embedding-3-small"
    openai_embedding_dimensions: int = Field(768, ge=64, le=3072)

    # Google Gemini configuration.
    gemini_api_key: SecretStr = SecretStr("")
    gemini_base_url: str = "https://generativelanguage.googleapis.com"
    gemini_chat_model: str = "gemini-2.5-flash"
    gemini_vision_model: str = "gemini-2.5-flash"
    gemini_embedding_model: str = "gemini-embedding-001"
    gemini_embedding_dimensions: int = Field(768, ge=64, le=3072)

    # Embedding execution & resilience.
    embedding_batch_size: int = Field(64, ge=1, le=2048)
    embedding_max_concurrency: int = Field(8, ge=1)
    embedding_timeout_seconds: float = Field(30.0, gt=0)
    embedding_max_retries: int = Field(3, ge=1)

    # Priority-ordered Vector Stores ("chromadb", "qdrant", "elasticsearch").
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
    chunk_size_tokens: int = Field(512, ge=64, le=4096)
    chunk_overlap_tokens: int = Field(64, ge=0, le=1024)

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
