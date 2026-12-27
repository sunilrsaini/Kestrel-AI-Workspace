# Better retrieval

Most RAG failures happen before generation: if the retriever misses the right passage or buries it at rank 20, the LLM cannot synthesize a reliable answer. These techniques improve retrieval quality in a clear, measurable order.

## 1. Keyword, dense, and hybrid search

| Method | How it works | Strong at | Weak at |
| --- | --- | --- | --- |
| **Keyword (BM25)** | Scores exact lexical overlap weighted by term frequency and inverse document frequency | Error codes (`TS-999`), SKUs, function names, acronyms, proper nouns | Synonyms, paraphrases, conceptual questions |
| **Dense / vector ([DPR](https://arxiv.org/abs/2004.04906))** | Maps text into embedding vectors and retrieves nearest neighbors | Synonyms, natural language phrasing, cross-lingual or conceptual matches | Exact IDs, rare codes, specific numbers |
| **Hybrid search** | Runs both BM25 and dense search in parallel, then merges rankings (commonly via **Reciprocal Rank Fusion / RRF**) | Queries mixing natural language with exact identifiers | Maintaining both a lexical and a vector index |

### How we use Hybrid Search
1. Index every chunk into both a dense vector store and a BM25 full-text index.
2. At query time, execute both searches with the same metadata/permission filters.
3. Merge the two ranked lists using RRF: $\text{score}(d) = \sum_{r} \frac{1}{k + \text{rank}_r(d)}$ (typically $k = 60$), or a tuned linear combination of normalized scores.

### Scenarios and why we use it
- **Scenarios:** Customer and technical support (*"Why do I get error TS-999 on gateway v2?"*), enterprise knowledge search, legal/compliance lookups, and code search.
- **Why:** Users rarely write pure keywords or pure concepts—they combine both. Hybrid search eliminates the blind spots of either method alone.

---

## 2. Metadata filtering

Metadata filtering restricts the search space by attributes such as `tenant_id`, `allowed_roles`, `department`, `product`, `effective_date`, or `language`.

- **How we use it:** Apply filters **inside** the vector/hybrid search query (pre-filtering or single-stage filtered HNSW), **never** as post-filtering after taking top-$k$. Post-filtering can return zero results if the top-$k$ global matches belong to other tenants.
- **Scenarios to use:**
  - **Always** in multi-tenant or permission-controlled applications.
  - Time-sensitive corpora (e.g., filtering `status = "active"` or `year >= 2025` so deprecated policies do not outrank current ones).
- **Why we use it:** Permission filtering is a **mandatory security boundary**, not an optimization. For non-security attributes (date, product), it also raises precision and cuts noise.

---

## 3. Reranking

A bi-encoder (used for initial vector search) compresses query and chunk into separate vectors, which loses fine-grained word-to-word interaction. A **cross-encoder reranker** (e.g., Cohere Rerank, BGE-Reranker) reads the query and each candidate chunk *together* and outputs a calibrated relevance score.

### How we use it
1. Retrieve a wide candidate pool from hybrid search (typically top **50 to 150** chunks) to maximize recall.
2. Pass the candidates + query to the reranker.
3. Keep only the top **5 to 10** reranked chunks (or filter by a minimum relevance score threshold) for the LLM prompt.

### Scenarios and why we use it
- **Scenarios:** Production Q&A over large corpora where the right document is retrieved in the top 50 but ranks below noisy matches in the top 5; multi-source fusion where raw scores from different indexes are not comparable.
- **Why:** Dramatically boosts **MRR** and **nDCG**, reduces prompt token bloat, and cuts hallucinations caused by distracting chunks.
- **When to avoid:** Ultra-low-latency autocomplete (< 50 ms budgets) or tiny corpora where top-5 retrieval is already near-perfect. Adds ~100–300 ms and one model call per query.

---

## 4. Contextual retrieval

Standard chunking strips global context: a chunk reading *"Revenue grew by 3% over the previous quarter"* does not say *which company*, *which quarter*, or *which filing*.

Introduced by [Anthropic](https://www.anthropic.com/news/contextual-retrieval), **Contextual Retrieval** uses an LLM at indexing time to prepend a concise 50–100 token situational summary to every chunk **before** generating its embedding and indexing it in BM25.

### How we use it
1. During offline ingestion, pass the full parent document (or surrounding section if huge) plus the target chunk to a fast LLM, asking it to situate the chunk within the document.
2. Use **prompt caching** on the parent document so every chunk in the same document reuses the cached prefix at a fraction of the input-token cost.
3. Prepend the generated context to the chunk text, then compute both the **contextual embedding** and the **contextual BM25 index**.

### Scenarios and why we use it
- **Scenarios:** Financial filings (10-Ks, earnings), legal contracts, multi-product support docs (*"Hold the power button for 5 seconds"* without naming the device), and large codebases where function names repeat across services.
- **Why:** Anthropic's benchmarks reported **35%** fewer retrieval failures with contextual embeddings alone, **49%** fewer when combined with contextual BM25, and **67%** fewer when combined with reranking.
- **When to avoid:** Rapidly streaming data that changes every few minutes where per-chunk LLM indexing cost and latency are prohibitive.

---

## Recommended rollout order

Do not implement everything at once. Apply changes in order, measure `Recall@k`, `nDCG`, and `Faithfulness` after each step, and stop once your target is met:

1. **Fix parsing and chunking** (clean tables/headings, parent-child or structure-based chunks).
2. **Enforce metadata and permission filters** inside the search query.
3. **Add hybrid search** (dense + BM25 with RRF).
4. **Add cross-encoder reranking** over the top 50–100 candidates.
5. **Add contextual retrieval** for documents where chunks lose meaning in isolation.
