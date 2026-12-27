from app.models.document import Document
from app.repositories.base import DocumentRepository
from app.schemas.answer import AnswerRequest
from app.schemas.context import InternalContext


class RetrievalService:
    def __init__(self, repository: DocumentRepository, top_k: int) -> None:
        self._repository = repository
        self._top_k = top_k

    async def retrieve(
        self, query: str, request: AnswerRequest, context: InternalContext
    ) -> list[Document]:
        permitted = set(request.source_ids) & set(context.allowed_source_ids)
        if not permitted:
            return []
        return await self._repository.search(
            tenant=context.tenant,
            query=query,
            source_ids=permitted,
            document_ids=set(request.document_ids),
            limit=self._top_k,
        )
