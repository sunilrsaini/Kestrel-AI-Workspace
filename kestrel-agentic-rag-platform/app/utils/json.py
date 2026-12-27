import json


def parse_json(text: str):
    """Parse model output, allowing a Markdown code fence. Raises ValueError."""
    cleaned = text.strip().removeprefix("```json").removeprefix("```").removesuffix("```")
    return json.loads(cleaned.strip())
