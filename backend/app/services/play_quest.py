"""Create a short local play objective for an existing scene object."""

import json
from typing import Any

from pydantic import BaseModel, Field

from app.llm.client import ModelError


class QuestText(BaseModel):
    title: str = Field(min_length=1, max_length=70)
    description: str = Field(min_length=1, max_length=220)


async def create_quest(obj: dict[str, Any], manager, configured: bool) -> dict[str, Any]:
    label = str(obj.get("label") or obj["id"])
    text = QuestText(title=f"Visit {label}"[:70], description=f"Explore {label} and interact with it to finish."[:220])
    source = "fallback"
    if configured:
        try:
            await manager.ensure_ready()
            result = await manager.complete([
                {"role": "system", "content": "Write a short exploration quest to visit the supplied scene object. "
                 "Return JSON with title and description. The player finishes by interacting with that object."},
                {"role": "user", "content": json.dumps({"label": label, "kind": obj.get("kind")})},
            ], max_tokens=180, response_schema=QuestText.model_json_schema())
            text = QuestText.model_validate_json(result["text"])
            source = "local AI"
        except (ModelError, ValueError, KeyError):
            pass
    return {**text.model_dump(), "targetId": obj["id"], "completed": False, "source": source}
