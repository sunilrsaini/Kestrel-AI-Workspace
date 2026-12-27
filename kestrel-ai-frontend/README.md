# Kestrel AI Workspace

> **Source-grounded enterprise AI intelligence workspace** featuring hybrid semantic + keyword RAG, interactive Quick Peek citations, real-time WebSocket notifications, and role-based governance.

![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-7.0-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8.3-646CFF?style=flat-square&logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)
![Express](https://img.shields.io/badge/Express-4.21-000000?style=flat-square&logo=express&logoColor=white)
![Google GenAI](https://img.shields.io/badge/Gemini_API-@google/genai-4285F4?style=flat-square&logo=google&logoColor=white)

---

## Overview

**Kestrel AI Workspace** pairs a glassmorphic React workspace with an Express + WebSocket backend and server-side Google Gemini integration (`@google/genai`). Users can query curated internal knowledge bases (Confluence, Notion, Google Drive, GitHub, S3), inspect exact source excerpts without leaving the thread, run multi-step playbooks, and collaborate inside a permission-controlled enterprise console.

---

## Key Features

### Grounded Chat & Retrieval-Augmented Generation (RAG)
- **Hybrid Semantic + Keyword RAG**: Generates vector embeddings with `gemini-embedding-2` (cached automatically per document) combined with keyword scoring to surface the top matching document excerpts.
- **SSE Streaming & Resilient Retries**: Real-time Server-Sent Events (`POST /api/chat/stream`) with automatic retry/fallback handling (`gemini-4-hydrogen` → `gemini-3.1-flash-lite`), message editing/branching, response regeneration, and Markdown export (`.md`).
- **Interactive `CitationCard` with Quick Peek**: Hovering or keyboard-focusing any citation chip or inline `[n]` marker opens a floating Quick Peek preview displaying the source type, section, title, and excerpt; clicking opens the full `SourceDrawer`.
- **Contextual Follow-Up Suggestions**: Automatically generates up to 3 relevant next-step prompts after each grounded response.

### Power Composer
- **Slash Commands & Mentions**: Includes `/` slash commands for prompt templates and response modes (`/balanced`, `/concise`, `/technical`), `@` data-source mentions, and local text-file attachment (`.txt`, `.md`, `.json`, `.csv`, `.log`).
- **Sequential Message Queue**: Queue follow-up questions while a response is in progress and run them automatically in order.

### Security, RBAC & Administration Console
- **Authentication & User Profiles**: Cookie + header-based session authentication (`kestrel_uid` / `x-user-id`) with scrypt-hashed passwords, registration, sign-in/sign-out, quick demo account switching, and self-service profile/password updates.
- **Role-Based Access Control (RBAC)**: Server-side permission enforcement across `admin`, `analyst`, and `member` roles with dedicated admin views:
  - **Analytics Dashboard (`/admin/dashboard`)**: Usage metrics, token accounting, and date-range filtering (`7d`, `30d`, `90d`).
  - **User & Quota Management (`/admin/users`)**: Create/edit users, assign roles, reset passwords, view audit logs, and configure per-role daily query/token quotas.
  - **Data Sources (`/admin/data-sources`)**: Manage repositories, sync statuses, and indexed documents.
  - **Prompt Library (`/admin/prompts`)**: Curate suggested prompts with role visibility controls.
  - **Feedback Triage (`/admin/feedback`)**: Review user ratings (`helpful` / `not_helpful`), inspect flagged Q&A excerpts, and export triage reports.
  - **Notifications Broadcast (`/admin/notifications`)**: Create, schedule, or publish targeted announcements delivered immediately over WebSockets (`/ws/notifications`).

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | React 19, TypeScript, React Router DOM 7, Tailwind CSS v4, Motion, Lucide React |
| **Backend** | Node.js, Express 4, `ws` (WebSocket server), `tsx` |
| **AI & Embeddings** | `@google/genai` (`gemini-4-hydrogen`, `gemini-3.1-flash-lite`, `gemini-embedding-2`) |
| **Persistence** | Local JSON store persisted automatically to `.data/kestrel-db.json` |
| **Build Tooling** | Vite 8, `@tailwindcss/vite`, TypeScript (`tsc --noEmit`) |

---

## Project Structure

```text
├── server.ts                        # Express API, SSE chat streaming, WebSocket server & Vite middleware
├── server/
│   └── store.ts                     # Seeded workspace state, scrypt auth, quotas, analytics & JSON persistence
├── src/
│   ├── App.tsx                      # Router & permission-gated route definitions
│   ├── index.css                    # Tailwind CSS v4 theme & glassmorphic surface utilities
│   ├── shared/
│   │   └── types.ts                 # Shared TypeScript domain contracts (User, Citation, DataSource, etc.)
│   ├── context/
│   │   ├── AuthContext.tsx          # Session, account switching, RBAC helpers, theme & quota state
│   │   └── NotificationContext.tsx  # WebSocket /ws/notifications client & toast/inbox state
│   ├── services/
│   │   └── api.ts                   # Typed fetch wrapper with active user header & credentials
│   └── components/
│       ├── auth/                    # Split-card Login / Registration page
│       ├── chat/                    # ChatPage, MessageThread, MessageComposer, CitationCard, SourceDrawer
│       ├── admin/                   # Dashboard, Users, Data Sources, Prompts, Notifications & Feedback views
│       ├── layout/                  # Sticky AppShell, NotificationCenter, ToastStack & Footer
│       └── common/                  # Shared drawers, status indicators, PermissionGate & AccessDeniedPage
├── .env.example                     # Environment variable template
├── metadata.json                    # App capabilities & metadata
└── package.json                     # Dependencies & npm scripts
```

---

## Setup Guide

### 1. Prerequisites
- **Node.js** `v20+` (or `v22+` recommended)
- **npm** (or **bun**)
- A **Google Gemini API Key** for live chat streaming, follow-up suggestions, and embeddings

### 2. Install Dependencies
```bash
npm install
```

### 3. Configure Environment Variables
Copy `.env.example` to `.env` and set your Gemini API key:

```bash
cp .env.example .env
```

Edit `.env`:
```env
GEMINI_API_KEY="your_gemini_api_key_here"
APP_URL="http://localhost:3000"
```

> **Security Note:** `GEMINI_API_KEY` is read strictly on the Node.js server (`server.ts`) and is never exposed to the browser bundle.

### 4. Run in Development Mode
Starts the unified Express + WebSocket + Vite middleware server on port **3000**:

```bash
npm run dev
```

Open **http://localhost:3000** in your browser.

### 5. Build & Run for Production
Compile the production frontend assets into `dist/` and start the server in production mode:

```bash
npm run build
NODE_ENV=production npm start
```

### Available Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Starts `server.ts` via `tsx` with Vite dev middleware & WebSocket server on port `3000` |
| `npm run build` | Builds the production React bundle into `dist/` via Vite |
| `npm start` | Runs `node server.ts` (serves `dist/` when `NODE_ENV=production`) |
| `npm run lint` | Runs TypeScript type-checking (`tsc --noEmit`) |
| `npm run preview` | Previews the Vite build locally |
| `npm run clean` | Removes `dist/` and compiled artifacts |

---

## Seeded Demo Accounts

All seeded workspace accounts share the demo password **`Kestrel@2026`** and are also available via one-click **Quick Workspace Access** buttons on `/login`:

| Name | Email | Role | Access Scope |
| :--- | :--- | :--- | :--- |
| **Elena Vance** | `elena.vance@kestrel.internal` | `admin` | Full workspace & admin access (`users`, `sources`, `prompts`, `notifications`, `feedback`, `dashboard`) |
| **Marcus Chen** | `marcus.chen@kestrel.internal` | `analyst` | Chat + analytics dashboard, prompts & feedback triage |
| **Priya Nair** | `priya.nair@kestrel.internal` | `member` | Chat workspace & read access to active data sources |

---

## Application Routes & Core Endpoints

### Frontend Routes
- `/login` — Sign-in, self-registration, and one-click demo account access
- `/chat` & `/chat/:conversationId` — Main AI workspace with source sidebar, thread & Quick Peek citations
- `/admin/dashboard` — Usage & token analytics
- `/admin/users` — User directory, role assignments, quotas & audit log
- `/admin/data-sources` — Repository management & document indexing
- `/admin/prompts` — Curated prompt library
- `/admin/notifications` — Broadcast & scheduled WebSocket announcements
- `/admin/feedback` — Answer feedback triage queue

### Backend API & Real-Time Channels
- **Auth & Profile**: `GET /api/auth/me`, `POST /api/auth/login`, `POST /api/auth/register`, `POST /api/auth/switch-user`, `PATCH /api/auth/profile`, `POST /api/auth/sign-out`
- **Chat & Grounding**: `POST /api/chat/stream` (SSE), `GET/POST/PATCH/DELETE /api/conversations`, `GET /api/sources`, `GET /api/prompts`, `POST /api/feedback`
- **Notifications**: `GET /api/notifications`, `PATCH /api/notifications/:id/read`, `POST /api/notifications/read-all`, plus WebSocket channel `ws://localhost:3000/ws/notifications`
- **Admin (RBAC-protected)**: `/api/admin/analytics`, `/api/admin/users`, `/api/admin/sources`, `/api/admin/prompts`, `/api/admin/notifications`, `/api/admin/feedback`

---

## Persistence
- **Local Persistence**: Workspace state (users, conversations, embeddings, quotas, audit logs, notifications, feedback) is automatically saved to `.data/kestrel-db.json` and flushed cleanly on shutdown.
