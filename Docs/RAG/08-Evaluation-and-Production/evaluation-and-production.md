# Evaluation and production

Never choose or tune a RAG architecture on "vibes." Without isolated retrieval and generation metrics, you cannot tell whether a bad answer came from poor chunking, missing embeddings, bad ranking, or an unfaithful prompt.

## 1. Measure before choosing: the evaluation framework

Build a version-controlled **golden dataset** of 100–200+ real user questions paired with expected source documents/chunks and reference answers—including **unanswerable questions** (to test abstention). Evaluate retrieval and generation **separately**:

| Stage | Metric | What it measures | Why it matters |
| --- | --- | --- | --- |
| **Retrieval** | **Recall@k** | Fraction of all relevant chunks found in top $k$ | If Recall@k is low, the LLM never even sees the answer |
| **Retrieval** | **Precision@k** | Fraction of top-$k$ chunks that are actually relevant | Low precision floods the prompt with distracting noise |
| **Retrieval** | **MRR** (Mean Reciprocal Rank) | How high the *first* relevant chunk ranks ($1/\text{rank}$) | Critical when you only pass top 3–5 chunks to the LLM |
| **Retrieval** | **nDCG** | Ranking quality accounting for graded relevance and position | High Recall + low nDCG means you found the right text, but buried it |
| **Generation** | **Faithfulness / Groundedness** | Whether every claim in the answer is strictly supported by retrieved context | Directly detects hallucinations outside the evidence |
| **Generation** | **Answer Relevance & Correctness** | Whether the answer actually addresses the user's question accurately | An answer can be faithful to retrieved chunks yet fail to answer the question |
| **System** | **Latency (TTFT, P95) & Cost/Query** | End-to-end speed and token/compute spend | Determines whether the architecture is viable at production traffic |

### How we run evaluations
- **Automated frameworks:** Use [RAGAS](https://arxiv.org/abs/2309.15217) or TruLens for LLM-as-a-judge metrics (`Faithfulness`, `Context Precision`, `Answer Relevance`), combined with deterministic IR metrics (`Recall@k`, `MRR`, `nDCG`).
- **One dimension per judge prompt:** Evaluate faithfulness and relevance in separate judge calls—combining multiple rubrics in one prompt degrades correlation with human judgment.
- **CI/CD gating + live sampling:** Run the golden dataset in CI before shipping changes to chunking, embeddings, prompts, or models. In production, asynchronously sample live traffic, score it, and route low-scoring traces to human review—and spot-check automated scores by hand.

---

## 2. Diagnose failures: symptom-to-fix guide

| Symptom | Likely root cause | Concrete fix |
| --- | --- | --- |
| **Right document never in top 50** | Bad PDF/table parsing, chunks too small/large, vocabulary mismatch, missing context | Fix parsing, switch to structure/parent-child chunking, add **Hybrid Search (BM25 + Dense)**, add **Query Rewriting / HyDE**, or try **Contextual Retrieval** |
| **Found in top 50, missing from top 5** | Bi-encoder similarity cannot distinguish fine-grained relevance | Add a **Cross-Encoder Reranker** (top 50–100 → top 5–10) |
| **Correct evidence retrieved, wrong answer** | Prompt instructions weak, context window cluttered ("lost in the middle"), or model too small | Trim top-$k$ noise, reorder/compress context, strengthen grounding prompt, or upgrade generator model |
| **Hallucinates when nothing matches** | Model falls back to parametric memory | Add **Corrective RAG (CRAG)** relevance thresholds and instruct the model to reply *"No supporting source found"* |
| **Outdated or deleted info still appears** | Stale vector index or un-invalidated CAG cache | Implement incremental sync, hard-delete tombstones, and cache invalidation |
| **Wrong numbers, counts, or totals** | Using vector search for tabular aggregation | Route numerical/analytical queries to **SQL RAG** |

---

## 3. Production readiness checklist

- **Security & isolation:** Enforce tenant and user permission filters **inside** the search query (and database RLS for SQL RAG), never post-retrieval.
- **Lifecycle sync:** Propagate document edits, permission revocations, and deletions immediately across vector indexes, BM25 indexes, and any prompt caches.
- **Citations & abstention:** Require inline source citations for every factual claim and a clean fallback when no evidence supports an answer.
- **Prompt injection defense:** Treat retrieved documents, emails, and web results as untrusted data, never executable instructions.
- **Reliability & cost controls:** Enforce per-stage timeouts, rate limits, max agent iterations, and token budgets.
- **Privacy in observability:** Scrub secrets, tokens, and PII from evaluation logs and traces.
