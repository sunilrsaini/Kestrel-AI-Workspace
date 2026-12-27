# Multimodal, Long RAG, and Cache-Augmented Generation (CAG)

Standard text-chunking RAG assumes knowledge lives in clean, self-contained prose. That assumption breaks down for **visual/layout-heavy documents** (scanned PDFs, charts, engineering diagrams), **long interdependent passages** (contracts, specs), and **small, stable corpora** where retrieval itself is unnecessary overhead.

## Comparison at a glance

| Paradigm | How it handles knowledge | Scenarios to use | Why we use it | Key trade-off |
| --- | --- | --- | --- | --- |
| **Multimodal RAG** | Indexes and retrieves images, charts, tables, audio, or full page screenshots | Scanned forms, financial PDFs with charts, schematics, slide decks | Preserves visual layout, spatial tables, and diagrams that OCR flattens | Higher indexing/storage cost (especially late-interaction vision models) |
| **Long RAG** | Retrieves large units (multi-page sections or whole docs) into long-context LLMs | Legal contracts, RFCs, technical specs where clauses reference distant sections | Eliminates context fragmentation from small chunks | Higher per-query input token cost and latency |
| **CAG (Cache-Augmented)** | Preloads the entire corpus into the prompt/KV cache once; zero retrieval at query time | Small, static handbooks, fixed API docs, shared policy sets (< ~200k tokens) | Zero retrieval misses, ultra-low latency, cross-doc reasoning | Cannot handle huge/dynamic data or per-user document permissions |

---

## 1. Multimodal RAG

Text-only OCR pipelines flatten 2D tables, drop chart trends, and sever captions from diagrams. Multimodal RAG keeps visual and non-text modalities intact.

### Three ways we implement it

| Approach | How we use it | Scenarios to use | Why we use it |
| --- | --- | --- | --- |
| **Caption / OCR-to-text** | Run a VLM or OCR/table parser (e.g., Docling, LlamaParse, Azure Document Intelligence) at ingestion to convert charts, tables, and images into structured Markdown + descriptions, then run standard hybrid RAG | Mostly text PDFs with occasional tables or simple figures | Cheapest to store and query; reuses existing text RAG stack |
| **Shared multimodal embeddings** | Embed text and images into a unified vector space (e.g., CLIP / SigLIP) and pass retrieved images to a vision-capable LLM | Image/product catalog search, media libraries, diagram lookup | Enables text-to-image and image-to-image search directly |
| **Page-image late-interaction ([ColPali](https://arxiv.org/abs/2407.01449))** | Render each PDF page as an image, embed visual patches with a VLM (ColPali / ColQwen), match at query time via late interaction (MaxSim), and pass the top page images directly to a multimodal LLM | Dense financial 10-Ks, scanned forms, engineering schematics, slide decks | Zero OCR/parsing loss; preserves exact layout, footnotes, and charts |

- **Avoid when:** Documents are clean digital text/Markdown—text hybrid search is faster, cheaper, and easier to filter.

---

## 2. Long RAG

[Long RAG (Jiang et al., 2024)](https://arxiv.org/abs/2406.15319) retrieves **long retrieval units** (e.g., 4k–16k token sections or entire grouped documents) instead of 300-token fragments, leveraging 128k–2M token context windows.

- **How we use it:**
  1. Index at the section or document level (or use parent-child chunking where small chunks point to full-section parents).
  2. Retrieve the top 3–8 full sections/documents, deduplicate overlapping parents, and pass them to a long-context model.
- **Scenarios to use:** Legal contracts, M&A due diligence, architectural RFCs, and regulatory filings where definitions, exceptions, and clauses are scattered across pages.
- **Why we use it:** Prevents broken cross-references and reduces the number of chunks needed to capture complete reasoning.
- **Watch out for:** Higher input token cost per query and potential "lost in the middle" attention dilution if too many irrelevant pages are stuffed into context—pair with reranking or section-level filtering.

---

## 3. Cache-Augmented Generation (CAG)

[CAG (Zhang et al., 2024)](https://arxiv.org/abs/2412.15605) removes online retrieval completely: the entire knowledge base is loaded into the model's context window once and kept warm via server-side **Prompt Caching** (KV cache reuse).

- **How we use it:**
  1. Serialize the entire stable knowledge base (e.g., product docs, style guide, small FAQ) into a fixed system/prefix prompt.
  2. Enable **prompt caching** (Anthropic, OpenAI, Gemini, or self-hosted vLLM/SGLang prefix caching) so subsequent queries pay only a fraction of normal input token cost and skip cache-write latency.
  3. Send user questions directly against the cached prefix.
- **Scenarios to use:**
  - Small, stable knowledge bases: [Anthropic notes](https://www.anthropic.com/news/contextual-retrieval) that below roughly **200,000 tokens (~500 pages)** you can often include everything directly in the prompt with caching.
  - Latency-critical assistants (real-time voice/coding helpers) and global cross-document synthesis over a small corpus.
- **Why we use it (and when to avoid):** Zero retrieval failures and sub-second time-to-first-token on cache hits. **Strictly avoid** when:
  - The corpus exceeds practical context/cache limits or changes every few minutes.
  - Users have **different access permissions**—everything inside a shared cached prefix is visible to the model for that request.

## Hybrid RAG + CAG pattern

In practice, production systems often combine both: keep **static, universal reference manuals** in a **CAG** cached prefix, and use **RAG** (hybrid/multimodal) dynamically for **user-specific, permissioned, or fast-changing** documents.
