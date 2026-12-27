# Graph, tree, and SQL RAG

Flat vector search retrieves isolated top-$k$ chunks that look locally similar to the query. It fails in three common situations:
1. **Global / corpus-wide questions** (*"What are the overarching themes across 5,000 incident reports?"*) — no single chunk contains the whole picture.
2. **Multi-hop entity chains** (*"Which supplier's outage affected Service X through Component Y?"*) — evidence is spread across disconnected documents.
3. **Structured aggregations** (*"How many P1 tickets were opened per region last quarter?"*) — vector similarity cannot count, sum, or group rows reliably.

Graph, tree, and SQL RAG solve these three failure modes.

## Comparison at a glance

| Approach | Core Structure | Indexing Cost | Query Latency | Incremental Updates | Best For |
| --- | --- | --- | --- | --- | --- |
| **Microsoft GraphRAG** | Entity-relation KG + Leiden community summaries | Very High (full-corpus LLM map-reduce) | High (global map-reduce) / Medium (local) | Hard (often requires rebuilds) | Whole-corpus thematic synthesis |
| **LightRAG** | Dual-level graph (entities + high-level concepts) + vectors | Low to Medium | Low | Yes (append/update friendly) | Graph benefits with lower cost and dynamic data |
| **HippoRAG** | KG + Personalized PageRank (PPR) over passages | Medium | Low to Medium | Moderate | Fast multi-hop associative reasoning without LLM loops |
| **RAPTOR** | Bottom-up recursive summary tree (GMM clustering) | Medium | Low | Hard (leaf edits affect ancestors) | Long documents needing both detail and summary |
| **SQL / Structured RAG** | Relational / analytical DB + schema-grounded Text-to-SQL | None (uses existing DB) | Low to Medium | Real-time (live DB) | Exact counts, totals, rankings, and filters |

---

## 1. Microsoft GraphRAG

Introduced by [Edge et al., 2024](https://arxiv.org/abs/2404.16130), GraphRAG extracts entities, relationships, and claims into a Knowledge Graph, runs **Leiden community detection** to cluster densely connected nodes, and pre-generates hierarchical community summaries.

- **How we use it:**
  - *Indexing:* Run an LLM over every chunk to extract entities and edges, cluster the graph into hierarchical communities, and summarize each community bottom-up.
  - *Global Search:* For corpus-wide questions, map the query across all community summaries at a chosen hierarchy level and reduce them into one synthesized answer.
  - *Local Search:* For entity-focused questions, start at matched entity nodes and fan out to their immediate neighbors, covariates, and source chunks.
- **Scenarios to use:**
  - Executive intelligence over large, mostly static corpora (*"What are the systemic compliance risks across all 2025 audit reports?"*).
  - Fraud networks, incident root-cause mapping, and literature synthesis where connections matter as much as text.
- **Why we use it (and when to avoid):** Solves global sensemaking where top-$k$ vector search is blind. **Avoid** for simple lookups, tight budgets, or fast-changing data due to heavy indexing token cost.

---

## 2. LightRAG

[LightRAG (Guo et al., 2024)](https://arxiv.org/abs/2410.05779) is a streamlined, cost-effective graph RAG architecture that pairs **dual-level retrieval** (low-level specific entities and high-level abstract themes) with vector indexing.

- **How we use it:** Extract entity and relation key-value pairs into a graph + vector store, then at query time extract both low-level and high-level keywords from the prompt to retrieve matching subgraphs and passages in one pass.
- **Scenarios to use:** Dynamic enterprise knowledge bases that need relational awareness *and* frequent incremental additions/updates without re-running full-corpus community summarization.
- **Why we use it:** Captures most of GraphRAG's relational and thematic advantages at a fraction of the indexing and query token cost.

---

## 3. HippoRAG

Inspired by human hippocampal memory indexing ([Gutiérrez et al., 2024](https://arxiv.org/abs/2405.14831)), HippoRAG links extracted entities to passages and uses **Personalized PageRank (PPR)** to traverse multi-hop associations mathematically rather than via slow iterative LLM calls.

- **How we use it:**
  - *Indexing:* Extract noun-phrase/entity triples and link them to source passages in a schemaless KG.
  - *Query:* Identify seed entities in the question, run Personalized PageRank from those seeds over the graph, and rank the highest-activation passages for generation.
- **Scenarios to use:** Complex **multi-hop QA** where connecting Fact A (in Doc 1) → Entity B (in Doc 3) → Answer C (in Doc 7) is required at low query latency.
- **Why we use it:** Achieves multi-hop graph reasoning in a single retrieval pass with query-time cost close to standard vector RAG.

---

## 4. RAPTOR (Tree RAG)

**RAPTOR** (*Recursive Abstractive Processing for Tree-Organized Retrieval*, [Sarthi et al., 2024](https://arxiv.org/abs/2401.18059)) builds a **tree, not a graph**. It embeds leaf chunks, clusters them (using UMAP + Gaussian Mixture Models), summarizes each cluster with an LLM, and repeats recursively until a root summary is formed.

- **How we use it:** Embed all nodes across every tree layer (leaves, mid-level summaries, root) into one vector index, and retrieve across all levels at query time (collapsed tree retrieval).
- **Scenarios to use:** Long-form books, lengthy regulatory manuals, or multi-hundred-page technical specs where users ask both granular detail questions (*"What is the timeout on page 42?"*) and high-level thematic questions (*"Summarize the security architecture"*).
- **Why we use it (and when to avoid):** Gives multi-granularity retrieval without maintaining an entity-relation KG. Avoid for short documents or rapidly mutating corpora.

---

## 5. SQL / Structured Data RAG

The model translates a natural language question into a read-only SQL query, executes it against a relational/analytical database, and summarizes or charts the returned rows.

- **How we use it:**
  1. Inject only the **allowlisted table schemas, column descriptions, and sample/enum values** into the prompt (never expose internal/restricted tables).
  2. Generate parameterized or validated `SELECT`-only SQL.
  3. Execute under strict timeouts and row limits, then format the result (with optional chart generation or prose explanation).
- **Scenarios to use:** Any question involving **counts, sums, averages, min/max, rankings, or exact filters** (e.g., *"Open P1 tickets per region this month"*, *"Top 10 customers by usage"*).
- **Why we use it:** Vector search cannot reliably perform arithmetic or complete-set aggregations. **Never** use vector chunks to answer exact numerical queries.

### Mandatory safety controls for SQL RAG

- Use a **dedicated read-only database role** with **row-level security (RLS)** enforced by the database itself—regex/AST checking of the SQL string alone is not sufficient.
- Expose only approved tables and columns in the schema prompt.
- Enforce **statement timeouts** (e.g., 5–10 s) and **row limits** (e.g., `LIMIT 500`).
- On shared databases, follow the connection rules in [copilot-instructions.md](../../../.github/copilot-instructions.md) and consider a **read replica** for heavy analytical queries.
