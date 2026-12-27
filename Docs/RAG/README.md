# RAG Knowledge Base

Retrieval-Augmented Generation (RAG) retrieves relevant, permission-checked information first and supplies it to a language model so answers are grounded in your data rather than parametric memory alone ([Lewis et al., 2020](https://arxiv.org/abs/2005.11401)).

This knowledge base documents **how each RAG pattern works**, **how we implement it**, **which scenarios to use it in**, and **why we choose it** (including trade-offs and when to avoid it).

## Contents

| Folder | Documents | What you will learn |
| --- | --- | --- |
| Foundations | [RAG basics: Naive, Advanced, Modular](01-Foundations/rag-basics.md) | Why RAG exists, indexing vs. query pipelines, RAG vs. fine-tuning/CAG, paradigms, and chunking strategies |
| Retrieval techniques | [Better retrieval](02-Retrieval-Techniques/better-retrieval.md) · [Query transformation](02-Retrieval-Techniques/query-transformation.md) | Hybrid search (BM25 + dense), metadata/ACL filtering, reranking, Anthropic Contextual Retrieval, and query rewriting/HyDE/Fusion/decomposition |
| Structured knowledge | [Graph, tree, and SQL RAG](03-Structured-Knowledge/graph-tree-sql-rag.md) | Microsoft GraphRAG, LightRAG, HippoRAG, RAPTOR, and safe SQL RAG for aggregations and multi-hop/global queries |
| Adaptive and self-correcting | [Adaptive, Corrective, Self-RAG, Active](04-Adaptive-and-Self-Correcting/adaptive-rag.md) | Dynamic routing, CRAG fallback/abstention, Self-RAG reflection tokens, and FLARE mid-generation retrieval |
| Agentic | [Agentic RAG](05-Agentic-RAG/agentic-rag.md) | ReAct loops, Router/Supervisor/Plan-and-Execute/Hierarchical patterns, Azure AI Search agentic retrieval, and guardrails |
| Multimodal and long context | [Multimodal, Long RAG, and CAG](06-Multimodal-and-Long-Context/multimodal-and-long-context.md) | VLM/ColPali page-image retrieval, Long RAG, Cache-Augmented Generation (CAG), and hybrid RAG + CAG |
| Scenario guide | [Which RAG to use, and Kestrel recommendations](07-Scenario-Guide/which-rag-to-use.md) | Decision flowchart, scenario-to-architecture matrix, and concrete Kestrel platform recommendations |
| Evaluation and production | [Evaluation and production](08-Evaluation-and-Production/evaluation-and-production.md) | Golden datasets, Recall@k/MRR/nDCG/Faithfulness, RAGAS, failure diagnosis, and production checklist |

## All RAG types at a glance

Cost and complexity are relative architectural guidance, not fixed benchmarks. Production systems typically combine several of these patterns.

| Type | Best scenario | Latency & cost | Complexity |
| --- | --- | --- | --- |
| **Naive RAG** | Prototypes, small clean document sets | Low | Low |
| **Hybrid + Reranking** | Default for most production document Q&A | Low to medium | Low to medium |
| **Contextual Retrieval** | Chunks that lose entity/period meaning on their own | Higher indexing cost | Medium |
| **Query Transformation** (Rewriting, HyDE, Fusion) | Chat follow-ups, vague or differently worded questions | Medium | Low |
| **GraphRAG / LightRAG / HippoRAG** | Entity relationships, multi-hop chains, whole-corpus themes | High (GraphRAG) to Medium (Light/Hippo) | High |
| **RAPTOR (Tree RAG)** | Long documents needing both details and summaries | Medium indexing cost | Medium |
| **SQL / Structured RAG** | Exact counts, sums, rankings, and filters over tables | Low to medium | Medium |
| **Adaptive RAG** | Mixed traffic (greetings, simple facts, complex analysis) | Saves cost on easy queries | Medium |
| **Corrective (CRAG) / Self-RAG** | High-stakes answers where ungrounded mistakes are costly | Medium to high | Medium to high |
| **Active RAG (FLARE)** | Long generated reports requiring mid-writing lookups | High | High |
| **Agentic RAG** | Multi-step tasks across documents, SQL, APIs, and web | Highest | High |
| **Multimodal RAG (ColPali)** | Scans, charts, diagrams, layout-heavy PDFs | High | High |
| **Long RAG** | Legal/technical clauses needing large connected passages | Higher token cost | Low to medium |
| **Cache-Augmented (CAG)** | Small (< ~200k tokens), stable, uniform-permission knowledge | Ultra-low after caching | Low |

## Sources

Updated from peer-reviewed papers on arXiv (Gao et al., Anthropic, Microsoft Research, Stanford/OSU) and vendor documentation (Anthropic, LangChain, LlamaIndex, Microsoft Azure AI Search), linked directly within each document.
