# Kestrel AI Workspace: Features and End-to-End Flows

> **Version:** 1.0.0
> **Application type:** Full-stack AI knowledge workspace (React, Vite, Express, WebSocket, Server-Sent Events)
> **Default mode:** Grounded Demo Q&A. Live Gemini answers need `KESTREL_USE_LIVE_AI=true` and `GEMINI_API_KEY`. Live API connectors make real HTTP calls in both modes.
> **Basis:** This document describes what the source code does. It was written by reading the code, not by running the application. Simulated behaviour and known gaps are collected in [Part 4](#part-4-simulated-behaviour-and-known-limitations).

## How to read this document

| Part | Content |
| --- | --- |
| [Part 1](#part-1-overview) | What the application is, how it is built, how to run it, who can do what |
| [Part 2](#part-2-feature-catalogue) | Every feature: what it does and why it is used |
| [Part 3](#part-3-step-by-step-flows) | Every feature's flow, step by step |
| [Part 4](#part-4-simulated-behaviour-and-known-limitations) | What is simulated, not enforced, or defective |
| [Part 5](#part-5-technical-reference) | Routes, APIs, real-time events, storage, limits, shortcuts |

Each feature has an ID (for example `C-01`). The same ID is used in Part 2 and Part 3.

| Prefix | Area |
| --- | --- |
| `A` | Access and account |
| `S` | Workspace shell and discovery |
| `C` | Chat and answers |
| `K` | Knowledge sources, scope and citations |
| `P` | Prompts, playbooks and research brief |
| `H` | History and export |
| `N` | Notifications and real-time |
| `AD` | Administration |

---

# Part 1: Overview

## 1.1 What Kestrel is

Kestrel is a workspace where a team asks questions about its own knowledge and gets answers with citations that can be checked. It combines:

- **Indexed documents**, labelled as Confluence, Notion, Google Drive, GitHub or S3 stores.
- **Live REST APIs**, called at the moment the question is asked.
- **Research tools**: prompt libraries, playbooks, a research brief and exports.
- **Administration**: users, quotas, data sources, prompts, notifications, feedback and analytics.

The document source types are labels on locally stored documents. There is no real connector to Confluence, Notion, Drive, GitHub or S3. Content arrives by upload, paste or seed data.

## 1.2 Architecture

```mermaid
flowchart LR
    UI[React single-page app] -->|REST /api| API[Express server.ts]
    UI <-->|SSE: chat tokens and agent steps| API
    UI <-->|WebSocket /ws/notifications| API
    API --> RAG[Document retrieval]
    API --> AGENT[Live API agent]
    AGENT --> EXT[External REST APIs]
    API --> AI[Demo Q&A engine or Gemini]
    API --> DB[(.data/kestrel-db.json)]
```

| Layer | Technology and responsibility |
| --- | --- |
| Frontend | React 19, TypeScript, Vite, Tailwind CSS v4, `react-router-dom`, `motion`, `lucide-react`, D3, jsPDF |
| Backend | Node.js and Express in [server.ts](./server.ts), port `3000` |
| Live API agent | [server/apiAgent.ts](./server/apiAgent.ts) |
| Demo answers | [server/demoAnswers.ts](./server/demoAnswers.ts) |
| Data and persistence | [server/store.ts](./server/store.ts), one JSON file written atomically |
| Real-time | SSE for chat, WebSocket for notifications and telemetry |

## 1.3 Running the application

| Step | Command or setting |
| --- | --- |
| Install | `npm install` |
| Development | `npm run dev`, then open `http://localhost:3000` |
| Build | `npm run build` (output in `dist/`) |
| Type check | `npm run lint` |
| Production | Set `NODE_ENV=production`, then `npm start` (see L-20) |
| Live AI | `KESTREL_USE_LIVE_AI=true` and `GEMINI_API_KEY` |
| Optional client settings | `VITE_API_BASE_URL`, `VITE_WS_BASE_URL`, `VITE_WS_PATH`, `VITE_APP_VERSION` |

There is no automated test script.

## 1.4 Roles and permissions

| Permission | `admin` | `analyst` | `member` | Used for |
| --- | :---: | :---: | :---: | --- |
| `chat:use` | Yes | Yes | Yes | Chat and research tools (not checked by the server, see L-02) |
| `sources:read` | Yes | Yes | Yes | Browse sources (not checked by the server, see L-02) |
| `admin:dashboard` | Yes | Yes | No | Analytics and live telemetry |
| `admin:feedback` | Yes | Yes | No | Feedback triage |
| `admin:prompts` | Yes | Yes | No | Starter cards, system prompt library, prompt approvals |
| `admin:users` | Yes | No | No | Users, quotas, audit log |
| `admin:sources` | Yes | No | No | Data sources and API connectors |
| `admin:notifications` | Yes | No | No | Compose and publish notifications |

**Source scope:** a Live API connector with scope `security` is available only to `admin` and `analyst`. Scope is not enforced on document sources (see L-03).

**Daily quotas (defaults, reset by UTC day):**

| Role | Tokens | Requests |
| --- | ---: | ---: |
| member | 25,000 | 40 |
| analyst | 75,000 | 120 |
| admin | 250,000 | 500 |

> **Important:** sign-in is for demonstration only. A request with no identity is treated as the admin user. Read L-01 before using real data.

## 1.5 Seed data

| Account | Role | Status |
| --- | --- | --- |
| Elena Vance | admin | active |
| Marcus Chen | analyst | active |
| Priya Nair | member | active |
| David Lindqvist | member | active |
| Hannah Okafor | analyst | inactive |
| Lucas Meyer | member | invited |

Seeded accounts share one demo password, which the login page displays.

| Seeded source | Type | Scope | Status |
| --- | --- | --- | --- |
| Platform Architecture Wiki | confluence | engineering | synced |
| Security & RBAC Handbook | notion | security | synced |
| Product Telemetry & KPI Spec | gdrive | product | synced |
| Frontend Design System Repo | github | organization | synced |
| Customer Support Transcripts | s3 | product | error (to show failure handling) |

---

# Part 2: Feature catalogue

## 2.1 Access and account

| ID | Feature | What it does | Why it is used |
| --- | --- | --- | --- |
| A-01 | Sign in | Email and password form with show/hide password. Demo credentials are pre-filled. | Entry to a personal workspace. |
| A-02 | Register | Creates a new `member` account with name, optional job title, email and password. | Lets a new person start without an administrator. |
| A-03 | Quick account switch | One-click persona buttons on the login page and **Switch Role Session** in the account menu. No password. | Shows quickly how each role sees the product. Demo use only. |
| A-04 | Session loading and sign out | Restores the session on load, returns to login on a `401`, and signs out from the menu. | Keeps the screen consistent with the session state. |
| A-05 | Profile and password | Change display name, job title and password. | Keeps identity accurate and lets users rotate passwords. Passwords are stored as salted scrypt hashes. |
| A-06 | Light and dark theme | Toggle in the top bar, account menu and login page. Default is light. | Comfort during long sessions. |
| A-07 | Page guards and Access Denied | Admin pages check permission and show the current role with a **Return to Chat** link. | Explains a refusal instead of showing a blank page. |
| A-08 | Daily usage quota | The account menu shows tokens and requests used against the role limit. | Controls cost and stops one user consuming the budget. |

## 2.2 Workspace shell and discovery

| ID | Feature | What it does | Why it is used |
| --- | --- | --- | --- |
| S-01 | Top navigation bar | Logo, Chat and Administration tabs, theme, notification bell, help and account menu. On small screens a menu button opens the sources or admin drawer. | Keeps core controls one click away. |
| S-02 | Command palette | `Ctrl+K` / `Cmd+K` search across files, conversations, prompts and pages. | Jumps to anything without browsing menus. |
| S-03 | Help dialog | Lists keyboard shortcuts and a tip about sources and citations. | Helps new users. |
| S-04 | Footer and policy dialog | Privacy Policy, Data Security and Terms tabs, plus version `v1.0.0`. The text is static. | Gives a place for policy information. |
| S-05 | Deep links | URL parameters that open chat with a source, file, draft prompt or the graph already set. | Lets the palette hand work over to chat. |
| S-06 | Shared screen states | Loading skeletons, empty states, error states with Retry, drawers and confirm dialogs. Reduced-motion preference is respected. | Makes screens behave the same way. |

## 2.3 Chat and answers

| ID | Feature | What it does | Why it is used |
| --- | --- | --- | --- |
| C-01 | Grounded streaming chat | Multi-turn conversation. The answer streams in and cites the selected sources. | Ties answers to evidence and lets reading start early. |
| C-02 | Empty-state home | Hero, source summary, **Run Playbook**, **Explore Graph**, **Prompt Library**, **Manage scope** and starter cards. | Gives a first action instead of a blank page. |
| C-03 | Message composer | Auto-growing text box. `Enter` sends, `Shift+Enter` adds a line. Character count. | Fast multi-line writing. |
| C-04 | Slash commands | `/` offers response styles, saved prompts and starter prompts. | Inserts templates from the keyboard. |
| C-05 | Source mentions | `@` adds a source to the scope. Shows up to 6 matches. | Changes scope while typing. |
| C-06 | Markdown toolbar | Bold, italic, lists, code, link, `{{var}}`, with Write and Preview. | Formats structured questions. |
| C-07 | File attachment | Adds text from one `.txt`, `.md`, `.json`, `.csv` or `.log` file to the question (first 2,500 characters). | Asks about a log or note without indexing it. |
| C-08 | Response style | Balanced, Concise or Technical. | Matches the answer to the reader. |
| C-09 | Question queue | Questions sent while an answer streams wait and run one by one. | Captures follow-ups without waiting. |
| C-10 | Stop, error and Retry | Stops a running answer, or shows the failure with a Retry button. | Keeps control when an answer is wrong or a request fails. |
| C-11 | Copy and regenerate | Copies the raw Markdown, or produces the answer again. | Reuse, or get a second attempt. |
| C-12 | Edit and branch | Edits an earlier question and re-runs from there, discarding later turns. | Refines a question without starting over. |
| C-13 | Style comparison | Shows the same question in another style under the answer, without changing history. | Chooses between short and detailed versions. |
| C-14 | Follow-up suggestions | Chips under the latest answer that send a next question. | Speeds up investigation. |
| C-15 | Answer feedback | Helpful or Not helpful, with an optional comment. | Feeds the quality triage queue. |
| C-16 | Agent execution trace | Shows routing, document retrieval, each API call and synthesis, with status and timing. | Shows where an answer came from and why something failed or was skipped. |
| C-17 | Rich answer rendering | Headings (levels 1 to 3), emphasis, flat lists, quotes, code blocks with Copy, links and citation markers. Tables are not rendered. | Readable technical answers. |

## 2.4 Knowledge sources, scope and citations

| ID | Feature | What it does | Why it is used |
| --- | --- | --- | --- |
| K-01 | Sources sidebar | Select sources, select all or clear, search, filter by type, see status and coverage. | The user decides what grounds each answer. |
| K-02 | Source drawer | Stages source changes with **Apply selection** or **Cancel**. Also the mobile view. | Safe scope changes, especially on small screens. |
| K-03 | Source explorer | Folder tree with filter, breadcrumbs, expand/collapse, multi-select and file inspector. | Verifies what is indexed. |
| K-04 | File and folder scoping | **Chat with selection** limits retrieval to chosen files. **Ask about file** pre-fills a question. | Narrows an investigation. |
| K-05 | Citations | Inline `[1]` markers, footer cards, hover quick peek and a citation drawer. API citations show status, latency and JSON. | Makes claims checkable. |
| K-06 | Knowledge relationship graph | Interactive graph of sources, documents and related topics. | Reveals links that keyword search misses. |
| K-07 | Live API connectors in chat | Selected APIs are called in parallel with document retrieval. | Gives current data that indexed documents cannot. |

## 2.5 Prompts, playbooks and research brief

| ID | Feature | What it does | Why it is used |
| --- | --- | --- | --- |
| P-01 | Quick Prompts bar | Collapsible bar above the composer with quick chips, filters, favourites, **Insert** and **Run**. Hidden when the library is empty. | One-click reuse of common questions. |
| P-02 | Prompt library | Two tiers: **System** prompts for everyone and **private** prompts per user. Create, edit, delete, favourite, search and categorise. | Standardises good prompts and keeps personal ones private. |
| P-03 | Prompt variables | `{{name}}` placeholders are filled in through a form. | One template serves many cases. |
| P-04 | Prompt approval workflow | A user asks for a private prompt to be published. A reviewer approves or rejects it with a note. | Shares good prompts while controlling the shared library. |
| P-05 | Research playbooks | Three built-in three-step investigations, or a custom sequence, run one after another. | Makes audits repeatable. |
| P-06 | Research brief | Pins answers, adds analyst notes, copies or downloads Markdown. Stored in the browser. | Turns exploration into a shareable document. |

Built-in playbooks: **Architecture & Resilience Audit**, **Security & RBAC Readiness Review**, **Telemetry KPI & Triage Briefing**.

## 2.6 History and export

| ID | Feature | What it does | Why it is used |
| --- | --- | --- | --- |
| H-01 | Conversation history | Grouped list (Pinned, Today, Previous 7 Days, Older) with search over titles and messages. | Returns to earlier work. |
| H-02 | Pin, rename, delete | Organises conversations from the `⋯` menu. | Keeps important threads on top and removes noise. |
| H-03 | Recent searches | Last 20 questions: insert, run, open the chat or remove. | Repeats a question quickly. |
| H-04 | Export | One conversation or all history as Markdown or PDF. | Attaches evidence to tickets and keeps archives. |

## 2.7 Notifications and real-time

| ID | Feature | What it does | Why it is used |
| --- | --- | --- | --- |
| N-01 | Notification centre | Bell with unread count, All/Unread filters, mark one or all read, connection status. | Keeps announcements in one place. |
| N-02 | Live toasts | Up to 3 pop-ups, 7.5 seconds each, announced to screen readers. | Delivers urgent messages without refreshing. |
| N-03 | Connection resilience | Heartbeat, backoff reconnect, reconnect on returning online or to the tab, duplicate removal. | Keeps notifications working on unstable networks. |
| N-04 | Automatic system alerts | Raised for negative feedback, sync, re-index, bulk upload, prompt requests and approvals. | Informs the right people without manual work. |

## 2.8 Administration

| ID | Feature | Permission | What it does | Why it is used |
| --- | --- | --- | --- | --- |
| AD-01 | Admin layout | any admin | Sidebar with only the permitted pages and a link back to chat. | Moves between consoles. |
| AD-02 | Analytics dashboard | `admin:dashboard` | KPI cards, tokens by source, usage timeline, feedback summary, CSV. **Figures are largely synthetic (L-06).** | Shows the intended adoption and cost view. |
| AD-03 | Live telemetry | `admin:dashboard` | Live chart of tokens and WebSocket traffic with modes, pause, test pulse, refresh and CSV. | Checks that real-time delivery works. |
| AD-04 | User management | `admin:users` | Search, add, change title and role, reset password, activate and deactivate. | Controls access. |
| AD-05 | Role quotas | `admin:users` | Sets daily token and request limits per role. | Limits cost. |
| AD-06 | Audit log | `admin:users` | Shows recent actions and exports CSV. | Traces who changed what. |
| AD-07 | Data source overview | `admin:sources` | Summary cards, search, filters and row actions. | One place to manage knowledge. |
| AD-08 | Connect, edit, delete source | `admin:sources` | Creates a source record, edits its details or removes it. | Maintains the catalogue. |
| AD-09 | Sync and re-index | `admin:sources` | Refreshes status. **Simulated (L-07).** | Demonstrates sync operations. |
| AD-10 | Single document ingest | `admin:sources` | Adds one document from the Inspect drawer and removes indexed chunks. | Adds a single runbook quickly. |
| AD-11 | Bulk upload and indexing | `admin:sources` | Up to 12 files or pasted text, with chunk settings and preview. | Loads knowledge in batches. |
| AD-12 | API connector builder | `admin:sources` | Creates and edits live connectors with presets, secrets, policy and a test call. | Connects live systems without code. |
| AD-13 | Starter cards | `admin:prompts` | Manages the prompt cards on the chat home screen. | Keeps onboarding relevant. |
| AD-14 | System prompt library | `admin:prompts` | Manages prompts visible to all users. | Publishes team standards. |
| AD-15 | Prompt approval queue | `admin:prompts` | Approves or rejects user requests. | Quality control. |
| AD-16 | Notification composer | `admin:notifications` | Publishes, schedules or saves notifications. | Announces maintenance, incidents and changes. |
| AD-17 | Feedback triage | `admin:feedback` | Filters ratings, shows question and answer, sets status, exports CSV. | Finds weak answers and stale content. |

---

# Part 3: Step-by-step flows

## 3.1 Access and account flows

### A-01 Sign in
1. The user opens `/login`. Email and password are already filled with the demo admin.
2. The user edits them if needed and selects **Continue to Workspace**. The button shows "Signing in…".
3. The app sends `POST /api/auth/login`.
4. The server answers `400` for a missing field, `401` for wrong credentials and `403` for an inactive account. The message appears on the form.
5. An `invited` account becomes `active` on first sign-in, and this is audited.
6. The server updates last activity, sets the `kestrel_uid` cookie and returns the user and quota.
7. The app stores the user ID, opens `/chat` and connects the WebSocket.

A new browser is not asked to sign in: it starts as the default admin (L-01). The login page appears after sign out.

### A-02 Register
1. On the login page the user selects **Create workspace account**. The form switches and clears.
2. The user enters full name, job title (optional), email and password, then selects **Create Account**.
3. The app sends `POST /api/auth/register`.
4. The server requires a name of 2 or more characters, a valid email and a password of 6 or more. A duplicate email returns `409`.
5. It creates an active `member` ("Workspace Member" if no title), stores the password hash and audits `user.registered`.
6. The user is signed in and sent to `/chat`.
7. **Sign in instead** returns to the sign-in form.

### A-03 Quick account switch
1. On the login page, **Quick Workspace Access** shows the first three active accounts.
2. In the app, the account menu lists all active accounts under **Switch Role Session**.
3. The user selects a person. The app sends `POST /api/auth/switch-user`.
4. The server returns that user without asking for a password.
5. Permissions, quota, navigation and notifications change to the new user. From the login page the app also opens `/chat`.

### A-04 Session loading and sign out
1. On load the app shows "Loading workspace session…" and calls `GET /api/auth/me`.
2. If this fails, it clears the user and loads the account list for the login page.
3. Later, a `401` from any non-auth API also clears the user and shows login.
4. **Sign out:** account menu → **Sign out** → `POST /api/auth/sign-out` → the cookie is set to `signed-out`, and the app opens `/login`.

### A-05 Profile and password
1. Account menu → **Profile & Password**.
2. The dialog shows display name and job title.
3. To change the password, the user also enters the current and new passwords.
4. **Save changes** sends `PATCH /api/auth/profile`.
5. The server checks the name (2 or more characters), verifies the current password and requires 6 or more characters for the new one.
6. The dialog shows "Profile settings updated." or the error. It closes by **Close**, `X` or the backdrop.

### A-06 Theme
1. Select the sun/moon button, or **Appearance** in the account menu.
2. The page switches between light and dark.
3. The choice is saved as `kestrel_theme`.

### A-07 Page guards
1. The user opens an admin address.
2. A skeleton shows while the session loads.
3. With no user the app redirects to `/login`.
4. Without the permission it redirects to `/access-denied`, which shows the role and **Return to Chat**.

### A-08 Daily quota
1. The account menu shows a token bar, plus tokens and requests used.
2. Before each chat request the server compares today's usage with the role limit.
3. If either limit is reached it returns `429` with the reason, and nothing is generated.
4. After a completed answer the server adds an estimated token count (about one token per 3.8 characters) and one request.
5. Stopped answers and style comparisons are not counted.

## 3.2 Shell and discovery flows

### S-01 Top navigation
1. **Chat** and **Administration** switch areas. Administration appears only with an admin permission.
2. The bell opens notifications, `?` opens help and the avatar opens the account menu.
3. On small screens the menu button opens the sources drawer on chat, or the admin menu on admin pages.

### S-02 Command palette
1. Press `Ctrl+K` or `Cmd+K`. There is no on-screen button.
2. The search box opens with focus.
3. After a 110 ms pause in typing, the app calls `GET /api/search?q=`.
4. The server returns up to 10 files, 8 of the user's conversations and 10 prompts.
5. The app adds page shortcuts: Chat, Knowledge Graph, and the permitted Dashboard, Data Sources, Users and Feedback pages.
6. Move with the arrow keys and press `Enter`.
7. A file opens chat scoped to it; a conversation opens; a prompt fills the composer; a page opens.
8. `Esc`, `X` or the backdrop closes it.

### S-03 Help
1. Select `?` in the top bar (larger screens).
2. Read the shortcuts and tip.
3. Close with `X` or the backdrop.

### S-04 Footer and policies
1. Select **Privacy Policy**, **Data Security** or **Terms**.
2. A dialog opens on that tab.
3. Close with `Esc`, `X`, **Close** or the backdrop.

### S-05 Deep links
| Link | Result |
| --- | --- |
| `/chat?scopeSource=<id>` | Adds the source to the scope |
| `/chat?scopeDoc=<id>` | Limits retrieval to that file |
| `/chat?draftPrompt=<text>` | Fills the composer |
| `/chat?openGraph=1` | Opens the knowledge graph |

The app applies the parameter and then removes it from the address.

### S-06 Shared screen states
1. While data loads, a skeleton is shown.
2. If a load fails on a page that supports it, an error with **Retry** is shown.
3. With no data, an explanation and often a next action is shown.
4. Destructive admin actions usually ask for confirmation. Exceptions are in L-12.

## 3.3 Chat flows

### C-01 Ask a question (main flow)

```mermaid
sequenceDiagram
    participant U as User
    participant W as Web app
    participant S as Server
    participant R as Retrieval
    participant A as Live APIs
    U->>W: Type question, press Enter
    W->>S: POST /api/chat/stream
    S->>S: Check session and quota
    S-->>W: meta (conversation)
    S-->>W: agent_step (router)
    par
        S->>R: Search selected documents
    and
        S->>A: Call eligible connectors
    end
    S-->>W: agent_step (each result)
    S-->>W: chunk (answer text)
    S-->>W: done (answer, citations, quota)
```

1. Write a question and press `Enter` or **Ask**.
2. The app clears the composer and records the question in Recent Searches.
3. It sends the prompt, conversation ID, selected sources, selected files and style.
4. The server rejects an empty prompt (`400`) or an exceeded quota (`429`).
5. It finds the conversation or creates one, using the first 56 characters as the title.
6. It sends `meta`; the app shows the question and moves to `/chat/<id>`.
7. It splits selected sources into documents and APIs. Paused sources are ignored.
8. **Retrieval:** each document is scored against the question. Demo mode uses keyword overlap. Live mode uses 72% meaning similarity and 28% keywords. The best 4 are kept.
9. **APIs** run at the same time (K-07).
10. **Answer:** in live mode Gemini (`gemini-4-hydrogen`, falling back to `gemini-3.1-flash-lite`) receives the last 8 messages and the evidence. In demo mode a curated or assembled answer is built and live API results are appended.
11. Text arrives as `chunk` events and appears progressively.
12. The server builds citations, records token usage, saves the answer and sends `done`.
13. The app shows the finished answer, updates the quota and starts the next queued question.

### C-02 Empty-state home
1. A new chat shows the hero with the number of active sources and documents.
2. **Run Playbook**, **Explore Graph** or **Prompt Library** opens that tool.
3. **Manage scope** opens the source drawer.
4. Selecting a starter card puts its text in the composer. It does not send.
5. With no sources at all, an administrator sees a link to Data Sources; others are told to contact one.

### C-03 Compose
1. Type in the box; it grows up to a fixed height.
2. `Shift+Enter` adds a line. `Enter` sends, or queues while an answer is streaming.

### C-04 Slash commands
1. Type `/` at the end of the text.
2. A list shows 3 styles, up to 4 library prompts and up to 4 starter prompts.
3. Move with the arrows and press `Enter` or `Tab`.
4. A style changes the mode. A prompt **replaces the whole draft**.
5. `Esc` closes the list.

### C-05 Source mentions
1. Type `@` and part of a source name or type.
2. Choose from up to 6 matches.
3. The name is inserted and the source is selected.

### C-06 Markdown toolbar
1. Open the format bar (**Aa**).
2. Format with the buttons or `Ctrl/Cmd+B`, `I`, `K`.
3. Switch to **Preview** to check, then **Write** to continue.

### C-07 Attach a file
1. Select the paperclip and choose a supported file.
2. A chip shows the file name; **Remove** discards it.
3. On send, the text is added to the question under `[Attached context]` and is saved with the message.

### C-08 Response style
1. Open the style menu.
2. Choose Balanced (default), Concise or Technical.
3. It applies to later questions until changed. It is not kept after a reload.

### C-09 Question queue
1. While an answer streams, send another question.
2. The app saves it with the current sources, files, style and attachment.
3. It appears in the queue panel and as a dashed bubble.
4. You can **Move up**, **Remove**, **Clear all** or, when nothing is streaming, **Run next**.
5. After a successful answer the next item starts automatically.
6. A failure or Stop pauses the queue.
7. Starting a new chat or choosing another one clears it.

### C-10 Stop, error and Retry
1. **Stop generating** cancels the request.
2. The partial text disappears from the screen. In demo mode nothing is saved. In live mode a partial answer may be saved and appear after reload.
3. If a request fails, a card shows "Could not complete response" with **Retry**.
4. **Retry** sends the question again.
5. Exception: a failure on the first message of a new chat is not shown (L-13).

### C-11 Copy and regenerate
1. **Copy** puts the raw Markdown on the clipboard and shows "Copied".
2. **Regenerate** (disabled while streaming) sends the previous question again. That answer and all later turns are removed, then a new answer streams.

### C-12 Edit and branch
1. Hover over your message and select **Edit**.
2. Change the text.
3. **Save & re-run** sends it; **Cancel** keeps the original.
4. The server removes that message and all later ones, then answers the new text.

### C-13 Style comparison
1. Select **Compare style** on an answer.
2. The app calls `POST /api/chat/compare` with the same question and current scope.
3. A panel shows Balanced, Concise and Technical tabs, citations and a token estimate.
4. **Pin variant to brief** saves it; **Hide compare** closes it.
5. The conversation is not changed. Comparison always uses the demo engine and calls no APIs.

### C-14 Follow-up suggestions
1. Chips appear under the latest answer.
2. Selecting one sends it immediately.
3. They come from the curated demo answer, or from Gemini with a fixed fallback.

### C-15 Feedback
1. Select **Helpful** or **Not helpful**.
2. An optional comment box opens. Select **Submit feedback** or **Cancel**.
3. The app sends `POST /api/feedback`.
4. The server saves the rating on the message and in the feedback queue. Helpful starts as `reviewed`; not helpful starts as `pending` and notifies admins.
5. Rating the same message again replaces the record.

### C-16 Agent execution trace
1. While answering, an expanded trace shows **Query router**, the document and API lanes, then **Answer synthesis**, with a running timer.
2. Each lane shows running, completed, error or skipped, plus latency, HTTP status and cache use.
3. A connector is skipped for insufficient scope, missing configuration or no keyword match.
4. Afterwards the trace is saved with the answer and collapsed. Select it to expand.

### C-17 Read an answer
1. Formatting is rendered as the text arrives.
2. **Copy** on a code block copies only that code.
3. Links open in a new tab.
4. Citation markers behave as in K-05.

## 3.4 Source and citation flows

### K-01 Select sources
1. A new chat starts with Platform Architecture Wiki and Security & RBAC Handbook.
2. Tick or untick a source, or use **Select all** / **Clear**.
3. Search by name or description, or filter by type.
4. The coverage bar shows selected documents against all documents.
5. The selection is saved to the open conversation with `PATCH /api/conversations/:id`.
6. The panel can be hidden on desktop.

### K-02 Source drawer
1. Select **Sources (N)** on mobile, or **Manage scope** on the home screen.
2. Tick sources. Changes are only staged.
3. **Apply selection** saves them; **Cancel** discards them.
4. **Browse files** opens the explorer for one source.

### K-03 Explore files
1. Select the folder icon on a document source.
2. Filter by folder, file or content; use **Expand all**, **Collapse** or the breadcrumbs.
3. Select a file to see path, type, size, date, section, embedding state and excerpt.
4. **Refresh** reloads with `GET /api/sources/:id/tree`.
5. **All data sources** goes back; **Done** closes.

### K-04 Scope to files
1. In the explorer, tick files or folders.
2. Select **Chat with selection**. The source is enabled and the composer shows "Scoped to N file(s)".
3. Later questions search only those files (best 4).
4. **Clear scope** removes the limit.
5. **Ask about file** instead enables the source and writes `Explain <source> (<path>): ` in the composer. It does not limit retrieval.

### K-05 Verify a citation
1. Hover over or focus a `[1]` marker or footer card.
2. A quick peek shows source, section, title and excerpt.
3. Select **Open full source**, or select the marker.
4. A document citation shows the excerpt and the source explorer.
5. An API citation shows HTTP status, latency, fetch time and the JSON.

### K-06 Knowledge graph
1. Select **Graph** in chat, or the **Relationship Graph** tab in Data Sources.
2. The app calls `GET /api/sources/graph`. The server links each source to its documents, and links documents that share a topic or are at least 62% similar.
3. Filter by text or type, or show only cross-document links.
4. Zoom, pan, drag nodes, hover to highlight and select a node for details.
5. From chat: **Scope chat to this file** or **Activate source in chat** updates the scope; **Ask how these connect** selects the sources and pre-fills a question for you to send.
6. From admin: opening a node shows the Inspect drawer; chat actions are not available.

### K-07 Live API call during chat
1. Select one or more Live API sources and ask a question.
2. For each, the server checks role scope, configuration and trigger mode. `auto` needs a keyword, or a word from the name or description, in the question.
3. It substitutes `{{query}}`, `{{user_role}}` and `{{user_id}}` into the request.
4. It blocks local and private network addresses.
5. A cached response is returned if still valid.
6. Otherwise it adds headers and the stored secret, and calls the API with a timeout. Redirects are refused.
7. It reads at most 200,000 characters, applies the JSON path and shortens the result to the configured limit.
8. One failing API does not stop the others.
9. Results go into the answer with citations, and the call is audited as `agent.api_invoked`.

## 3.5 Prompt, playbook and brief flows

### P-01 Quick Prompts bar
1. Expand the bar above the composer; the choice is remembered.
2. Filter by text, **All**, **System**, **Mine**, **Favorites** or category.
3. Select the star to favourite.
4. **Insert** places the prompt in the composer; **Run** sends it (disabled while streaming).
5. **Manage** opens the full library.

### P-02 Manage the prompt library
1. Open it from the home screen, the composer or **Manage**.
2. Select **New prompt**, or **Save draft** to start from the composer text.
3. Enter title, category and text. Admins and analysts may choose private or system visibility.
4. Save. The app sends `POST /api/prompt-library`.
5. Edit or delete your own prompts. System prompts can be changed only by admins and analysts.
6. **Use** puts the prompt in the composer and counts the use.
7. Favourites are kept per user.

### P-03 Fill variables
1. Choose a prompt containing `{{name}}` placeholders.
2. A form asks for each value; the Quick Prompts bar also previews the result.
3. Choose insert or run. Empty fields stay as `{{name}}`.
4. The raw template can also be used (see L-14).

### P-04 Request approval for a prompt

```mermaid
stateDiagram-v2
    [*] --> Private
    Private --> Pending: Request approval
    Pending --> Private: Withdraw
    Pending --> System: Approve
    Pending --> Rejected: Reject
    Rejected --> Pending: Resubmit
    Rejected --> Private: Edit
```

1. On a private prompt, select **Request approval**.
2. The app sends `POST /api/prompt-library/:id/request-approval`.
3. The prompt shows **Pending approval** and admins are notified.
4. The owner may **Withdraw** it.
5. A reviewer decides in the admin queue (AD-15).
6. Approved: it becomes a system prompt and all users are notified.
7. Rejected: it shows **Needs changes** with the note; edit or **Resubmit**.

### P-05 Run a playbook
1. Select **Playbooks**.
2. Choose a built-in one or build a custom sequence.
3. Edit, add or remove steps.
4. Select **Queue & run N step(s)**.
5. Step 1 runs and the rest queue (C-09). If an answer is already streaming, all steps queue.
6. Each step uses one request of quota. `{{var}}` in a step is sent as written, and custom playbooks are not saved.

### P-06 Build a research brief
1. Select **Pin to brief** on an answer. Select again to unpin.
2. Select **Brief** in the header.
3. Add an analyst note to each finding, or remove findings.
4. **Copy Markdown**, **Export .md** (`kestrel-research-brief-YYYY-MM-DD.md`) or **Clear brief**.
5. The brief is kept in this browser for this user, not on the server.

## 3.6 History and export flows

### H-01 Find a conversation
1. The history panel groups conversations.
2. Search titles and message text.
3. Select one to open it and restore its source selection.
4. **New chat** starts an empty one. The server creates it on the first message.

### H-02 Pin, rename, delete
1. Open the `⋯` menu.
2. **Pin/Unpin** moves it in or out of Pinned.
3. **Rename:** type, then `Enter` to save or `Esc` to cancel.
4. **Delete:** confirm. The app sends `DELETE /api/conversations/:id`.

### H-03 Recent searches
1. Expand **Recent Searches**; four show, with **Show all**.
2. Select the text to insert it.
3. Use the arrow to run it, the chat icon to open its conversation, or `×` to remove it.
4. **Clear** removes all.

### H-04 Export
1. Use **Export** in the header (current conversation or all chat history), or the `⋯` menu for one conversation.
2. Choose PDF or Markdown.
3. The file is created in the browser with titles, messages, times and citations. Traces and feedback are not included.

## 3.7 Notification flows

### N-01 Read notifications
1. At sign-in the app calls `GET /api/notifications`, which returns those for your role.
2. The bell shows the unread count.
3. Open it and filter **All** or **Unread**.
4. Select an item to mark it read, or **Mark all read**.
5. Close with `Esc` or an outside click.

### N-02 Receive a live notification
1. The server publishes a notification.
2. It sends `notification:new` to each connected, eligible user.
3. The app ignores duplicates, adds it to the list and raises the count.
4. A toast appears and is announced to screen readers.
5. It leaves after 7.5 seconds. Closing it with `X` also marks it read.

Audiences: **all**; **admins**; **analysts** (includes admins).

### N-03 Reconnect
1. The app sends a heartbeat every 25 seconds.
2. With no reply in 10 seconds, or on disconnect, it reconnects after 1, 2, 4 seconds and so on, up to 30 seconds, with random jitter.
3. It reconnects at once when the browser returns online or the tab becomes visible.
4. After reconnecting it reloads the list so missed items appear.

### N-04 Automatic alerts
| Event | Audience |
| --- | --- |
| Negative feedback | Admins |
| Source sync or re-index finished | Admins |
| Bulk upload indexed | Admins |
| Prompt approval requested | Admins |
| Prompt approved | Everyone |

## 3.8 Administration flows

### AD-01 Open administration
1. Select **Administration**.
2. The sidebar lists only permitted pages.
3. **Open workspace** returns to chat.

### AD-02 Analytics dashboard
1. Open `/admin/dashboard`.
2. Choose 7, 30 or 90 days; the app calls `GET /api/admin/analytics?range=`.
3. Read total users, monthly and weekly active users and total tokens.
4. Switch **Tokens by data source** and **Usage over time** between chart and table.
5. Review the helpful rate and recent feedback; follow the link to triage.
6. **Export CSV** downloads the timeline.

### AD-03 Live telemetry
1. The panel loads 30 points from `GET /api/admin/realtime-telemetry`.
2. A `telemetry:tick` adds a point every 2 seconds.
3. Choose **Combined**, **Tokens** or **WebSocket**; hover for exact values.
4. **Pause/Resume** freezes the chart.
5. **Test WS pulse** sends 6 pings so traffic appears.
6. Refresh reloads; the CSV button downloads the window.

### AD-04 Manage users
1. Open `/admin/users`; search by name or email and filter by role or status.
2. **Add:** enter name, email, optional title, role and optional initial password → `POST /api/admin/users`. Without a password the demo default is used.
3. **Edit:** select **Manage**, change title or role, or set a new password → `PATCH /api/admin/users/:id`. Name and email are not editable here.
4. **Deactivate / Activate:** select it and confirm. An inactive user cannot sign in.
5. Changes are audited.

### AD-05 Role quotas
1. Enter token and request limits for each role.
2. Select **Save quotas** → `PATCH /api/admin/quotas`.
3. Minimums are 1,000 tokens and 5 requests; lower values are ignored.
4. The next chat request uses the new limits.

### AD-06 Audit log
1. The Users page shows the latest 6 entries.
2. Export downloads up to the latest 30 as CSV.

### AD-07 Data source overview
1. Open `/admin/data-sources`.
2. Read the cards: knowledge bases, documents, sync health and storage.
3. Choose a tab: **Connectors**, **Upload & Index**, **Source Explorer** or **Relationship Graph**.
4. Search or filter the table.
5. Use row actions: Upload, Sync/Retry, Configure, Edit, Inspect or Delete.

### AD-08 Connect, edit, delete a source
1. **Connect source:** enter name, type, scope, sync schedule and description → `POST /api/admin/sources`. A record with one placeholder overview document is created.
2. **Edit:** change name, scope, schedule or description → `PATCH /api/admin/sources/:id`.
3. **Delete:** confirm → `DELETE /api/admin/sources/:id`. Documents and any connector secret are removed.

### AD-09 Sync and re-index
1. Select **Sync** on a row, or **Re-index all**.
2. The status shows syncing.
3. After about 1.5 seconds it shows synced with a new time, and admins are notified.
4. No content is fetched or re-embedded. **Sync** also adds 3 to the document count.

### AD-10 Single document ingest
1. Select **Inspect** on a source.
2. Load or drop a file, or paste content (loaded files are cut to 18,000 characters).
3. Set title, section, folder, file name and chunk size; preview if wanted.
4. **Index document** → `POST /api/admin/sources/:id/documents`. Up to 24 chunks are kept.
5. **Remove** in the explorer deletes one chunk immediately.

### AD-11 Bulk upload
1. Open **Upload & Index**.
2. Choose an existing store or define a new one.
3. Choose **Batch files** (12 maximum: `.md .txt .json .csv .log .yml .yaml .xml .rst .tsv`) or **Paste text**.
4. Set destination folder, chunk window (480/680/960) and overlap (60/90/140). Check the preview.
5. Select **Upload & index** or **Create store & index**.
6. The server cleans names, limits each file to 250,000 characters and 24 chunks, splits by paragraph, and creates embeddings in live mode.
7. A result shows each file as indexed or error. The action is audited and admins are notified.

### AD-12 Create a Live API connector
1. Select **Add API Connector** (or **Configure** on an existing one).
2. Optionally pick a preset: Public Posts API, GitHub Repo Stats or Custom REST.
3. Enter name, scope and description.
4. Enter method, base URL, path, query template, body template (POST) and JSON response path.
5. Choose authentication: none, bearer, API key header, API key query or basic. The secret is write-only; when editing, blank keeps it and **Remove saved credential** clears it.
6. Set trigger mode, keywords, timeout (1.5 to 12 s), cache (0 to 3,600 s) and maximum characters (400 to 16,000).
7. Enter a sample query and select **Test endpoint** → `POST /api/admin/sources/test-api`. Status, latency, item count and a preview appear. Testing a saved connector also updates its status.
8. Save → `POST /api/admin/sources/api` or `PATCH /api/admin/sources/:id/api`.
9. The secret is stored only on the server, the cache is cleared on update and the change is audited.

### AD-13 Starter cards
1. Open `/admin/prompts` → **Starter Cards**.
2. Search or filter by category and enabled state.
3. Create or edit: title, text, category (Architecture, Security, Analytics, Product), visibility, order and whether to show it.
4. Select the status pill to enable or disable at once.
5. Delete after confirmation.
6. Chat shows the changes when it next loads the prompts.

### AD-14 System prompt library
1. Open the **System Prompt Library** tab.
2. Search or filter by category.
3. Add or edit title, category and text; it is visible to all users.
4. Delete after confirmation. Changes are audited.

### AD-15 Approve prompt requests
1. Open **Approval Requests**; a badge shows the pending count.
2. Read the prompt and submitter and optionally write a review note.
3. Select **Approve & publish** or **Reject** → `POST /api/admin/prompt-library/:id/review`.
4. The decision is audited, and recent decisions are listed below.

### AD-16 Publish a notification
1. Open `/admin/notifications` and create one.
2. Enter title, message, audience and severity.
3. Choose publish now, schedule or draft, and check the toast preview.
4. **Publish:** confirm, and it is delivered at once.
5. **Schedule:** pick a date and time (blank means now). The server checks every 10 seconds.
6. **Draft:** publish later with **Publish now** on the row (no confirmation).
7. Sent items cannot be edited or deleted.

### AD-17 Triage feedback
1. Open `/admin/feedback`; read the count and helpful rate.
2. Search and filter by rating and status.
3. Select **Inspect** to read the comment, question, answer excerpt and sources.
4. Set **pending**, **reviewed** or **resolved**; it saves at once.
5. **Export CSV** downloads the filtered rows.

---

# Part 4: Simulated behaviour and known limitations

These come from reading the code. They have not been reproduced by running it.

## 4.1 Security (fix before using real data)

| ID | Limitation |
| --- | --- |
| L-01 | Identity comes from the `x-user-id` header or an unsigned cookie, and **defaults to the admin user**. Account switching needs no password, and the WebSocket accepts any active `userId`. Role checks therefore do not protect the system. |
| L-02 | Chat, prompt, conversation, feedback and source-reading APIs require a user but do not check `chat:use` or `sources:read`. |
| L-03 | Scope is enforced only for Live API connectors, in the source list and chat stream. Document sources (including the security handbook), file tree, graph, search and comparison are not filtered by scope. |
| L-04 | The test-endpoint action sends a saved secret to whatever URL is in the form. `http://` URLs are accepted. |
| L-05 | Connector secrets are not returned to the browser, but they are stored unencrypted in `.data/kestrel-db.json`. |

## 4.2 Simulated or synthetic

| ID | Limitation |
| --- | --- |
| L-06 | Dashboard token figures, timeline and daily active users are seeded or calculated with fixed multipliers. The first 30 telemetry points are generated. |
| L-07 | Sync and re-index are timers. **Connect source** does not connect to any external system. |
| L-08 | The default answers come from a demo engine, not a language model. |

## 4.3 Functional gaps

| ID | Limitation |
| --- | --- |
| L-09 | With no sources selected, demo mode replies that API connectors were skipped, although the screen says it will answer from general knowledge. |
| L-10 | Starter card visibility `engineering` has no effect. The command palette has no shortcut to the Prompts or Notifications admin pages. |
| L-11 | The audit log is not tamper-proof and does not record every change (for example source creation, single ingest, sync, starter cards, notifications and feedback status). |
| L-12 | Several actions have no confirmation: library prompt delete (in chat), document chunk removal, re-index all, row **Publish now**, clear brief and clear recent searches. |
| L-13 | An error on the first message of a new chat (including quota exceeded) is not displayed. |
| L-14 | In Quick Prompts Run mode, **Insert raw** sends the raw template. |
| L-15 | Re-selecting **Helpful** resubmits without a comment and erases the earlier one. |
| L-16 | Regenerate, edit, retry, follow-up and quick-run clear the current draft and attachment. |
| L-17 | PDF export removes paired underscores, which can damage identifiers. |
| L-18 | Paused sources are labelled "Syncing". The graph and type filters do not list every source type. |
| L-19 | Many save, delete and update actions show no message when they fail. |
| L-20 | `npm start` may fail because `server.ts` imports `./server/demoAnswers` without a file extension. `npm run dev` uses `tsx`. |
| L-21 | `Ctrl/Cmd+K` in the composer can insert a link and open the command palette at the same time. |
| L-22 | Documents uploaded into an API connector are stored but never searched by chat. |
| L-23 | When `GEMINI_API_KEY` is set, follow-up generation can call Gemini even in demo mode. |

---

# Part 5: Technical reference

## 5.1 Frontend routes

| Path | Screen | Requirement |
| --- | --- | --- |
| `/`, unknown paths | Redirect to `/chat` | None |
| `/login` | Login and registration | Signed out |
| `/chat`, `/chat/:conversationId` | Chat | Signed in |
| `/admin/dashboard` | Analytics and telemetry | `admin:dashboard` |
| `/admin/users` | Users, quotas, audit | `admin:users` |
| `/admin/data-sources` | Sources and connectors | `admin:sources` |
| `/admin/prompts` | Prompts | `admin:prompts` |
| `/admin/notifications` | Notifications | `admin:notifications` |
| `/admin/feedback` | Feedback | `admin:feedback` |
| `/access-denied` | Access denied | Signed in |

## 5.2 REST API

"User" means any identified user.

| Method and path | Access | Purpose |
| --- | --- | --- |
| `GET /api/auth/accounts` | Public | List active accounts |
| `GET /api/auth/me` | Public | Current user and quota |
| `POST /api/auth/login` | Public | Sign in |
| `POST /api/auth/register` | Public | Register |
| `POST /api/auth/switch-user` | Public | Switch account |
| `PATCH /api/auth/profile` | User | Update profile or password |
| `POST /api/auth/sign-out` | Public | Sign out |
| `GET /api/sources` | User | List sources |
| `GET /api/sources/graph` | User | Knowledge graph |
| `GET /api/sources/:id/tree` | User | Files of one source |
| `GET /api/search?q=` | User | Command palette search |
| `GET /api/prompts` | User | Starter cards |
| `GET`, `POST /api/prompt-library` | User | List system and own prompts; create |
| `PATCH`, `DELETE /api/prompt-library/:id` | User | Edit, favourite, count use; delete |
| `POST /api/prompt-library/:id/request-approval` | Owner | Request publication |
| `POST /api/prompt-library/:id/withdraw-request` | Owner | Withdraw request |
| `GET`, `POST /api/conversations` | User | List; create |
| `PATCH`, `DELETE /api/conversations/:id` | Owner | Rename, pin, set sources; delete |
| `POST /api/chat/stream` | User | Streaming answer |
| `POST /api/chat/compare` | User | Style variant |
| `POST /api/feedback` | User | Rate an answer |
| `GET /api/notifications` | User | My notifications |
| `PATCH /api/notifications/:id/read` | User | Mark read |
| `POST /api/notifications/read-all` | User | Mark all read |
| `GET /api/admin/analytics?range=` | `admin:dashboard` | Analytics |
| `GET /api/admin/realtime-telemetry` | `admin:dashboard` | Telemetry history |
| `GET`, `POST /api/admin/users` | `admin:users` | Users and latest 30 audit entries; create |
| `PATCH /api/admin/users/:id` | `admin:users` | Update user |
| `GET`, `PATCH /api/admin/quotas` | `admin:users` | Role quotas |
| `GET`, `POST /api/admin/sources` | `admin:sources` | List; create |
| `PATCH`, `DELETE /api/admin/sources/:id` | `admin:sources` | Update; delete |
| `POST /api/admin/sources/:id/documents` | `admin:sources` | Add one document |
| `POST /api/admin/sources/:id/documents/bulk` | `admin:sources` | Bulk upload |
| `DELETE /api/admin/sources/:id/documents/:docId` | `admin:sources` | Remove a chunk |
| `POST /api/admin/sources/:id/sync` | `admin:sources` | Sync one |
| `POST /api/admin/sources/reindex-all` | `admin:sources` | Re-index all |
| `POST /api/admin/sources/test-api` | `admin:sources` | Test a connector |
| `POST /api/admin/sources/api` | `admin:sources` | Create a connector |
| `PATCH /api/admin/sources/:id/api` | `admin:sources` | Update a connector |
| `GET`, `POST /api/admin/prompts` | `admin:prompts` | Starter cards |
| `PATCH`, `DELETE /api/admin/prompts/:id` | `admin:prompts` | Update or delete a card |
| `GET`, `POST /api/admin/prompt-library` | `admin:prompts` | System prompts and requests; create |
| `PATCH`, `DELETE /api/admin/prompt-library/:id` | `admin:prompts` | Update or delete |
| `POST /api/admin/prompt-library/:id/review` | `admin:prompts` | Approve or reject |
| `GET`, `POST /api/admin/notifications` | `admin:notifications` | List; create |
| `POST /api/admin/notifications/:id/publish` | `admin:notifications` | Publish |
| `GET /api/admin/feedback` | `admin:feedback` | List feedback |
| `PATCH /api/admin/feedback/:id` | `admin:feedback` | Set status |

## 5.3 Real-time events

| Channel | Direction | Events |
| --- | --- | --- |
| SSE on `POST /api/chat/stream` | Server to browser | `meta`, `agent_step`, `chunk`, `done`, `error` |
| WebSocket `/ws/notifications?userId=` | Server to browser | `connection:ready`, `notification:new`, `telemetry:tick`, `pong` |
| Same WebSocket | Browser to server | `ping` |

## 5.4 Data storage

**Server:** `.data/kestrel-db.json`, written 120 ms after a change through a temporary file and rename. It holds users, password hashes, connector secrets, sources and documents, starter and saved prompts, conversations (with citations and traces), notifications, feedback, audit log, token usage, quotas and daily usage. Telemetry history and the API response cache are kept in memory only.

**Browser (`localStorage`):**

| Key | Content |
| --- | --- |
| `kestrel_user_id` | Current user |
| `kestrel_access_token`, `kestrel_refresh_token` | Reserved; the server issues no tokens |
| `kestrel_theme` | `light` or `dark` |
| `kestrel_brief_<userId>` | Research brief |
| `kestrel_recent_searches_<userId>` | Recent searches |
| `kestrel_quick_prompt_library_open` | Quick Prompts expanded state |

## 5.5 Main limits

| Item | Limit |
| --- | --- |
| Attachment text | 2,500 characters |
| Retrieved passages | 4 |
| Chat history sent to the model | 8 messages |
| Conversation title | 56 automatic, 120 renamed |
| Saved prompt | Title 100, text 10,000 characters |
| Recent searches | 20 |
| Upload batch | 12 files, 250,000 characters each, 24 chunks per file |
| Chunk size | 280 to 1,200 characters; bulk overlap at most 35% |
| API connector | Timeout 1.5 to 12 s, cache 0 to 3,600 s (120 entries), result 400 to 16,000 characters |
| Toasts | 3, for 7.5 s |
| Telemetry window | 30 points at 2 s |

## 5.6 Keyboard shortcuts

| Keys | Action |
| --- | --- |
| `Enter` | Send or queue |
| `Shift+Enter` | New line |
| `/`, `@` | Commands, source mentions |
| Arrows, `Enter`/`Tab`, `Esc` | Move, apply, close suggestion lists |
| `Ctrl/Cmd+K` | Command palette (in a text editor: also inserts a link) |
| `Ctrl/Cmd+B`, `Ctrl/Cmd+I` | Bold, italic |
| `Esc` | Closes most menus, drawers and dialogs (not the help or profile dialog) |

## 5.7 Present in code but not reachable

| Item | Note |
| --- | --- |
| `DataSourceTreeBrowser.tsx` | Re-export that nothing imports |
| WebSocket agent-status and admin-alert listeners | The server sends no agent status; nothing displays admin alerts |
| REST client token refresh and interceptors | Unused |
| Connector custom headers and `paused` status | Accepted by the server; no screen to set them |
| Notification status `failed` | A filter exists; nothing sets it |

