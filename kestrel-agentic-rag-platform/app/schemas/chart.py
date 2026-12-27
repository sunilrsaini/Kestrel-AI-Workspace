from typing import Literal

from pydantic import BaseModel

ChartType = Literal["bar", "line", "pie", "table"]


class ChartSpec(BaseModel):
    """Chart data for the frontend to draw."""

    type: ChartType
    title: str
    x: str
    y: list[str]
    columns: list[str]
    rows: list[list]
