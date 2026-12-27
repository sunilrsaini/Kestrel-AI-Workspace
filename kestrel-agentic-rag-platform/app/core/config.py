from functools import lru_cache

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="KESTREL_", env_file=".env", extra="ignore")

    service_name: str = "kestrel-agentic-rag"
    log_level: str = "INFO"

    # PEM public key of the Application Server. Requests are refused until it is set.
    internal_public_key: str = ""

    llm_provider: str = "echo"
    llm_base_url: str = ""
    llm_api_key: SecretStr = SecretStr("")
    llm_model: str = ""
    llm_timeout_seconds: float = 60.0
    llm_max_concurrency: int = 32
    llm_max_output_tokens: int = 2048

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
