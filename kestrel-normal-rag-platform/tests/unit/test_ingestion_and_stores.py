import io
from email.message import EmailMessage
from pathlib import Path

import httpx
import openpyxl
import pytest
from docx import Document as DocxDocument
from docx.shared import Inches
from PIL import Image
from pptx import Presentation
from pptx.util import Inches as PptxInches
from pypdf import PdfReader, PdfWriter

from app.connectors.base import ConnectorConfig
from app.connectors.registry import ConnectorRegistry
from app.core.config import Settings
from app.ingestion.chunking.chunker import ProviderAwareChunker
from app.ingestion.parsing.router import DocumentParser
from app.ingestion.pipeline import IngestionPipeline
from app.llm.embeddings import BaseEmbeddingClient, create_embedding_client
from app.llm.vision import BaseVisionClient
from app.repositories.chroma import ChromaDocumentRepository

# Minimal valid 1x1 PNG bytes
TINY_PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc\xf8\xcf\xc0"
    b"\x00\x00\x03\x01\x01\x00\x18\xdd\x8d\xb0\x00\x00\x00\x00IEND\xaeB`\x82"
)


def _pdf(*pages: str) -> bytes:
    """A minimal PDF. Each page shows its text; an empty string draws a box, like a scan."""
    count = len(pages)
    kids = " ".join(f"{4 + 2 * i} 0 R" for i in range(count))
    objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        f"<< /Type /Pages /Kids [{kids}] /Count {count} >>",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    for index, text in enumerate(pages):
        stream = f"BT /F1 12 Tf 72 700 Td ({text}) Tj ET" if text else "72 72 200 200 re f"
        objects.append(
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            f"/Resources << /Font << /F1 3 0 R >> >> /Contents {5 + 2 * index} 0 R >>"
        )
        objects.append(f"<< /Length {len(stream)} >>\nstream\n{stream}\nendstream")
    out, offsets = "%PDF-1.4\n", []
    for number, body in enumerate(objects, 1):
        offsets.append(len(out))
        out += f"{number} 0 obj\n{body}\nendobj\n"
    table = "".join(f"{offset:010d} 00000 n \n" for offset in offsets)
    return (
        f"{out}xref\n0 {len(objects) + 1}\n0000000000 65535 f \n{table}"
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{len(out)}\n%%EOF"
    ).encode("latin-1")


class FakeVision(BaseVisionClient):
    provider_name = "fake-vision"

    async def describe_image(self, image_bytes: bytes, mime_type: str) -> str:
        return f"Diagram showing {len(image_bytes)} bytes ({mime_type})"


class FakeEmbedding(BaseEmbeddingClient):
    def __init__(self, name: str, *, fail: bool = False, max_tokens: int = 2048) -> None:
        self.provider_name = name
        self.max_input_tokens = max_tokens
        self.dimensions = 4
        self._fail = fail

    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        if self._fail:
            raise RuntimeError(f"{self.provider_name} down")
        return [[0.1, 0.2, 0.3, 0.4] for _ in texts]


@pytest.mark.anyio
async def test_priority_picks_one_embedding_provider_and_never_reuses_the_llm_key():
    async with httpx.AsyncClient() as http:
        client = create_embedding_client(
            Settings(
                _env_file=None,
                embedding_provider_priority=["gemini", "openai"],
                openai_api_key="sk-test",
                gemini_api_key="gm-test",
            ),
            http,
        )
        assert client.provider_name == "gemini"
        self_hosted = Settings(
            _env_file=None, llm_api_key="private", openai_api_key="", gemini_api_key=""
        )
        assert create_embedding_client(self_hosted, http) is None


@pytest.mark.anyio
async def test_parsers_extract_text_and_embedded_images(tmp_path: Path):
    parser = DocumentParser(
        parse_images=True, vision_client=FakeVision(), parser_backend="unstructured"
    )

    # 1. Markdown
    md = tmp_path / "guide.md"
    md.write_text("# Intro\nHello markdown\n## Details\nMore text", encoding="utf-8")
    assert "More text" in (await parser.parse(md)).full_text()

    # 2. JSON & CSV
    js = tmp_path / "data.json"
    js.write_text('{"service": "kestrel", "status": "ok"}', encoding="utf-8")
    assert "kestrel" in (await parser.parse(js)).full_text()

    csv_file = tmp_path / "metrics.csv"
    csv_file.write_text("region,count\nEU,42\n", encoding="utf-8")
    assert "EU" in (await parser.parse(csv_file)).full_text()

    # 3. Excel (.xlsx)
    xlsx = tmp_path / "sheet.xlsx"
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(["Env", "Replicas"])
    ws.append(["prod", 3])
    wb.save(xlsx)
    assert "Replicas: 3" in (await parser.parse(xlsx)).full_text()

    # 4. Word (.docx) with embedded image
    docx_path = tmp_path / "doc.docx"
    doc = DocxDocument()
    doc.add_heading("Architecture", level=1)
    doc.add_paragraph("Word paragraph content.")
    doc.add_picture(io.BytesIO(TINY_PNG), width=Inches(1.0))
    doc.save(str(docx_path))
    parsed_docx = await parser.parse(docx_path)
    assert parsed_docx.metadata["parser"] == "unstructured"
    assert len(parsed_docx.images) == 1
    assert "Diagram showing" in parsed_docx.full_text()

    # 5. PowerPoint (.pptx) with embedded image
    pptx_path = tmp_path / "deck.pptx"
    prs = Presentation()
    slide = prs.slides.add_slide(prs.slide_layouts[5])
    slide.shapes.title.text = "Slide Title"
    slide.shapes.add_picture(io.BytesIO(TINY_PNG), PptxInches(1), PptxInches(2))
    prs.save(str(pptx_path))
    parsed_pptx = await parser.parse(pptx_path)
    assert parsed_pptx.metadata["parser"] == "unstructured"
    assert len(parsed_pptx.images) == 1
    assert "Slide Title" in parsed_pptx.full_text()
    assert "Diagram showing" in parsed_pptx.full_text()

    # 6. PDF (.pdf) with embedded image
    pdf_path = tmp_path / "sample.pdf"
    pdf_path.write_bytes(_pdf("Customers may request a refund within 30 days.", ""))
    parsed_pdf = await parser.parse(pdf_path)
    assert parsed_pdf.metadata["parser"] == "unstructured"
    # The second page has no text, so it is rendered and read as an image.
    assert [image.location for image in parsed_pdf.images] == ["page 2"]
    assert "refund within 30 days" in parsed_pdf.full_text()
    assert "Diagram showing" in parsed_pdf.full_text()

    # 7. Email (.eml) with inline image
    eml_path = tmp_path / "mail.eml"
    msg = EmailMessage()
    msg["Subject"] = "Quarterly Update"
    msg["From"] = "alice@example.com"
    msg.set_content("Email body text.")
    msg.add_attachment(TINY_PNG, maintype="image", subtype="png", filename="chart.png")
    eml_path.write_bytes(msg.as_bytes())
    parsed_eml = await parser.parse(eml_path)
    assert len(parsed_eml.images) == 1
    assert "Quarterly Update" in parsed_eml.full_text()
    assert "Diagram showing" in parsed_eml.full_text()


@pytest.mark.anyio
async def test_scanned_pdf_without_vision_is_incomplete(tmp_path: Path):
    pdf_path = tmp_path / "scanned.pdf"
    pdf_path.write_bytes(_pdf(""))

    parsed = await DocumentParser(parser_backend="unstructured").parse(pdf_path)

    assert parsed.metadata["parser"] == "unstructured"
    assert parsed.images
    assert parsed.incomplete
    assert any("Images were not read" in warning for warning in parsed.warnings)


@pytest.mark.anyio
async def test_empty_vision_result_is_incomplete(tmp_path: Path):
    class EmptyVision(BaseVisionClient):
        provider_name = "empty"

        async def describe_image(self, image_bytes: bytes, mime_type: str) -> str:
            return ""

    image = tmp_path / "image.png"
    image.write_bytes(TINY_PNG)
    parsed = await DocumentParser(vision_client=EmptyVision()).parse(image)

    assert parsed.incomplete
    assert any("could not be read" in warning for warning in parsed.warnings)


@pytest.mark.anyio
async def test_pdf_embedded_image_is_read_with_unstructured(tmp_path: Path):
    image_pdf = io.BytesIO()
    Image.new("RGB", (20, 20), "red").save(image_pdf, format="PDF")
    writer = PdfWriter()
    writer.add_page(PdfReader(io.BytesIO(_pdf("Some readable text is present on this page."))).pages[0])
    writer.pages[0].merge_page(PdfReader(io.BytesIO(image_pdf.getvalue())).pages[0])
    pdf_path = tmp_path / "with-image.pdf"
    with pdf_path.open("wb") as file:
        writer.write(file)

    parsed = await DocumentParser(
        parser_backend="unstructured", vision_client=FakeVision()
    ).parse(pdf_path)

    assert parsed.metadata["parser"] == "unstructured"
    assert "readable text" in parsed.full_text()
    assert parsed.images and "Diagram showing" in parsed.full_text()


@pytest.mark.anyio
async def test_ingestion_pipeline_with_chromadb_mock(tmp_path: Path):
    source_dir = tmp_path / "docs"
    source_dir.mkdir()
    (source_dir / "policy.md").write_text("# Policy\nRate limit is 100 req/s.", encoding="utf-8")

    upserted_payloads: list[dict] = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/collections"):
            return httpx.Response(200, json={"id": "col-123", "name": "kestrel_documents"})
        if request.url.path.endswith("/upsert"):
            upserted_payloads.append(request.read().decode("utf-8"))
            return httpx.Response(201, json={})
        if request.url.path.endswith("/get"):
            return httpx.Response(200, json={"ids": [], "metadatas": []})
        if request.url.path.endswith("/query"):
            return httpx.Response(
                200,
                json={
                    "documents": [["Policy\nRate limit is 100 req/s."]],
                    "metadatas": [[{"document_id": "policy.md", "tenant": "t1", "source_id": "s1", "title": "policy"}]],
                },
            )
        return httpx.Response(404)

    transport = httpx.MockTransport(handler)
    async with httpx.AsyncClient(transport=transport) as http:
        settings = Settings(chromadb_url="http://chromadb:8000", ingestion_parse_images=False)
        emb = FakeEmbedding("openai")
        repo = ChromaDocumentRepository(settings, http, emb)
        pipeline = IngestionPipeline(
            settings=settings,
            connectors=ConnectorRegistry(http),
            parser=DocumentParser(parse_images=False),
            embeddings=emb,
            repository=repo,
        )
        report = await pipeline.run(
            [
                ConnectorConfig(
                    source_id="s1",
                    connector_type="local",
                    tenant="t1",
                    settings={"root_path": str(source_dir)},
                )
            ]
        )
        assert report.connectors_resolved == 1
        assert report.files_processed == 1
        assert report.chunks_indexed >= 1
        assert report.vector_store == "chromadb"
        assert report.embedding_provider == "openai"
        assert len(upserted_payloads) == 1

        docs = await repo.search(
            tenant="t1", query="rate limit", source_ids={"s1"}, document_ids=set(), limit=3
        )
        assert len(docs) == 1
        assert "100 req/s" in docs[0].content


def test_chunker_bounds_by_provider_tokens():
    from app.ingestion.parsing.models import ParsedDocument, ParsedSection

    chunker = ProviderAwareChunker(chunk_size_tokens=512, chunk_overlap_tokens=32, provider_max_tokens=200)
    parsed = ParsedDocument(
        title="Long",
        sections=[ParsedSection(heading="Sec", text="word " * 400)],
    )
    chunks = chunker.chunk(parsed, document_id="d1", tenant="t1", source_id="s1")
    assert len(chunks) > 1
    assert all(len(c.content) <= (200 - 64) * 4 for c in chunks)
