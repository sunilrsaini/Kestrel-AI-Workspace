import asyncio
import hashlib
import logging
import tempfile
from collections.abc import Callable
from pathlib import Path

from app.core.exceptions import AppError, ConfigurationError
from app.ingestion.parsing.models import ExtractedImage, ParsedDocument, ParsedSection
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
from app.ingestion.parsing.unstructured_parser import (
    UNSTRUCTURED_EXTENSIONS,
    parse_with_unstructured,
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


READABLE_IMAGE_TYPES = {"image/png", "image/jpeg", "image/webp", "image/gif"}


class UnsupportedFileType(AppError):
    status_code = 415
    title = "Unsupported file type"


class DocumentParser:
    """Routes files by type, enforces size limits, and extracts text + embedded images."""

    def __init__(
        self,
        *,
        max_file_bytes: int = 50 * 1024 * 1024,
        parse_images: bool = True,
        vision_client: BaseVisionClient | None = None,
        max_images: int = 50,
        image_concurrency: int = 4,
        parser_backend: str = "auto",
        unstructured_strategy: str = "fast",
        unstructured_api_url: str = "",
        unstructured_api_key: str = "",
    ) -> None:
        self._max_file_bytes = max_file_bytes
        self._parse_images = parse_images
        self._vision = vision_client
        self._max_images = max_images
        self._image_slots = asyncio.Semaphore(image_concurrency)
        self._parser_backend = parser_backend.strip().lower()
        self._unstructured_strategy = unstructured_strategy
        self._unstructured_api_url = unstructured_api_url
        self._unstructured_api_key = unstructured_api_key

    async def parse(self, path: Path) -> ParsedDocument:
        parsed = await self._extract(path)
        await self._add_attachments(parsed)
        if self._parse_images and self._vision is not None:
            await self._add_image_text(parsed)
        elif parsed.images:
            parsed.warnings.append("Images were not read because vision parsing is unavailable or disabled.")
            parsed.incomplete = True
        return parsed

    async def _extract(self, path: Path) -> ParsedDocument:
        if not path.is_file():
            raise FileNotFoundError(f"Cannot parse missing file: {path}")
        size = path.stat().st_size
        if size > self._max_file_bytes:
            raise AppError(f"File {path.name} exceeds max allowed size ({size} bytes).")

        ext = path.suffix.lower()
        native_fn = EXTENSION_PARSERS.get(ext)

        if self._parser_backend in {"unstructured", "auto"} and ext in UNSTRUCTURED_EXTENSIONS:
            fallback_warning = ""
            try:
                unstructured_doc = await asyncio.to_thread(
                    parse_with_unstructured,
                    path,
                    strategy=self._unstructured_strategy,
                    api_url=self._unstructured_api_url,
                    api_key=self._unstructured_api_key,
                )
            except Exception as exc:
                if self._parser_backend == "unstructured":
                    if isinstance(exc, ImportError):
                        raise ConfigurationError(
                            f"unstructured cannot parse {ext} files here: {exc}"
                        ) from exc
                    raise
                logger.warning("unstructured failed for %s (%s); using the basic parser.",
                               path.name, exc)
                unstructured_doc = None
                fallback_warning = "Parsed with the basic parser because unstructured failed."

            if unstructured_doc is not None:
                # Embedded images come from the built-in parsers; skip re-parsing when vision is off.
                if (
                    self._parse_images
                    and self._vision is not None
                    and ext in {".pdf", ".docx", ".pptx"}
                ):
                    native_doc = await asyncio.to_thread(native_fn, path)
                    unstructured_doc.images.extend(native_doc.images)
                return unstructured_doc
            parsed = await asyncio.to_thread(native_fn, path)
            parsed.warnings.append(fallback_warning)
            return parsed

        if native_fn is None:
            raise UnsupportedFileType(f"Unsupported file type: {path.suffix or path.name}")
        return await asyncio.to_thread(native_fn, path)

    async def _add_attachments(self, parsed: ParsedDocument) -> None:
        """Parse email attachments, one level deep."""
        for name, data in parsed.attachments:
            safe_name = Path(name).name
            if Path(safe_name).suffix.lower() in {"", ".eml"}:
                parsed.warnings.append(f"Attachment not parsed: {safe_name}")
                continue
            with tempfile.TemporaryDirectory() as folder:
                target = Path(folder) / f"attachment{Path(safe_name).suffix.lower()}"
                target.write_bytes(data)
                try:
                    child = await self._extract(target)
                except UnsupportedFileType:
                    parsed.warnings.append(f"Attachment type is not supported: {safe_name}")
                    continue
                except Exception:
                    parsed.warnings.append(f"Attachment could not be read: {safe_name}")
                    parsed.incomplete = True
                    continue
            parsed.sections.extend(
                ParsedSection(f"{safe_name}: {s.heading}", s.text, s.location)
                for s in child.sections
            )
            parsed.images.extend(child.images)

    async def _add_image_text(self, parsed: ParsedDocument) -> None:
        unique = {
            hashlib.sha256(image.data).digest(): image
            for image in parsed.images
            if image.mime_type in READABLE_IMAGE_TYPES
        }
        images = list(unique.values())
        skipped = sum(image.mime_type not in READABLE_IMAGE_TYPES for image in parsed.images)
        if skipped:
            parsed.warnings.append(f"{skipped} image(s) in an unsupported format were skipped.")
            parsed.incomplete = True
        if len(images) > self._max_images:
            parsed.warnings.append(
                f"Only the first {self._max_images} of {len(images)} images were read."
            )
            parsed.incomplete = True
            images = images[: self._max_images]
        descriptions = await asyncio.gather(*(self._describe_safe(image) for image in images))
        for image, description in zip(images, descriptions, strict=True):
            if not description:
                parsed.warnings.append(f"Image at {image.location} could not be read.")
                parsed.incomplete = True
            else:
                parsed.sections.append(
                    ParsedSection(
                        heading=f"Image ({image.location})",
                        text=description,
                        location=image.location,
                    )
                )

    async def _describe_safe(self, image: ExtractedImage) -> str | None:
        async with self._image_slots:
            try:
                return await self._vision.describe_image(image.data, image.mime_type)
            except Exception as exc:
                logger.warning("Failed to read image at %s: %s", image.location, exc)
                return None
