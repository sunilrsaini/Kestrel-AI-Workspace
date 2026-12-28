import csv
import io
import json
import mimetypes
import re
import threading
from email import message_from_bytes
from email.policy import default as email_default_policy
from pathlib import Path

from bs4 import BeautifulSoup

from app.ingestion.parsing.models import ExtractedImage, ParsedDocument, ParsedSection

# PDFium is not thread-safe, and parsing runs in worker threads.
PDF_LOCK = threading.Lock()


def _guess_mime(ext_or_name: str, default: str = "image/png") -> str:
    mime, _ = mimetypes.guess_type(f"file.{ext_or_name.lstrip('.')}")
    return mime or default


def parse_markdown_or_text(path: Path) -> ParsedDocument:
    raw = path.read_text(encoding="utf-8", errors="replace")
    sections: list[ParsedSection] = []
    current_heading = path.stem
    buffer: list[str] = []
    for line in raw.splitlines():
        match = re.match(r"^(#{1,6})\s+(.+)$", line.strip())
        if match:
            if buffer:
                sections.append(ParsedSection(heading=current_heading, text="\n".join(buffer).strip()))
                buffer.clear()
            current_heading = match.group(2).strip()
        else:
            buffer.append(line)
    if buffer or not sections:
        sections.append(ParsedSection(heading=current_heading, text="\n".join(buffer).strip()))
    return ParsedDocument(title=path.stem, sections=sections, metadata={"format": path.suffix.lstrip(".") or "txt"})


def parse_html(path: Path) -> ParsedDocument:
    raw = path.read_text(encoding="utf-8", errors="replace")
    soup = BeautifulSoup(raw, "html.parser")
    for tag in soup(["script", "style", "noscript"]):
        tag.decompose()
    title = soup.title.string.strip() if soup.title and soup.title.string else path.stem
    text = "\n".join(line.strip() for line in soup.get_text("\n").splitlines() if line.strip())
    return ParsedDocument(
        title=title,
        sections=[ParsedSection(heading=title, text=text)],
        metadata={"format": "html"},
    )


def parse_json(path: Path) -> ParsedDocument:
    raw = path.read_text(encoding="utf-8", errors="replace").strip()
    if path.suffix.lower() == ".jsonl":
        records = [json.loads(line) for line in raw.splitlines() if line.strip()]
        text = "\n".join(json.dumps(r, ensure_ascii=False) for r in records)
    else:
        obj = json.loads(raw) if raw else {}
        text = json.dumps(obj, indent=2, ensure_ascii=False)
    return ParsedDocument(
        title=path.stem,
        sections=[ParsedSection(heading=path.stem, text=text)],
        metadata={"format": "json"},
    )


def parse_csv(path: Path) -> ParsedDocument:
    delimiter = "\t" if path.suffix.lower() == ".tsv" else ","
    rows_text: list[str] = []
    with path.open("r", encoding="utf-8", errors="replace", newline="") as handle:
        reader = csv.reader(handle, delimiter=delimiter)
        headers = next(reader, None)
        if headers:
            for idx, row in enumerate(reader, 1):
                if not any(cell.strip() for cell in row):
                    continue
                pairs = [f"{h}: {v}" for h, v in zip(headers, row, strict=False) if v.strip()]
                if pairs:
                    rows_text.append(f"Row {idx}: " + " | ".join(pairs))
    return ParsedDocument(
        title=path.stem,
        sections=[ParsedSection(heading=path.stem, text="\n".join(rows_text))],
        metadata={"format": "csv"},
    )


def parse_excel(path: Path) -> ParsedDocument:
    import openpyxl

    wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
    sections: list[ParsedSection] = []
    try:
        for sheet_name in wb.sheetnames:
            sheet = wb[sheet_name]
            rows = list(sheet.iter_rows(values_only=True))
            if not rows:
                continue
            headers = [str(c) if c is not None else f"col_{i}" for i, c in enumerate(rows[0])]
            lines: list[str] = []
            for idx, row in enumerate(rows[1:], 1):
                if not any(cell is not None and str(cell).strip() for cell in row):
                    continue
                pairs = [
                    f"{h}: {v}"
                    for h, v in zip(headers, row, strict=False)
                    if v is not None and str(v).strip()
                ]
                if pairs:
                    lines.append(f"Row {idx}: " + " | ".join(pairs))
            if lines:
                sections.append(
                    ParsedSection(
                        heading=f"Sheet: {sheet_name}",
                        text="\n".join(lines),
                        location=sheet_name,
                    )
                )
    finally:
        wb.close()
    return ParsedDocument(title=path.stem, sections=sections, metadata={"format": "xlsx"})


def parse_docx(path: Path) -> ParsedDocument:
    import docx
    from docx.oxml.table import CT_Tbl
    from docx.oxml.text.paragraph import CT_P
    from docx.table import Table
    from docx.text.paragraph import Paragraph

    doc = docx.Document(str(path))
    sections: list[ParsedSection] = []
    current_heading = path.stem
    buffer: list[str] = []

    for child in doc.element.body.iterchildren():
        if isinstance(child, CT_P):
            para = Paragraph(child, doc)
            text = para.text.strip()
            if not text:
                continue
            style_name = (para.style.name or "").lower() if para.style else ""
            if style_name.startswith("heading"):
                if buffer:
                    sections.append(ParsedSection(heading=current_heading, text="\n".join(buffer)))
                    buffer.clear()
                current_heading = text
            else:
                buffer.append(text)
        elif isinstance(child, CT_Tbl):
            table = Table(child, doc)
            for row in table.rows:
                cells = [cell.text.strip().replace("\n", " ") for cell in row.cells]
                if any(cells):
                    buffer.append(" | ".join(cells))

    if buffer or not sections:
        sections.append(ParsedSection(heading=current_heading, text="\n".join(buffer)))

    images: list[ExtractedImage] = []
    seen_targets: set[str] = set()
    for rel in doc.part.rels.values():
        if "image" in rel.reltype and rel.target_ref not in seen_targets:
            seen_targets.add(rel.target_ref)
            fname = Path(rel.target_ref).name
            images.append(
                ExtractedImage(
                    data=rel.target_part.blob,
                    mime_type=_guess_mime(Path(fname).suffix),
                    location=f"docx:{fname}",
                    filename=fname,
                )
            )

    return ParsedDocument(
        title=path.stem,
        sections=sections,
        images=images,
        metadata={"format": "docx", "image_count": str(len(images))},
    )


def parse_pptx(path: Path) -> ParsedDocument:
    from pptx import Presentation
    from pptx.enum.shapes import MSO_SHAPE_TYPE

    prs = Presentation(str(path))
    sections: list[ParsedSection] = []
    images: list[ExtractedImage] = []

    for slide_idx, slide in enumerate(prs.slides, 1):
        slide_title = f"Slide {slide_idx}"
        lines: list[str] = []
        if slide.shapes.title and slide.shapes.title.text.strip():
            slide_title = f"Slide {slide_idx}: {slide.shapes.title.text.strip()}"

        for shape_idx, shape in enumerate(slide.shapes, 1):
            if shape.has_text_frame:
                text = "\n".join(p.text.strip() for p in shape.text_frame.paragraphs if p.text.strip())
                if text:
                    lines.append(text)
            if shape.has_table:
                for row in shape.table.rows:
                    cells = [c.text.strip().replace("\n", " ") for c in row.cells]
                    if any(cells):
                        lines.append(" | ".join(cells))
            if shape.shape_type == MSO_SHAPE_TYPE.PICTURE:
                img = shape.image
                images.append(
                    ExtractedImage(
                        data=img.blob,
                        mime_type=img.content_type or _guess_mime(img.ext),
                        location=f"slide {slide_idx}",
                        filename=f"slide_{slide_idx}_img_{shape_idx}.{img.ext}",
                    )
                )

        if slide.has_notes_slide and slide.notes_slide.notes_text_frame:
            notes = slide.notes_slide.notes_text_frame.text.strip()
            if notes:
                lines.append(f"[Speaker Notes]: {notes}")

        if lines:
            sections.append(
                ParsedSection(heading=slide_title, text="\n".join(lines), location=f"slide {slide_idx}")
            )

    return ParsedDocument(
        title=path.stem,
        sections=sections,
        images=images,
        metadata={"format": "pptx", "image_count": str(len(images))},
    )


def parse_pdf(path: Path) -> ParsedDocument:
    """Text, embedded images and scanned pages, using PDFium (BSD/Apache licensed)."""
    import pypdfium2 as pdfium
    import pypdfium2.raw as pdfium_c

    sections: list[ParsedSection] = []
    images: list[ExtractedImage] = []

    def add_image(picture, page_idx: int, name: str) -> None:
        buffer = io.BytesIO()
        picture.save(buffer, format="PNG")
        images.append(
            ExtractedImage(
                data=buffer.getvalue(),
                mime_type="image/png",
                location=f"page {page_idx}",
                filename=name,
            )
        )

    with PDF_LOCK:
        document = pdfium.PdfDocument(str(path))
        try:
            for page_idx, page in enumerate(document, 1):
                text = page.get_textpage().get_text_bounded().replace("\r\n", "\n").strip()
                if text:
                    sections.append(
                        ParsedSection(
                            heading=f"{path.stem} — Page {page_idx}",
                            text=text,
                            location=f"page {page_idx}",
                        )
                    )
                objects = list(
                    page.get_objects(
                        filter=[pdfium_c.FPDF_PAGEOBJ_IMAGE, pdfium_c.FPDF_PAGEOBJ_PATH]
                    )
                )
                # A page with almost no text is a scan or a drawing: read it as one image.
                if len(text) < 20 and objects:
                    picture = page.render(scale=150 / 72).to_pil()
                    add_image(picture, page_idx, f"pdf_p{page_idx}.png")
                    continue
                for number, item in enumerate(objects, 1):
                    if item.type == pdfium_c.FPDF_PAGEOBJ_IMAGE:
                        picture = item.get_bitmap(render=False).to_pil()
                        add_image(picture, page_idx, f"pdf_p{page_idx}_img{number}.png")
        finally:
            document.close()

    return ParsedDocument(
        title=path.stem,
        sections=sections,
        images=images,
        metadata={"format": "pdf", "image_count": str(len(images))},
    )


def parse_email(path: Path) -> ParsedDocument:
    msg = message_from_bytes(path.read_bytes(), policy=email_default_policy)
    subject = str(msg.get("Subject") or path.stem)
    sender = str(msg.get("From") or "")
    recipient = str(msg.get("To") or "")
    date = str(msg.get("Date") or "")
    header_block = "\n".join(
        line
        for line in [
            f"Subject: {subject}",
            f"From: {sender}" if sender else "",
            f"To: {recipient}" if recipient else "",
            f"Date: {date}" if date else "",
        ]
        if line
    )

    body_parts: list[str] = [header_block]
    images: list[ExtractedImage] = []
    attachments: list[str] = []
    files: list[tuple[str, bytes]] = []

    for part in msg.walk():
        if part.is_multipart():
            continue
        ctype = part.get_content_type()
        disp = str(part.get("Content-Disposition") or "").lower()
        payload = part.get_payload(decode=True)
        if payload is None:
            continue

        if ctype.startswith("image/"):
            fname = part.get_filename() or f"email_img.{ctype.split('/')[-1]}"
            images.append(
                ExtractedImage(
                    data=payload,
                    mime_type=ctype,
                    location=f"email:{fname}",
                    filename=fname,
                )
            )
        elif "attachment" in disp:
            if fname := part.get_filename():
                attachments.append(fname)
                files.append((fname, payload))
        elif ctype == "text/plain":
            body_parts.append(payload.decode(part.get_content_charset() or "utf-8", errors="replace"))
        elif ctype == "text/html":
            html = payload.decode(part.get_content_charset() or "utf-8", errors="replace")
            soup = BeautifulSoup(html, "html.parser")
            body_parts.append(soup.get_text("\n", strip=True))

    if attachments:
        body_parts.append("Attachments: " + ", ".join(attachments))

    return ParsedDocument(
        title=subject,
        sections=[ParsedSection(heading=subject, text="\n\n".join(p for p in body_parts if p.strip()))],
        images=images,
        metadata={"format": "eml", "image_count": str(len(images))},
        attachments=files,
    )


def parse_standalone_image(path: Path) -> ParsedDocument:
    mime = _guess_mime(path.suffix)
    return ParsedDocument(
        title=path.stem,
        sections=[],
        images=[
            ExtractedImage(
                data=path.read_bytes(),
                mime_type=mime,
                location="image",
                filename=path.name,
            )
        ],
        metadata={"format": path.suffix.lstrip(".").lower()},
    )
