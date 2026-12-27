# Adaptive and self-correcting RAG

Standard RAG executes the same fixed retrieval pipeline for every prompt—even for `"Hi, what can you do?"` or when the retrieved chunks are completely off-topic. **Adaptive** and **self-correcting** architectures add decision gates before, after, and during generation so the system spends compute only when needed and catches bad retrieval before it becomes a hallucination.

## Comparison at a glance

| Type | What it decides | When it acts | Key trade-off |
| --- | --- | --- | --- |
| **Adaptive RAG** | *How much* retrieval to run (none, single-step, multi-step) | **Before** retrieval | Saves cost/latency on easy queries; misrouting can under-retrieve |
| **Corrective RAG (CRAG)** | *Whether* retrieved chunks are good enough or need fallback | **After** retrieval | Cuts hallucinations from noisy indexes; adds a grading step |
| **Self-RAG** | Whether to retrieve and whether each claim is supported/useful | **Throughout** generation | Highest factual rigor; original method needs a fine-tuned model |
| **Active RAG (FLARE)** | *When* mid-generation uncertainty requires a fresh lookup | **During** generation | Great for long reports; high latency and needs token probabilities |

---

## 1. Adaptive RAG

Introduced by [Jeong et al., 2024](https://arxiv.org/abs/2403.14403), Adaptive RAG places a lightweight **query complexity classifier** in front of the pipeline to route each request to the cheapest strategy that can answer it reliably.

- **How we use it:**
  1. Classify the incoming query into tiers:
     - **No retrieval:** Greetings, formatting requests, or pure reasoning over user-provided text.
     - **Single-shot retrieval:** Direct factual questions answered by one hybrid search + rerank pass.
     - **Multi-step / Agentic retrieval:** Multi-hop, comparative, or cross-source questions routed to an iterative or agentic workflow.
  2. Execute only the selected tier.
- **Scenarios to use:**
  - Public or enterprise assistants with **mixed traffic** (e.g., 40% simple FAQs/chit-chat, 40% standard doc lookups, 20% complex investigations).
  - Multi-service platforms (such as routing simple queries to a fast Normal RAG service and complex ones to an Agentic RAG service).
- **Why we use it:** Cuts average latency and token spend dramatically without degrading accuracy on hard questions.

---

## 2. Corrective RAG (CRAG)

[Corrective RAG (Yan et al., 2024)](https://arxiv.org/abs/2401.15884) adds a **retrieval evaluator** between retrieval and generation so irrelevant chunks never reach the generator unchallenged.

```mermaid
flowchart LR
    Q[Query] --> R[Retrieve] --> E{Evaluator:<br/>Correct / Ambiguous / Incorrect}
    E -->|Correct| F[Knowledge Refinement / Filter] --> G[Generate]
    E -->|Ambiguous| B[Filter + Fallback Search] --> G
    E -->|Incorrect| W[Rewrite Query / Fallback Web Search / Abstain] --> G
```

- **How we use it:**
  1. Retrieve candidate chunks from the internal index.
  2. Score each chunk's relevance with a lightweight evaluator (NLI model, cross-encoder threshold, or fast LLM grader) into **Correct**, **Ambiguous**, or **Incorrect**.
  3. If **Correct**, strip irrelevant sentences (knowledge refinement) and generate.
  4. If **Incorrect** or **Ambiguous**, discard bad chunks and trigger a fallback: rewrite the query, search an external/web source (if policy permits), or **abstain** with *"No supporting source found."*
- **Scenarios to use:**
  - Incomplete or noisy internal knowledge bases where vector search often returns tangentially related junk.
  - Regulated or customer-facing systems where an ungrounded answer is worse than saying *"I don't know."*
- **Why we use it:** Prevents "garbage in, garbage out" hallucinations. **Watch out:** If company policy forbids sending internal queries to external web search, configure the `Incorrect` branch to rewrite internally once and then abstain cleanly.

---

## 3. Self-RAG

[Self-RAG (Asai et al., 2023)](https://arxiv.org/abs/2310.11511) trains a language model to emit special **reflection tokens** (`[Retrieve]`, `[IsREL]`, `[IsSUP]`, `[IsUSE]`) inline during generation, allowing it to decide on demand whether to retrieve, critique passage relevance, verify whether its draft is supported by evidence, and score overall usefulness.

- **How we use it:**
  - *True Self-RAG:* Host or fine-tune a model trained with reflection tokens (e.g., Self-RAG Llama variants) and use beam/segment scoring over the reflection probabilities.
  - *Prompted imitation (lighter alternative):* In hosted APIs without reflection tokens, implement a structured **self-critique loop** (generate → check every claim against citations → regenerate or abstain if unsupported). Note that this is a prompted approximation, not the trained Self-RAG mechanism.
- **Scenarios to use:** High-stakes healthcare, legal, or compliance synthesis where every sentence must be strictly grounded and auditable.
- **Why we use it (and when to avoid):** Maximizes faithfulness and citation precision; avoid when latency/cost budgets are tight or when you cannot host a fine-tuned model (use CRAG + faithfulness checks instead).

---

## 4. Active RAG (FLARE)

**FLARE** (*Forward-Looking Active Retrieval Augmented Generation*, [Jiang et al., 2023](https://arxiv.org/abs/2305.06983)) retrieves **during** generation rather than only before it.

- **How we use it:**
  1. Let the model generate a tentative next sentence or segment.
  2. Inspect token log-probabilities (confidence). If any token in the upcoming segment falls below a confidence threshold, pause generation.
  3. Turn the low-confidence segment into a search query (masking uncertain spans or asking a question about them), retrieve fresh evidence, and regenerate the segment grounded in that evidence.
- **Scenarios to use:** Long-form report writing, research memos, or multi-paragraph biographies where it is impossible to know every fact needed before writing starts.
- **Why we use it (and when to avoid):** Keeps long generations factually anchored sentence-by-sentence. **Avoid** for short Q&A, strict low-latency APIs, or hosted models that do not expose token log-probabilities.
