import math
import re
from collections import Counter

from app.models.document import Document

_TOKEN_RE = re.compile(r"[a-z0-9_]+")


def tokenize(text: str) -> list[str]:
    return _TOKEN_RE.findall(text.lower())


def bm25_rank(
    query: str,
    documents: list[Document],
    *,
    limit: int,
    k1: float = 1.5,
    b: float = 0.75,
) -> list[Document]:
    """Score and rank documents using Okapi BM25."""
    if not documents or limit <= 0:
        return []
    q_terms = tokenize(query)
    if not q_terms:
        return documents[:limit]

    tokenized_docs = [tokenize(f"{doc.title} {doc.content}") for doc in documents]
    n_docs = len(tokenized_docs)
    avgdl = sum(len(d) for d in tokenized_docs) / max(n_docs, 1)

    df: Counter[str] = Counter()
    for tokens in tokenized_docs:
        for term in set(tokens):
            df[term] += 1

    scored: list[tuple[float, int, Document]] = []
    for idx, (doc, tokens) in enumerate(zip(documents, tokenized_docs, strict=False)):
        if not tokens:
            continue
        tf = Counter(tokens)
        dl = len(tokens)
        score = 0.0
        for term in q_terms:
            freq = tf.get(term, 0)
            if freq == 0:
                continue
            doc_freq = df.get(term, 0)
            idf = math.log(1.0 + (n_docs - doc_freq + 0.5) / (doc_freq + 0.5))
            denom = freq + k1 * (1.0 - b + b * (dl / max(avgdl, 1.0)))
            score += idf * (freq * (k1 + 1.0)) / denom
        if score > 0:
            scored.append((score, idx, doc))

    scored.sort(key=lambda item: (-item[0], item[1]))
    return [doc for _, _, doc in scored[:limit]]


def reciprocal_rank_fusion(
    *ranked_lists: list[Document],
    k: int = 60,
    limit: int = 10,
) -> list[Document]:
    """Merge multiple ranked document lists via Reciprocal Rank Fusion (RRF)."""
    scores: dict[tuple[str, str, str], float] = {}
    docs_by_key: dict[tuple[str, str, str], Document] = {}

    for ranked in ranked_lists:
        for rank, doc in enumerate(ranked, 1):
            key = (doc.tenant, doc.source_id, doc.content)
            docs_by_key.setdefault(key, doc)
            scores[key] = scores.get(key, 0.0) + 1.0 / (k + rank)

    ordered_keys = sorted(scores, key=lambda key: -scores[key])
    return [docs_by_key[key] for key in ordered_keys[:limit]]
