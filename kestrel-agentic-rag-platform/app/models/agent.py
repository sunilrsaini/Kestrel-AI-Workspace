from dataclasses import dataclass, field

from app.schemas.answer import AnswerRequest
from app.schemas.chart import ChartSpec
from app.schemas.context import InternalContext


@dataclass(frozen=True, slots=True)
class Evidence:
    id: str
    source_id: str
    title: str
    content: str


@dataclass(frozen=True, slots=True)
class Table:
    source_id: str
    title: str
    columns: list[str]
    rows: list[list]


@dataclass(slots=True)
class AgentResult:
    evidence: list[Evidence] = field(default_factory=list)
    tables: list[Table] = field(default_factory=list)
    charts: list[ChartSpec] = field(default_factory=list)


@dataclass(slots=True)
class AgentState:
    """What one run knows so far. Agents read it and return an AgentResult."""

    request: AnswerRequest
    context: InternalContext
    query: str
    evidence: list[Evidence] = field(default_factory=list)
    tables: list[Table] = field(default_factory=list)

    @property
    def permitted_sources(self) -> set[str]:
        return set(self.request.source_ids) & set(self.context.allowed_source_ids)

    def add(self, result: AgentResult) -> None:
        self.evidence.extend(result.evidence)
        self.tables.extend(result.tables)
