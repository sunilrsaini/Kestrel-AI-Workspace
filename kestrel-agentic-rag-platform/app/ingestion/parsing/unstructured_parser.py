"""Parsing with the open-source `unstructured` library (Apache-2.0)."""

import os
from contextlib import nullcontext
from pathlib import Path

from bs4 import BeautifulSoup

from app.ingestion.parsing.models import ParsedDocument, ParsedSection
from app.ingestion.parsing.parsers import PDF_LOCK

# Formats where unstructured keeps the content. It drops column headers from spreadsheets
# and CSV, and subject and sender from email, so those stay with the built-in parsers.
UNSTRUCTURED_EXTENSIONS = {".pdf", ".docx", ".pptx", ".html", ".htm"}

# Both are read by unstructured at import time; it sends usage data unless told not to.
os.environ.setdefault("DO_NOT_TRACK", "true")
os.environ.setdefault("UNSTRUCTURED_DISABLE_NOTICE", "1")


def _partition(path: Path, strategy: str, api_url: str, api_key: str) -> list:
    if api_url or api_key:
        from unstructured.partition.api import partition_via_api

        options: dict = {"strategy": strategy}
        if strategy == "hi_res":
            options["infer_table_structure"] = True
        if api_url:
            options["api_url"] = api_url
        if api_key:
            options["api_key"] = api_key
        return partition_via_api(filename=str(path), **options)

    extension = path.suffix.lower()
    if extension == ".pdf":
        from unstructured.partition.pdf import partition_pdf

        kwargs: dict = {"filename": str(path), "strategy": strategy}
        if strategy == "hi_res":
            kwargs["infer_table_structure"] = True
        return partition_pdf(**kwargs)
    if extension == ".docx":
        from unstructured.partition.docx import partition_docx

        return partition_docx(filename=str(path))
    if extension == ".pptx":
        from unstructured.partition.pptx import partition_pptx

        return partition_pptx(filename=str(path), include_slide_notes=True)
    from unstructured.partition.html import partition_html

    return partition_html(filename=str(path))


def _element_text(element) -> str:
    table = getattr(element.metadata, "text_as_html", None)
    if element.category == "Table" and table:
        rows = BeautifulSoup(table, "html.parser").find_all("tr")
        return "\n".join(
            " | ".join(cell.get_text(" ", strip=True) for cell in row.find_all(["td", "th"]))
            for row in rows
        )
    return str(element).strip()


def parse_with_unstructured(
    path: Path, *, strategy: str = "fast", api_url: str = "", api_key: str = ""
) -> ParsedDocument:
    """Group elements into one section per heading and page."""
    use_pdf_lock = path.suffix.lower() == ".pdf" and not (api_url or api_key)
    lock = PDF_LOCK if use_pdf_lock else nullcontext()
    with lock:
        elements = _partition(path, strategy, api_url, api_key)

    sections: list[ParsedSection] = []
    heading, body, page = "", [], None

    def flush() -> None:
        location = f"page {page}" if page else ""
        if body:
            sections.append(ParsedSection(heading or path.stem, "\n".join(body), location))
        elif heading:
            sections.append(ParsedSection("", heading, location))

    for element in elements:
        text = _element_text(element)
        if not text:
            continue
        element_page = element.metadata.page_number
        if element_page != page:
            flush()
            heading, body, page = "", [], element_page
        if element.category == "Title":
            if body:
                flush()
                heading, body = text, []
            else:
                # Consecutive headings are joined so that none of them is lost.
                heading = f"{heading} - {text}" if heading else text
        else:
            body.append(text)
    flush()

    return ParsedDocument(
        title=path.stem,
        sections=sections,
        metadata={"format": path.suffix.lstrip(".").lower(), "parser": "unstructured"},
    )
