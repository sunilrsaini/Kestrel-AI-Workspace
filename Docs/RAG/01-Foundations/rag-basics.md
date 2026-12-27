# RAG basics

Retrieval-Augmented Generation (RAG) grounds a language model in external data at query time instead of relying solely on its parametric training weights ([Lewis et al., 2020](https://arxiv.org/abs/2005.11401)).

## Why we use RAG

A standalone LLM has four structural limitations in enterprise and product settings:

1. **Knowledge cutoff:** Training data is frozen at a past point in time.
2. **No access to private data:** Internal wikis, tickets, contracts, and databases are not in public weights.
3. **Hallucination risk:** Without retrieved evidence, models fill gaps with plausible-sounding guesses.
4. **No provenance:** Users cannot verify where a claim came from or audit permissions.

RAG reduces these problems by retrieving relevant, permission-checked evidence first and instructing the model to answer only from that evidence with citations. It reduces hallucinations significantly, though it does not eliminate them—retrieval quality and prompt grounding still determine reliability.

## How RAG works: the two pipelines

Every RAG system splits into an **offline indexing pipeline** and an **online query pipeline**:

```mermaid
flowchart LR
    subgraph Indexing["Indexing (offline / async)"]
        D[Raw Documents] --> P[Parse & Clean] --> C[Chunk & Enrich Metadata] --> E[Embed / Index] --> I[(Vector + Keyword Store)]
    end
    subgraph Query["Query (online / real-time)"]
        Q[User Question] --> QT[Query Transform] --> R[Retrieve + Filter] --> RR[Rerank] --> A[Assemble Prompt] --> G[Generate with Citations]
    end
    I --> R
```

1. **Indexing (offline):** Parse PDFs, HTML, Markdown, or code into clean text; split into chunks with overlap or structural boundaries; attach metadata (tenant ID, permissions, source URL, timestamps); compute embeddings and keyword indexes; store them.
2. **Query (online):** Optionally rewrite or expand the user's question; run retrieval with mandatory permission/metadata filters; optionally rerank candidates; stuff the top chunks into the prompt; generate an answer with inline citations.

## RAG vs. prompting, fine-tuning, and CAG

| Need | Best choice | Why |
| --- | --- | --- |
| Private, large, or frequently changing facts with citations | **RAG** | Keeps knowledge external, auditable, and cheaply updatable without retraining |
| Consistent tone, output schema, domain style, or tool-calling format | **Prompting, then fine-tuning** | Fine-tuning teaches *how* to behave, not *new facts* reliably |
| Small, stable knowledge set (< ~200k tokens) shared by all users | **[CAG](../06-Multimodal-and-Long-Context/multimodal-and-long-context.md)** | Eliminates retrieval misses and latency via prompt caching |
| Exact counts, sums, averages, or joins over structured tables | **[SQL RAG](../03-Structured-Knowledge/graph-tree-sql-rag.md)** | Vector similarity cannot reliably aggregate numbers |

## Three RAG paradigms

The survey by [Gao et al., 2023](https://arxiv.org/abs/2312.10997) (and [Gao et al., 2024](https://arxiv.org/abs/2407.21059)) groups RAG architectures into three evolutionary paradigms.

### 1. Naive RAG

Chunk documents, embed them, fetch the top-$k$ chunks by vector similarity, and pass them to the LLM.

- **How we use it:** Split text into fixed-size chunks (e.g., 500 tokens with 50-token overlap), store dense embeddings in a vector database, and run a single cosine-similarity lookup at query time.
- **Scenarios to use:**
  - Early prototypes and hackathons to validate end-to-end feasibility.
  - Small, clean, homogeneous document sets (e.g., a 50-page employee FAQ or single product handbook) where questions are direct.
- **Why we use it (and when to avoid):** Very fast to build with minimal moving parts, **but** it fails on exact identifiers (error codes, IDs), vague or multi-part questions, and noisy corpora—suffering from missed recall, "lost in the middle" context dilution, and duplicate chunks.

### 2. Advanced RAG

Naive RAG upgraded with **pre-retrieval** and **post-retrieval** optimizations around a largely linear pipeline.

- **How we use it:**
  - *Pre-retrieval:* Structure-aware or hierarchical chunking, metadata filtering, [query transformation](../02-Retrieval-Techniques/query-transformation.md) (rewriting, HyDE, multi-query), and [contextual enrichment](../02-Retrieval-Techniques/better-retrieval.md).
  - *Retrieval:* [Hybrid search](../02-Retrieval-Techniques/better-retrieval.md) combining dense vectors and BM25 keyword search.
  - *Post-retrieval:* Cross-encoder [reranking](../02-Retrieval-Techniques/better-retrieval.md), deduplication, and context compression.
- **Scenarios to use:**
  - **Default production baseline** for enterprise search, customer support over thousands of manuals, and domain Q&A (legal, compliance, technical docs) where accuracy matters.
- **Why we use it:** Solves the precision and recall bottlenecks of Naive RAG without introducing unpredictable agent loops or high latency.

### 3. Modular RAG

Breaks the fixed linear pipeline into swappable, composable modules (routing, memory, fusion, grading, generation) that can branch, loop, or bypass retrieval entirely ([Gao et al., 2024](https://arxiv.org/abs/2407.21059)).

- **How we use it:** Orchestrate components as a state graph (e.g., using LangGraph or LlamaIndex Workflows) where a router picks between vector search, SQL, or no retrieval, and a grader node can loop back to rewrite queries if evidence is weak.
- **Scenarios to use:**
  - Multi-source enterprise platforms combining documents, databases, and live APIs.
  - Systems requiring [Adaptive, Corrective](../04-Adaptive-and-Self-Correcting/adaptive-rag.md), or [Agentic](../05-Agentic-RAG/agentic-rag.md) flows where different modules are tested and swapped independently.
- **Why we use it (and when to avoid):** Provides maximum flexibility and resilience for complex workloads; avoid it when a simpler Advanced RAG pipeline already hits your accuracy and latency targets.

## Chunking strategies: how and when to choose

Chunking is often the highest-leverage tuning knob in RAG. Poor chunking cuts tables in half and separates pronouns from their subjects.

| Strategy | How it works | Scenarios to use | Why it works |
| --- | --- | --- | --- |
| **Fixed-size with overlap** | Splits every $N$ tokens with $M$ overlap | Quick baselines, uniform prose | Simple, predictable chunk count; overlap preserves boundary sentences |
| **Structure-based** | Splits on Markdown headings, HTML tags, or PDF sections | Manuals, policies, wikis, API docs | Keeps logical sections intact and lets you attach heading breadcrumbs as metadata |
| **Semantic chunking** | Computes sentence embeddings and splits where cosine similarity drops | Long unstructured transcripts, articles, books | Groups topically coherent sentences rather than arbitrary character counts |
| **Parent-child (hierarchical)** | Indexes small child chunks (e.g., 200 tokens) for search, returns larger parent chunks (e.g., 1,000 tokens) to the LLM | Dense technical docs, legal clauses | Combines sharp vector matching on small spans with rich surrounding context for generation |
| **AST / code-aware** | Splits by function, class, or module using syntax trees | Source code repositories | Prevents splitting functions mid-body and preserves signatures and imports |

> [!TIP]
> Always benchmark chunk size and strategy against your own evaluation set (see [Evaluation and production](../08-Evaluation-and-Production/evaluation-and-production.md)). There is no universally optimal chunk size.
