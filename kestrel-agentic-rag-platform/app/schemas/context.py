from pydantic import BaseModel


class InternalContext(BaseModel):
    """Identity signed by the Application Server."""

    tenant: str
    user_id: str
    role: str
    permissions: list[str]
    groups: list[str] = []
    allowed_source_ids: list[str]
    run_id: str
