# Query transformation

Users rarely write search-friendly queries. They ask follow-ups with pronouns (*"What about last year?"*), use different vocabulary than your documents, or pack multiple questions into one sentence. **Query transformation** (also called query translation) uses an LLM or lightweight classifier *before* retrieval to rewrite, expand, or decompose the query.

## Techniques at a glance

| Technique | How it works | Scenarios to use | Why we use it | Watch out for |
| --- | --- | --- | --- | --- |
| **Query rewriting** | Rewrites a conversational or messy prompt into a standalone, search-optimized query | Multi-turn chat, vague user phrasing | Resolves pronouns and chat history (*"its pricing"* → *"Product X enterprise pricing"*) | Rewriting can subtly alter user intent if overly aggressive |
| **Multi-query** | Generates 3–5 alternative phrasings of the question and runs parallel searches | Users and documents use different terminology | Improves recall when one phrasing misses relevant synonyms | Increases search load ($N$ queries per turn) |
| **[RAG-Fusion](https://arxiv.org/abs/2402.03367)** | Runs multi-query search, then merges and re-ranks results via Reciprocal Rank Fusion (RRF) | Broad, open-ended questions needing multiple angles | Surfaces documents that rank consistently across multiple perspectives | Generated sub-queries can drift off-topic; combine with reranking |
| **[HyDE](https://arxiv.org/abs/2212.10496)** (Hypothetical Document Embeddings) | Generates a hypothetical answer, embeds *that* answer, and searches for similar real chunks | Short, sparse questions where queries and documents live in different semantic spaces | Answers share the style and vocabulary of real documents better than short questions do | In niche/private domains, hallucinated details can pull retrieval off-course; **never** pass the fake answer to generation |
| **Decomposition (Sub-queries)** | Splits a compound question into independent or sequential sub-questions | Comparisons (*"Compare SLA A and SLA B"*), multi-part or multi-hop questions | Each sub-question retrieves focused evidence cleanly before synthesis | Latency and token cost grow with each sub-question |
| **Step-back prompting** | Generates a broader, foundational question alongside the specific one and retrieves for both | Hyper-specific questions requiring underlying principles or policy context | Prevents getting stuck on narrow details without high-level context | Adds extra chunks that may dilute tight context windows |

## How we use Query Transformation

### 1. Conversational RAG (Query Rewriting)
In any chat interface, never embed the raw latest message alone:
1. Pass `(chat_history_summary, latest_user_message)` to a fast LLM with instructions to produce a **standalone search query** without answering the question.
2. Run hybrid search with that standalone query, while keeping the full chat history for the final generation step.

### 2. Multi-Query / RAG-Fusion
1. Prompt an LLM to output $N$ (typically 3–4) diverse search queries covering different angles of the user's question.
2. Execute all $N$ queries (plus the original query) in parallel against the hybrid index.
3. Deduplicate and merge results with RRF, then optionally pass to a cross-encoder reranker.

### 3. Decomposition
1. **Parallel decomposition** (e.g., *"Compare X and Y"*): Split into sub-queries, retrieve for each in parallel, and synthesize.
2. **Sequential decomposition** (multi-hop): Answer sub-question 1 first, use its result to formulate sub-question 2, then synthesize. (For complex branching, prefer [Agentic RAG](../05-Agentic-RAG/agentic-rag.md).)

### 4. Implementation in frameworks
- **LangChain:** `MultiQueryRetriever`, LCEL chains with structured output for sub-queries and RRF sorting.
- **LlamaIndex:** `HyDEQueryTransform` wrapped in `TransformQueryEngine`, and `SubQuestionQueryEngine` for decomposition.

## When to skip query transformation

- **Exact ID / code lookups:** Rewriting `"ERR-4042"` or a ticket number can corrupt the exact match.
- **Ultra-low-latency paths:** Every LLM transformation adds 200–800 ms before retrieval even starts.
- **Already high Recall@k:** If baseline hybrid search + reranking already finds the right evidence, extra query calls add cost and latency for zero gain.
