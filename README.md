# Kestrel AI Workspace

An enterprise AI knowledge workspace. Teams ask questions about their own documents, databases and
systems, and get streamed answers with citations they can check.

> **Project status: early development.** The React workspace runs as a demo. The two RAG backends are
> starters. The Application Server is a folder structure only. The parts are **not yet connected**, and
> nothing here is ready for production or real company data. See [Current status](#current-status).

## Contents

- [Goals](#goals)
- [Scope](#scope)
- [Architecture](#architecture)
- [Projects](#projects)
- [Current status](#current-status)
- [Features](#features)
- [Answer flows](#answer-flows)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [Internal API contract](#internal-api-contract)
- [Security](#security)
- [Roadmap](#roadmap)
- [Contributing](#contributing)

## Goals

| Goal | Meaning |
| --- | --- |
| Grounded answers | Answers come from permitted sources and cite them |
| One entry point | The frontend talks only to the Application Server |
| Two answer modes | A fixed RAG pipeline for predictable questions, and agents for multi-step ones |
| Controlled access | Tenant, role and source permissions apply to every request |
| Self-hosting | Intended for on-premises Kubernetes, with a choice of model provider |
| Scale | Independently deployable services that can scale horizontally |

## Scope

### In scope

- Chat with streamed, cited answers, conversation history and export
- Knowledge source selection, document browsing and knowledge graph
- Prompt library with approval, research playbooks and research briefs
- Notifications, feedback, analytics, audit, user and quota administration
- Connectors: AWS S3, Azure Blob Storage, Confluence, SharePoint, databases and third-party APIs
- Ingestion: synchronisation, parsing, chunking and indexing
- Agents: document search, web search, live API, read-only SQL, charts and response writing

### Out of scope for now

- Writing to or changing connected source systems (connectors are read only)
- Training or fine-tuning models
- Native mobile applications

## Architecture

### Target design

```mermaid
flowchart LR
    UI[React frontend] -->|HTTPS and streaming| APP[Application Server]
    APP -->|signed internal context| NRAG[Normal RAG]
    APP -->|signed internal context| ARAG[Agentic RAG]
    APP --> DB[(Application database)]
    NRAG --> IDX[(Search index)]
    ARAG --> IDX
    ARAG --> LIVE[Live APIs, databases, web]
    SRC[S3, Blob, Confluence, SharePoint, databases] --> ING[Connectors and ingestion] --> IDX
    NRAG --> LLM[Model provider]
    ARAG --> LLM
```

Rules:

1. The frontend **never** calls a RAG backend.
2. The Application Server authenticates the user, applies quotas, stores conversations, chooses the
   RAG backend and relays the stream.
3. RAG backends are private. They accept only requests signed by the Application Server.
4. Every project is independent, with its own dependencies and deployment.

### Today

The frontend project contains its own Node.js and Express server and works on its own. It does not use
the Application Server or the RAG backends yet.

```mermaid
flowchart LR
    UI[React app] --> EXP[Express server.ts] --> FILE[(Local JSON file)]
    EXP --> AI[Demo answers or Gemini]
    EXP --> EXT[External REST APIs]
```

## Projects

| Project | Purpose | Technology |
| --- | --- | --- |
| [kestrel-ai-frontend](kestrel-ai-frontend/) | Web application and its current demo server | React 19, TypeScript, Vite, Tailwind CSS 4, Express |
| [kestrel-application-server-platform](kestrel-application-server-platform/) | Single backend for the frontend | Python (planned FastAPI) |
| [kestrel-normal-rag-platform](kestrel-normal-rag-platform/) | Fixed retrieve-then-answer pipeline, no agents | Python 3.12+, FastAPI |
| [kestrel-agentic-rag-platform](kestrel-agentic-rag-platform/) | Supervisor and agents managed by an orchestrator | Python 3.12+, FastAPI |

```text
Kestrel-AI-Workspace/
├── kestrel-ai-frontend/
│   ├── src/                 # React pages, components, context and API client
│   ├── server/              # Demo data store, demo answers, live API agent
│   └── server.ts            # Express API, streaming and WebSocket
├── kestrel-application-server-platform/
│   └── app/                 # api, core, services, models, schemas, db,
│                            # repositories, clients, streaming, events, workers
├── kestrel-normal-rag-platform/
│   └── app/                 # api, core, services, orchestrator, llm, models, schemas,
│                            # repositories, prompts, connectors, ingestion, workers
├── kestrel-agentic-rag-platform/
│   └── app/                 # as Normal RAG, plus agents and tools
├── .gitignore
└── README.md
```

Each project has its own README with its detailed layout.

### Normal RAG or Agentic RAG

| | Normal RAG | Agentic RAG |
| --- | --- | --- |
| Steps | Always the same | Chosen per question by a supervisor |
| Data | Indexed documents | Documents, web, live APIs, SQL |
| Output | Text and citations | Text, citations and charts |
| Model calls | One per answer | Several per answer |
| Best for | Direct questions, speed and lower cost | Questions that combine several sources |

### Agents

| Agent | Job |
| --- | --- |
| Supervisor | Chooses which agents a question needs |
| RAG | Searches internal documents |
| Web search | Searches the public web |
| API | Reads live APIs through registered connectors |
| SQL | Queries permitted databases, read only |
| Graph | Turns tables into bar, line, pie or table charts |
| Response | Writes the final answer with citations |

The orchestrator runs the chosen agents, applies time limits and isolates failures.

## Current status

| Area | State |
| --- | --- |
| Frontend user interface | Working as a demo |
| Frontend demo server | Working; several behaviours are simulated |
| Application Server | Folder structure only; nothing runs |
| Normal RAG pipeline | Runs with tests; in-memory keyword search that starts empty |
| Agentic RAG framework | Runs with tests; web, API and SQL tools are interfaces only |
| LLM providers | `echo` (no model), `openai_compatible`, `gemini` |
| Connectors, ingestion, workers | Placeholder folders in both RAG projects |
| Vector search, reranking | Not implemented |
| Kubernetes and monitoring | Not implemented |

## Features

These are available in the frontend demo. Full descriptions and step-by-step flows are in
[KESTREL_APPLICATION_FEATURES_AND_FLOWS.md](kestrel-ai-frontend/KESTREL_APPLICATION_FEATURES_AND_FLOWS.md).

| Area | Features |
| --- | --- |
| Access | Sign in, register, profile, role guards, daily quotas, light and dark theme |
| Workspace | Navigation, command palette, help, deep links |
| Chat | Streaming answers, slash commands, source mentions, attachments, styles, queue, edit and branch, compare, feedback, agent trace |
| Knowledge | Source selection, explorer, file scoping, citations, knowledge graph, live API connectors |
| Research | Prompt library and approval, variables, playbooks, research brief |
| History | Search, pin, rename, delete, Markdown and PDF export |
| Notifications | Notification centre, live pop-ups, reconnect, system alerts |
| Administration | Analytics, telemetry, users, quotas, audit, data sources, uploads, prompts, notifications, feedback |

### Roles

| Role | Can do |
| --- | --- |
| `member` | Chat and read sources |
| `analyst` | Also dashboard, feedback and prompt administration |
| `admin` | Everything, including users, sources and notifications |

## Answer flows

The first two flows describe the target design. They do not run end to end yet.

**Normal RAG**

```text
Question → Application Server (sign in, quota, signed context)
         → Normal RAG (verify, filter by tenant and source, retrieve, generate)
         → streamed answer and citations → Application Server → frontend
```

**Agentic RAG**

```text
Question → Application Server → Agentic RAG
         → rewrite follow-up → supervisor → selected agents
         → graph (if needed) → response → streamed answer, charts and citations
```

**Content ingestion (planned)**

```text
Source → connector → sync → parse → chunk → index → available to search
```

## Getting started

Commands are for PowerShell.

### Prerequisites

- Node.js 20 or later
- Python 3.12 or later
- Docker (optional)

### Frontend

```powershell
cd kestrel-ai-frontend
npm install
npm run dev
```

Open `http://localhost:3000`. Demo answers work without a model key.
Demo accounts are listed in the [frontend README](kestrel-ai-frontend/README.md).

| Command | Purpose |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Production build |
| `npm run lint` | TypeScript type check |

### Normal RAG or Agentic RAG

```powershell
cd kestrel-normal-rag-platform   # or kestrel-agentic-rag-platform
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -e ".[dev]"
pytest
uvicorn app.main:app --reload --port 8100
```

To run both at once, start the second on another port, for example `--port 8101`.
Both `docker-compose.yml` files use port 8100, so change one before starting both.

| Endpoint | Purpose |
| --- | --- |
| `GET /health/live` | Process is running |
| `GET /health/ready` | Fails until the public key is configured |
| `POST /internal/v1/answers` | Streamed answer |

The Application Server does not issue signed requests yet, so answers can currently be exercised only
through the tests, or with a token you sign yourself.

### Application Server

There is nothing to run yet.

## Configuration

Never commit secrets. Local `.env` files are ignored by Git.

### RAG projects (prefix `KESTREL_`)

| Setting | Purpose |
| --- | --- |
| `KESTREL_INTERNAL_PUBLIC_KEY` | Application Server public key; answers are refused without it |
| `KESTREL_LLM_PROVIDER` | `echo` (default), `openai_compatible` or `gemini` |
| `KESTREL_LLM_BASE_URL` | Model server address for `openai_compatible` |
| `KESTREL_LLM_API_KEY` | Provider key |
| `KESTREL_LLM_MODEL` | Model name |

`gemini` sends questions and evidence to an external service. Use `openai_compatible` with a
self-hosted model to keep data on premises.

### Frontend

| Setting | Purpose |
| --- | --- |
| `KESTREL_USE_LIVE_AI` | `true` to use a live model |
| `GEMINI_API_KEY` | Model key, used only by the server |
| `VITE_API_BASE_URL`, `VITE_WS_BASE_URL` | Optional server addresses. Values starting `VITE_` are visible in the browser |

## Internal API contract

`POST /internal/v1/answers`

- **Header:** `X-Internal-Context`, an RS256-signed token with audience `kestrel-internal` and an
  expiry. It carries `tenant`, `user_id`, `role`, `permissions`, `allowed_source_ids` and `run_id`.
- **Body:** `run_id`, `question`, `history` (up to 8), `source_ids`, `document_ids`, `style`
  (`balanced`, `concise`, `technical`) and `limits`. Identity is not accepted in the body.
- **Response:** server-sent events: `agent_step`, `chunk`, `chart` (Agentic only), `citations`,
  `done`, `error`.

## Security

**Do not use the frontend demo server with real data.** Among its known limitations:

- A request with no identity is treated as the admin user.
- Document source permissions are not enforced.
- Connector secrets are stored unencrypted in a local file.

The full list is in
[Part 4 of the features document](kestrel-ai-frontend/KESTREL_APPLICATION_FEATURES_AND_FLOWS.md#part-4-simulated-behaviour-and-known-limitations).

Required before production:

- Real authentication (for example single sign-on) in the Application Server
- Tenant and document permissions at both ingestion and retrieval
- Secrets in a secrets manager, and encryption in transit
- Read-only database accounts with row-level security
- Rate limits, audit logging, monitoring and load testing

## Roadmap

1. **Application Server:** authentication, conversations, database, RAG clients and streaming
2. **Integration:** move the frontend from the Express server to the Application Server
3. **Search:** persistent vector and keyword search
4. **Ingestion and connectors:** start with one source, then add the others
5. **Agent tools:** web search, API and SQL
6. **Operations:** Kubernetes deployment, observability, security review and load testing

Capacity targets are not yet set; they need expected user numbers and load tests.

## Contributing

- Keep the four projects independent.
- Keep routers thin, business rules in services and data access in repositories.
- Add tests for new behaviour, and run `pytest` or `npm run lint` before committing.
- Update the project README when its structure or behaviour changes.