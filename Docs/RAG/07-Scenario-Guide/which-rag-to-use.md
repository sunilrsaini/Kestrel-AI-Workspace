# Which RAG to use

No single RAG architecture fits every problem, and production systems usually combine several techniques (for example, Adaptive routing + Hybrid search + Reranking + Corrective checking). Use the decision flow and scenario matrix below to choose the simplest architecture that meets your accuracy, latency, security, and cost targets.

## Decision flow

```mermaid
flowchart TD
    A{Knowledge < ~200k tokens,<br/>stable, same permissions<br/>for all users?} -->|Yes| CAG[Cache-Augmented Generation]
    A -->|No| B{Answer is an exact count,<br/>sum, ranking, or filter<br/>over tables?}
    B -->|Yes| SQL[SQL / Structured RAG]
    B -->|No| C{Needs multiple sources,<br/>live APIs, or conditional<br/>multi-step reasoning?}
    C -->|Yes| AG[Agentic RAG]
    C -->|No| D{Needs whole-corpus themes<br/>or multi-hop entity links?}
    D -->|Yes| GR[GraphRAG / LightRAG / HippoRAG]
    D -->|No| E{Scans, charts, diagrams,<br/>or layout-heavy PDFs?}
    E -->|Yes| MM[Multimodal RAG / ColPali]
    E -->|No| H[Advanced RAG:<br/>Hybrid Search + Reranking]
```

## Scenario-to-architecture guide

| Scenario | Recommended RAG | How & why we use it |
| --- | --- | --- |
| **Small, static HR or policy FAQ** | **CAG** (or Naive RAG if permissions differ) | Under ~200k tokens with uniform permissions, prompt caching removes retrieval misses and cuts latency |
| **Enterprise knowledge search** | **Advanced RAG** (Hybrid + Reranking + ACL filters) | Combines semantic meaning with exact terms, enforces tenant/user security inside the search, and surfaces the best chunks |
| **Customer support chat** | **Conversational Query Rewriting + Hybrid + Reranking** | Rewrites follow-ups (*"What about for enterprise?"*) into standalone queries before hybrid search |
| **Technical support with error codes** | **Hybrid Search** (BM25 + Dense) + Reranking | BM25 catches exact codes (`TS-999`, SKUs) that dense embeddings blur, while vectors handle symptom descriptions |
| **Legal contracts & compliance** | **Contextual Retrieval or Long RAG + Reranking + Citations** | Clauses depend on surrounding definitions; contextual headers or large parent sections prevent out-of-context misreads |
| **Financial filings (10-Ks, earnings)** | **Contextual + SQL RAG + Multimodal (ColPali)** | Text needs company/quarter context, numbers need exact SQL/table queries, and charts/tables need visual or structured parsing |
| **Healthcare / regulated guidance** | **Corrective (CRAG) or Self-RAG + Human review** | Grades retrieved evidence before generation and abstains or escalates when support is weak |
| **Research across hundreds of papers** | **RAPTOR** (summaries + details) or **GraphRAG / HippoRAG** | Summarizes hierarchical themes (RAPTOR) or links findings and citations across disconnected papers (Graph/HippoRAG) |
| **Incident root-cause or fraud investigation** | **GraphRAG / LightRAG + Agentic RAG** | Maps entity relationships across tickets/logs while agents iteratively trace clues across tools |
| **Business analytics & KPIs** | **SQL RAG** with read-only role & charts | Translates questions into safe `SELECT` queries; vector search cannot reliably add or group numbers |
| **Developer code assistant** | **AST/Code Chunking + Hybrid + Contextual + Agentic** | Preserves function boundaries, matches exact symbol names, adds file/module context, and traces callers across files |
| **Long report / memo generation** | **Active RAG (FLARE) or Plan-and-Execute Agentic** | Retrieves evidence dynamically as new sections are drafted rather than guessing everything upfront |
| **Scanned forms, schematics, slide decks** | **Multimodal RAG (ColPali or VLM parsing)** | Preserves 2D layout, checkboxes, and visual diagrams that plain OCR destroys |
| **Mixed public or helpdesk traffic** | **Adaptive RAG** | Routes greetings/easy lookups to cheap paths and reserves multi-step/agentic pipelines for hard queries |

---

## Recommendations for Kestrel

These are architectural proposals for the Kestrel platform. **None of the retrieval improvements below is implemented yet:** both services currently use a simple in-memory keyword repository.

### 1. Normal RAG service: fast, predictable document answers

Use an **Advanced RAG** pipeline optimized for low latency and strict tenant isolation:

1. **Parsing and structure-based chunking** (preserving headings/sections and table structure, or parent-child chunks).
2. **Hybrid search (dense + BM25)** with **mandatory permission/tenant filtering inside the search query**.
3. **Cross-encoder reranking** over the top 50–100 candidates down to the best 5–10 chunks.
4. **Query rewriting** for multi-turn conversational follow-ups.
5. **Contextual retrieval** during ingestion if evaluation shows chunks lose document/entity identity in isolation.

### 2. Agentic RAG service: multi-source and multi-step questions

Kestrel already has a supervisor that picks among `rag`, `web_search`, `api`, `sql`, and `graph` agents (note: the `graph` agent draws **charts**; it is not GraphRAG). Recommended next steps:

1. **Share the upgraded hybrid + reranked retrieval** from the Normal RAG service as the `rag` tool.
2. **Add a Corrective (CRAG) result check** before final synthesis so weak/irrelevant tool outputs trigger query refinement or clean abstention.
3. **Enforce hard guardrails:** max loop iterations, per-tool user identity passthrough (especially read-only RLS for `sql`), and prompt-injection treatment for `web_search` and retrieved docs.
4. **Add GraphRAG / LightRAG** only if users begin asking cross-corpus relationship or global theme questions that hybrid search cannot answer.

### 3. Application Server: Adaptive routing between services

Act as an **Adaptive RAG** router: send simple, single-source document questions to the **Normal RAG service** for fast, low-cost answers, and route multi-source, analytical (`sql` + `graph` chart), or multi-step investigations to the **Agentic RAG service**.

### 4. Where to keep the index

Kestrel uses **ChromaDB (running in Docker)** as the shared vector store for dense retrieval and pre-filtered metadata/permission queries (`tenant`, `source_id`, `document_id`). Because ChromaDB focuses on dense embeddings + metadata filtering rather than BM25 lexical scoring, pair it with a lightweight BM25 index (e.g., `rank-bm25`, SQLite FTS5, or OpenSearch) merged via Reciprocal Rank Fusion (RRF) when true Hybrid Search is needed. Keeping the vector index in ChromaDB also avoids overloading the shared PostgreSQL application database.
