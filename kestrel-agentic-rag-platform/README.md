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
| `LLM_PROVIDER` | `echo` (default, no model), `openai_compatible` or `gemini` |
| `LLM_BASE_URL` | Model server address (required for `openai_compatible`) |
| `LLM_API_KEY` | Provider key (required for `gemini`) |
| `LLM_MODEL` | Model name |

`gemini` sends questions and evidence to an external service. Use `openai_compatible` with a
self-hosted model to keep data on premises.

## Add an LLM provider

1. Create a class in `app/llm/providers` that subclasses `BaseLLMClient` and implements `_stream`.
2. Register it in `PROVIDERS` in `app/llm/factory.py`.
3. Set `KESTREL_LLM_PROVIDER`.

One provider is active per deployment.

## Not yet implemented

- Vector and keyword search (the repository is in memory and starts empty)
- Ingestion, reranking, and real web search, API and database tools
- Cancel, compare and capabilities endpoints; usage and suggestion events
