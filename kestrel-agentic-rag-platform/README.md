# Kestrel Agentic RAG Platform

A private FastAPI backend. A supervisor chooses the agents a question needs, and an orchestrator runs them.
Only the Application Server calls it.

## Agents

```mermaid
flowchart LR
    Q[Question] --> R[Rewrite] --> S[Supervisor]
    S --> RAG[rag] & WEB[web_search] & API[api] & SQL[sql]
    RAG & WEB & API & SQL --> G[graph, if chosen]
    G --> A[response]
```

| Part | Job | Runs when |
| --- | --- | --- |
| Orchestrator | Runs the steps, time limits, failures, streamed events | Always |
| Supervisor | Picks agents from those the user may use. Falls back to `rag` | Always |
| `rag` | Searches internal documents | Chosen |
| `web_search` | Searches the public web | A web search tool is configured |
| `api` | Reads live APIs | A selected, permitted connector exists |
| `sql` | Queries a database, read only | The database is a selected, permitted source |
| `graph` | Turns tables into bar, line, pie or table charts | Chosen, after the other agents |
| `response` | Writes the final answer with citations | Always, last |

**Add an agent:** create `app/agents/<name>/agent.py` that subclasses `BaseAgent`, set `name` and
`description`, and list it in `app/agents/registry.py`. The supervisor then sees it.

**Connect a tool:** implement an interface from `app/tools/base.py` and pass it as
`create_app(tools=Tools(...))`. No real tools are included, so only `rag` and `graph` are offered by default.

**SQL safety:** the statement check is only a first filter. Use a read-only database account with
row-level security.

**Charts:** `chart` is a new event. The Application Server must forward it and the frontend must draw it.

## Structure

```text
kestrel-agentic-rag-platform/
├── app/
│   ├── main.py            # Application factory and wiring
│   ├── core/              # Core: config, logging, errors, security
│   ├── connectors/        # Placeholder packages for source integrations
│   │   ├── s3/
│   │   ├── azure_blob/
│   │   ├── confluence/
│   │   ├── sharepoint/
│   │   ├── database/
│   │   └── third_party_api/
│   ├── ingestion/         # Placeholder packages for document processing
│   │   ├── sync/
│   │   ├── parsing/
│   │   ├── chunking/
│   │   └── indexing/
│   ├── api/               # Routers only
│   │   ├── router.py
│   │   ├── dependencies.py
│   │   └── v1/            # answers, health
│   ├── services/          # Business logic
│   ├── orchestrator/      # Runs the chosen agents
│   ├── agents/            # All agents
│   │   ├── base.py
│   │   ├── registry.py    # List of agents
│   │   ├── supervisor/    # Chooses agents, rewrites follow-ups
│   │   ├── rag/
│   │   ├── web_search/
│   │   ├── api/
│   │   ├── sql/
│   │   ├── graph/
│   │   └── response/
│   ├── tools/             # Web, API and database interfaces
│   ├── llm/               # LLM clients
│   │   ├── base.py        # BaseLLMClient
│   │   ├── factory.py     # Chooses the provider
│   │   └── providers/     # openai_compatible, gemini, echo
│   ├── models/            # All internal data models
│   ├── schemas/           # All request, response and event schemas
│   ├── repositories/      # Data access
│   ├── prompts/           # Prompt templates
│   ├── utils/
│   └── workers/           # Placeholder for background jobs
├── tests/                 # unit and integration
├── infra/
├── Dockerfile
├── docker-compose.yml
├── Makefile
└── pyproject.toml
```

## Dependency direction

`api → services → orchestrator → agents → llm and tools`; the `rag` agent reaches `repositories`
through the retrieval service.
Routers hold no business logic, and agents never name a provider.

## Run (PowerShell)

```powershell
python -m venv .venv; .\.venv\Scripts\Activate.ps1
pip install -e ".[dev]"
pytest
uvicorn app.main:app --reload --port 8100
```

## Settings (prefix `KESTREL_`)

| Setting | Purpose |
| --- | --- |
| `INTERNAL_PUBLIC_KEY` | Public key of the Application Server. Answers are refused until it is set |
| `LLM_PROVIDER` | `auto` (default: priority list if an OpenAI or Gemini key is set, else `echo`), `echo`, `openai_compatible` or `gemini` |
| `LLM_BASE_URL` | Model server address (required for `openai_compatible`) |
| `LLM_API_KEY` | Provider key (required for `gemini`) |
| `LLM_MODEL` | Model name |

`gemini` sends questions and evidence to an external service. Use `openai_compatible` with a
self-hosted model to keep data on premises.

## Ingestion

Works the same as in the Normal RAG service: see its
[ingestion guide](../kestrel-normal-rag-platform/README.md#ingestion). Without a vector store URL, the
repository is in memory and starts empty.

## PostgreSQL connections

All three services share one PostgreSQL server (14 or newer). Set `KESTREL_DATABASE_URL`, for example
`postgresql://user:password@host:5432/kestrel`. Without it nothing connects. Defaults are in
[`app/core/config.py`](app/core/config.py); override them with environment variables.

| Setting | Default | Purpose |
| --- | --- | --- |
| `DB_POOL_SIZE` | 5 | Connections a process keeps for reuse |
| `DB_MAX_OVERFLOW` | 5 | Extra connections for bursts, closed when returned |
| `DB_POOL_TIMEOUT_SECONDS` | 10 | Wait for a free connection, then answer 503 |
| `DB_CONNECT_TIMEOUT_SECONDS` | 10 | Wait to open a connection |
| `DB_POOL_RECYCLE_SECONDS` | 1800 | Replace older connections |
| `DB_IDLE_TIMEOUT_SECONDS` | 300 | PostgreSQL closes connections idle this long |
| `DB_STATEMENT_TIMEOUT_SECONDS` | 30 | PostgreSQL cancels longer queries |
| `DB_IDLE_IN_TRANSACTION_TIMEOUT_SECONDS` | 60 | PostgreSQL ends abandoned transactions |

- Use `async with database.session() as session:` for all access, and keep the block short. Never call
  a model or stream a response inside it.
- Keep the sum over all services of `processes × (pool size + overflow)` below the server's
  `max_connections`, leaving room for migrations and administrators.
- `/health/ready` runs `SELECT 1`, so frequent probes keep one connection open per process.
- Behind PgBouncer, set the three PostgreSQL-enforced timeouts to `0` and configure them there.
  PgBouncer transaction mode also needs asyncpg's prepared statement cache turned off.

## Add an LLM provider

1. Create a class in `app/llm/providers` that subclasses `BaseLLMClient` and implements `_stream`.
2. Register it in `PROVIDERS` in `app/llm/factory.py`.
3. Set `KESTREL_LLM_PROVIDER`.

One provider is active per deployment.

## Not yet implemented

- Reranking, hybrid search for ChromaDB and Qdrant, and real web search, API and database tools
- Background ingestion jobs and native S3, Azure, SharePoint, Confluence and database connectors
- Cancel, compare and capabilities endpoints; usage and suggestion events
