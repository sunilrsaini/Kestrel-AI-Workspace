from dataclasses import dataclass, field


@dataclass(frozen=True, slots=True)
class ExtractedImage:
    """An image extracted from a document (PDF, DOCX, PPTX, Email) or standalone."""

    data: bytes
    mime_type: str
    location: str  # e.g. "page 2", "slide 4", "docx relationship image1.png"
    filename: str = ""


@dataclass(frozen=True, slots=True)
class ParsedSection:
    """Logical section of a parsed document for structure-aware chunking."""

    heading: str
    text: str
    location: str = ""


@dataclass(slots=True)
class ParsedDocument:
    """Normalized output from any format-specific parser."""

    title: str
    sections: list[ParsedSection] = field(default_factory=list)
    images: list[ExtractedImage] = field(default_factory=list)
    metadata: dict[str, str] = field(default_factory=dict)
    attachments: list[tuple[str, bytes]] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    # True when some content could not be read, so earlier chunks must not be removed.
    incomplete: bool = False

    def full_text(self) -> str:
        parts: list[str] = []
        for sec in self.sections:
            if sec.heading:
                parts.append(f"## {sec.heading}\n{sec.text}")
            elif sec.text:
                parts.append(sec.text)
        return "\n\n".join(p for p in parts if p.strip())
