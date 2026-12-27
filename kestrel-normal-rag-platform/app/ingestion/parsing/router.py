import asyncio
import logging
from collections.abc import Callable
from pathlib import Path

from app.core.exceptions import AppError
from app.ingestion.parsing.models import ParsedDocument, ParsedSection
from app.ingestion.parsing.parsers import (
    parse_csv,
    parse_docx,
    parse_email,
    parse_excel,
    parse_html,
    parse_json,
    parse_markdown_or_text,
    parse_pdf,
    parse_pptx,
    parse_standalone_image,
)
from app.llm.vision import BaseVisionClient

logger = logging.getLogger(__name__)

EXTENSION_PARSERS: dict[str, Callable[[Path], ParsedDocument]] = {
    ".md": parse_markdown_or_text,
    ".markdown": parse_markdown_or_text,
    ".txt": parse_markdown_or_text,
    ".log": parse_markdown_or_text,
    ".rst": parse_markdown_or_text,
    ".yaml": parse_markdown_or_text,
    ".yml": parse_markdown_or_text,
    ".xml": parse_markdown_or_text,
    ".html": parse_html,
    ".htm": parse_html,
    ".json": parse_json,
    ".jsonl": parse_json,
    ".csv": parse_csv,
    ".tsv": parse_csv,
    ".xlsx": parse_excel,
    ".xlsm": parse_excel,
    ".docx": parse_docx,
    ".pptx": parse_pptx,
    ".pdf": parse_pdf,
    ".eml": parse_email,
    ".png": parse_standalone_image,
    ".jpg": parse_standalone_image,
    ".jpeg": parse_standalone_image,
    ".webp": parse_standalone_image,
    ".gif": parse_standalone_image,
}


class DocumentParser:
    """Routes files by type, enforces size limits, and extracts text + embedded images."""

    def __init__(
        self,
        *,
        max_file_bytes: int = 50 * 1024 * 1024,
        parse_images: bool = True,
        vision_client: BaseVisionClient | None = None,
    ) -> None:
        self._max_file_bytes = max_file_bytes
        self._parse_images = parse_images
        self._vision = vision_client

    async def parse(self, path: Path) -> ParsedDocument:
        if not path.is_file():
            raise FileNotFoundError(f"Cannot parse missing file: {path}")
        size = path.stat().st_size
        if size > self._max_file_bytes:
            raise AppError(f"File {path.name} exceeds max allowed size ({size} bytes).")

        ext = path.suffix.lower()
        parser_fn = EXTENSION_PARSERS.get(ext, parse_markdown_or_text)
        parsed = await asyncio.to_thread(parser_fn, path)

        if self._parse_images and parsed.images and self._vision is not None:
            descriptions = await asyncio.gather(
                *(self._describe_safe(img.data, img.mime_type, img.location) for img in parsed.images)
            )
            for img, desc in zip(parsed.images, descriptions, strict=False):
                if desc:
                    parsed.sections.append(
                        ParsedSection(
                            heading=f"Image ({img.location})",
                            text=desc,
                            location=img.location,
                        )
                    )
        return parsed

    async def _describe_safe(self, data: bytes, mime_type: str, location: str) -> str:
        if self._vision is None:
            return ""
        try:
            return await self._vision.describe_image(data, mime_type)
        except Exception as exc:
            logger.warning("Failed to parse embedded image at %s: %s", location, exc)
            return ""
