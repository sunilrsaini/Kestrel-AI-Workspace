# Kestrel Normal RAG Platform

Independent private FastAPI backend for the Application Server. Unlike the
agentic project, this project has no agents, supervisor or tool selection.

## Structure

```text
kestrel-normal-rag-platform/
├── app/
│   ├── api/              # HTTP routes and dependencies
│   ├── core/             # Configuration, security and errors
│   ├── connectors/       # Placeholder packages for source integrations
│   │   ├── s3/           # AWS S3
│   │   ├── azure_blob/
│   │   ├── confluence/
│   │   ├── sharepoint/
│   │   ├── database/
│   │   └── third_party_api/
│   ├── ingestion/        # Placeholder packages for document processing
│   │   ├── sync/
│   │   ├── parsing/
│   │   ├── chunking/
│   │   └── indexing/
│   ├── llm/              # Base client, provider factory and providers
│   ├── models/           # Internal data models
│   ├── orchestrator/     # Fixed RAG pipeline
│   ├── prompts/          # Answer instructions
│   ├── repositories/     # Document storage interface and development implementation
│   ├── schemas/          # API and stream contracts
│   ├── services/         # Authorization and retrieval
│   ├── utils/            # SSE formatting
│   ├── workers/          # Placeholder for background jobs
│   └── main.py           # Application wiring
├── tests/
├── infra/
├── Dockerfile
├── docker-compose.yml
├── Makefile
└── pyproject.toml
```

## Flow

The internal answer endpoint checks the signed Application Server context and
permissions, retrieves documents from selected authorized sources, streams an
answer and returns citations. If no documents match, it reports that no
supporting source was found. The `agent_step` event name is retained for
compatibility with the existing stream contract; no agent is involved.

## Run and test

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -e ".[dev]"
pytest
uvicorn app.main:app --reload --port 8100
```

Set `KESTREL_INTERNAL_PUBLIC_KEY` to the Application Server's public key.
`KESTREL_LLM_PROVIDER` is `auto` by default: it follows `KESTREL_LLM_PROVIDER_PRIORITY` when an OpenAI
or Gemini key is set and otherwise answers with the `echo` stub. It can also name one provider (`echo`,
`openai_compatible` or `gemini`), configured with `KESTREL_LLM_*`. OpenAI and Gemini use their own
`KESTREL_OPENAI_API_KEY` and `KESTREL_GEMINI_API_KEY`, and send data to an external service.

## Ingestion

`POST /internal/v1/ingest` with `{"run_id": "...", "source_ids": [], "file_ids": []}` downloads, parses,
chunks, embeds and stores files. The signed context needs the `knowledge:ingest` permission and must list
the sources in `allowed_source_ids`.

Datasources are configured by operators in `KESTREL_CONNECTORS`, never sent by callers:

```json
[
  {"tenant": "t1", "source_id": "hr", "type": "local", "settings": {"root_path": "/data/hr"}},
  {"tenant": "t1", "source_id": "wiki", "type": "confluence",
   "settings": {"base_url": "https://gateway.example/api", "api_token": "...",
                "allowed_download_hosts": "files.example"}}
]
```

- `s3`, `azure_blob`, `sharepoint`, `confluence` and `database` expect a REST file gateway
  (`GET /files`, `GET /files/{id}/content`). Native service APIs are not implemented, and the list must
  not be paginated.
- `sync_deletions` removes files that the source no longer lists. It is on for `local` only by default.
- Supported: text, Markdown, HTML, XML, YAML, JSON, CSV/TSV, XLSX, DOCX, PPTX, PDF, EML (with
  attachments) and PNG/JPEG/WebP/GIF. Other types, including `.doc`, `.xls`, `.ppt` and `.msg`, are
  reported and skipped.
- PDF, DOCX, PPTX and HTML use the open-source `unstructured` package directly. The existing parsers
  retain email attachments, spreadsheet rows and other formats; PDFium extracts PDF images and renders
  scanned pages for the configured vision client. If images cannot be read, ingestion reports an
  incomplete document and keeps its previous indexed chunks.
- `KESTREL_PARSER_BACKEND=auto` uses Unstructured for these formats and reports a warning if it must
  fall back to the basic parser. Set it to `unstructured` to fail instead, or `native` for the basic
  parsers. `KESTREL_UNSTRUCTURED_STRATEGY=fast` is the default for PDFs. Other strategies may require
  separate OCR tools and model downloads; they are not included in the Docker image.
- Unstructured's PDF dependencies on Windows currently support Python 3.12, not 3.13; the Docker image
  uses Python 3.12. Unstructured and PDFium have permissive open-source licences, but review their
  dependency and model licences before deployment.
- **Vector store:** the first entry of `KESTREL_VECTOR_STORE_PRIORITY` with a URL is used. **Embeddings:**
  the first of `KESTREL_EMBEDDING_PROVIDER_PRIORITY` with a key. Neither fails over at run time, because
  a second store or model cannot see the first one's data. Changing the model starts a new, empty
  collection, so run ingestion again.
- Ingestion runs inside the request. Ingest large sources in small `file_ids` batches.

## PostgreSQL connections

All three services share one PostgreSQL server (14 or newer). Set `KESTREL_DATABASE_URL`, for example
`postgresql://user:password@host:5432/kestrel`. Without it nothing connects. Pool limits and timeouts
(`KESTREL_DB_*`) are in [`app/core/config.py`](app/core/config.py). Use
`async with database.session() as session:` for all access, and never call a model or stream a
response inside that block. See the
[Agentic RAG guide](../kestrel-agentic-rag-platform/README.md#postgresql-connections) for each setting
and how to size the pools.

Without a vector store URL, the document repository is in memory and starts empty.
Reranking, hybrid search for ChromaDB and Qdrant, background ingestion jobs,
cancellation and compare endpoints are not implemented. This is a starter, not a
production-ready deployment.
