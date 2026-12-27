"""A first filter for generated SQL. The read-only database account is the real protection."""

import re

_FORBIDDEN = re.compile(
    r"\b(insert|update|delete|merge|drop|alter|create|truncate|grant|revoke|copy|call|execute|into)\b",
    re.IGNORECASE,
)


def is_read_only(sql: str) -> bool:
    statement = sql.strip().removesuffix(";").strip()
    if not statement or any(mark in statement for mark in (";", "--", "/*")):
        return False
    return statement.split()[0].lower() in {"select", "with"} and not _FORBIDDEN.search(statement)
