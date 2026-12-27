from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class Document:
    id: str
    tenant: str
    source_id: str
    title: str
    content: str
