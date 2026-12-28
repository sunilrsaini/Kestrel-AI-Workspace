from app.models.document import Document
from app.repositories.base import DocumentRepository
from app.retrieval.reranker import BaseReranker
from app.schemas.answer import AnswerRequest
from app.schemas.context import InternalContext


class RetrievalService:
    def __init__(
        self,
        repository: DocumentRepository,
        top_k: int,
        *,
        reranker: BaseReranker | None = None,
        candidate_multiplier: int = 4,
    ) -> None:
        self._repository = repository
        self._top_k = top_k
        self._reranker = reranker
        self._candidate_multiplier = candidate_multiplier

    async def retrieve(
        self, query: str, request: AnswerRequest, context: InternalContext
    ) -> list[Document]:
        permitted = set(request.source_ids) & set(context.allowed_source_ids)
        if not permitted:
            return []
        fetch_limit = (
            max(self._top_k * self._candidate_multiplier, self._top_k)
            if self._reranker is not None
            else self._top_k
        )
        candidates = await self._repository.search(
            tenant=context.tenant,
            query=query,
            source_ids=permitted,
            document_ids=set(request.document_ids),
            limit=fetch_limit,
        )
        if self._reranker is not None and len(candidates) > 1:
            return await self._reranker.rerank(query, candidates, self._top_k)
        return candidates[: self._top_k]
