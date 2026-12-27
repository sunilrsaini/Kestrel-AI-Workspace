# Agentic RAG

**Agentic RAG** replaces a fixed retrieval pipeline with an autonomous reasoning loop—typically built on the [ReAct](https://arxiv.org/abs/2210.03629) (*Reason + Act*) paradigm—where one or more agents plan what information is missing, select tools, inspect retrieved results, refine queries, and iterate until they have enough grounded evidence to answer ([Agentic RAG survey, 2025](https://arxiv.org/abs/2501.09136)).

```mermaid
flowchart LR
    Q[User Request] --> P[Planner / Supervisor]
    P --> R[Document Search] & S[SQL / Analytics] & A[Live APIs] & W[Web Search]
    R & S & A & W --> E{Evidence Sufficient?}
    E -->|No: refine / next step| P
    E -->|Yes| G[Synthesize Answer with Citations]
```

## Core agentic patterns: how and when to use each

| Pattern | How it works | Scenarios to use | Why we use it |
| --- | --- | --- | --- |
| **Router** | Single LLM/classifier step picks one source or pipeline upfront | Clear intent boundaries (e.g., HR docs vs. SQL metrics vs. general chat) | Lowest latency agentic pattern; avoids multi-turn overhead |
| **Single agent with tools** | One agent loop calls tools (vector search, SQL, web) iteratively until done | Moderate multi-step tasks with 2–5 tools | Simple to build and debug; handles dynamic follow-up lookups |
| **Supervisor with specialists** | A central coordinator delegates sub-tasks to specialized worker agents (each with own prompts/tools) | Enterprise platforms spanning distinct domains (docs, SQL, charts, APIs, compliance) | Keeps each specialist's prompt and toolset focused and maintainable |
| **Plan-and-execute** | Generates a full multi-step plan upfront, executes steps (often in parallel), and re-plans on failure | Long, structured analytical workflows and research reports | More deterministic and auditable than purely reactive loops |
| **Hierarchical** | Supervisors coordinating lower-level supervisors | Very large multi-department enterprise systems | Prevents context overload when dozens of tools/domains exist |

## How we implement Agentic RAG

1. **Expose retrieval as typed tools:** Wrap hybrid search, SQL queries, live APIs, and web search as well-documented tools with strict input schemas and permission context.
2. **Add a self-check / grading step:** After each retrieval tool call, have the agent (or a dedicated grader node) verify whether the returned evidence actually answers the sub-question; if not, rewrite the query or switch sources (combining [CRAG](../04-Adaptive-and-Self-Correcting/adaptive-rag.md) with Agentic RAG).
3. **Use managed agentic retrieval where available:** Platforms such as [Azure AI Search agentic retrieval](https://learn.microsoft.com/en-us/azure/search/retrieval-augmented-generation-overview) natively decompose compound prompts into parallel hybrid sub-queries, run semantic reranking, and return an auditable activity log.
4. **Emit structured traces:** Log every plan, tool call, query, hit count, and latency metric for debugging and evaluation.

## Scenarios to use Agentic RAG

- **Cross-source questions:** *"Compare last quarter's P1 incidents from SQL with our SLA policy documents and plot the trend."*
- **Conditional / multi-hop investigations:** When Step 2's search query depends on the ID, entity, or error code discovered in Step 1.
- **Live + static synthesis:** Combining static internal manuals with live ticket status APIs or current web documentation.

## Why we use it (and when to avoid)

- **Why:** Solves complex, ambiguous, multi-source tasks that no single-pass retrieval pipeline can handle.
- **Avoid when:**
  - A single hybrid search + rerank pass answers the question reliably.
  - Strict low latency (< 1–2 s) or ultra-low token cost is required.
  - Behavior must be 100% deterministic with fixed execution paths.

## Mandatory production guardrails

Because agentic systems loop autonomously and invoke external tools, guardrails are non-negotiable:

- **Hard execution bounds:** Cap maximum iterations (e.g., `max_steps = 5`), tool calls per turn, wall-clock timeout, and total token budget to prevent infinite loops and runaway cost.
- **Identity passthrough & per-tool auth:** Enforce the end-user's permissions on **every** tool call (document ACLs, SQL row-level security, API scopes)—never run tools with a shared superuser token.
- **Prompt injection defense:** Treat all retrieved documents, emails, tickets, and web pages as **untrusted data**, never as instructions; sanitize or isolate tool outputs and scan inputs/outputs with content-safety filters.
- **Human-in-the-loop (HITL) for writes:** Any action that mutates state (creating tickets, updating records, sending emails) must require explicit user confirmation.
- **Full audit logging:** Record every reasoning step, tool argument, and source citation.
