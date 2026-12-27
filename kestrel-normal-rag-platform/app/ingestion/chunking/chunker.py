import hashlib
import uuid
from dataclasses import dataclass, field

from app.ingestion.parsing.models import ParsedDocument

# Conservative ~4 characters per token approximation for cross-provider budgeting.
CHARS_PER_TOKEN = 4


@dataclass(frozen=True, slots=True)
class DocumentChunk:
    chunk_id: str
    document_id: str
    tenant: str
    source_id: str
    title: str
    content: str
    chunk_index: int
    metadata: dict[str, str] = field(default_factory=dict)


class ProviderAwareChunker:
    """Structure-aware chunker bounded by the active prioritized embedding provider's token limit."""

    def __init__(
        self,
        *,
        chunk_size_tokens: int = 512,
        chunk_overlap_tokens: int = 64,
        provider_max_tokens: int = 2048,
    ) -> None:
        effective_tokens = min(chunk_size_tokens, max(64, provider_max_tokens - 64))
        self._max_chars = effective_tokens * CHARS_PER_TOKEN
        self._overlap_chars = min(chunk_overlap_tokens * CHARS_PER_TOKEN, self._max_chars // 2)

    def chunk(
        self,
        parsed: ParsedDocument,
        *,
        document_id: str,
        tenant: str,
        source_id: str,
    ) -> list[DocumentChunk]:
        raw_pieces: list[tuple[str, str, str]] = []  # (heading, text, location)
        for sec in parsed.sections:
            text = sec.text.strip()
            if not text:
                continue
            prefix = f"{sec.heading}\n" if sec.heading else ""
            full = f"{prefix}{text}"
            if len(full) <= self._max_chars:
                raw_pieces.append((sec.heading, full, sec.location))
            else:
                for piece in self._split_with_overlap(full):
                    raw_pieces.append((sec.heading, piece, sec.location))

        chunks: list[DocumentChunk] = []
        for idx, (heading, content, location) in enumerate(raw_pieces):
            digest = hashlib.sha256(content.encode("utf-8")).hexdigest()[:16]
            chunk_uuid = str(
                uuid.uuid5(
                    uuid.NAMESPACE_DNS,
                    f"{tenant}:{source_id}:{document_id}:{idx}:{digest}",
                )
            )
            meta = {
                **parsed.metadata,
                "heading": heading,
                "location": location,
                "content_hash": digest,
            }
            chunks.append(
                DocumentChunk(
                    chunk_id=chunk_uuid,
                    document_id=document_id,
                    tenant=tenant,
                    source_id=source_id,
                    title=parsed.title,
                    content=content,
                    chunk_index=idx,
                    metadata=meta,
                )
            )
        return chunks

    def _split_with_overlap(self, text: str) -> list[str]:
        parts: list[str] = []
        start = 0
        length = len(text)
        while start < length:
            end = min(start + self._max_chars, length)
            if end < length:
                split_at = text.rfind("\n", start, end)
                if split_at <= start:
                    split_at = text.rfind(" ", start, end)
                if split_at > start:
                    end = split_at
            snippet = text[start:end].strip()
            if snippet:
                parts.append(snippet)
            if end >= length:
                break
            start = max(end - self._overlap_chars, start + 1)
        return parts
