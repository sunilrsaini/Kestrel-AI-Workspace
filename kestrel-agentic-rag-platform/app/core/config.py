from functools import lru_cache

from pydantic import SecretStr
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


@lru_cache
def get_settings() -> Settings:
    return Settings()
