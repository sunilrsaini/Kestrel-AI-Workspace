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
`KESTREL_LLM_PROVIDER` selects `echo` (offline development default),
`openai_compatible` or `gemini`. Configure the model and credentials for the
selected provider; Gemini sends data to an external service.

## PostgreSQL connections

All three services share one PostgreSQL server (14 or newer). Set `KESTREL_DATABASE_URL`, for example
`postgresql://user:password@host:5432/kestrel`. Without it nothing connects. Pool limits and timeouts
(`KESTREL_DB_*`) are in [`app/core/config.py`](app/core/config.py). Use
`async with database.session() as session:` for all access, and never call a model or stream a
response inside that block. See the
[Agentic RAG guide](../kestrel-agentic-rag-platform/README.md#postgresql-connections) for each setting
and how to size the pools.

The document repository is an in-memory development implementation that starts
empty. Production search, ingestion, reranking, live connectors, cancellation,
and compare endpoints are not implemented. This is a starter, not a
production-ready deployment.
