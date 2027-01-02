"""The clearing: a small place that is laid out by hand, and not AI output.

It holds little, so that everything in it can be finished to docs/QUALITY.md before a look
spreads to whole worlds. Every piece comes from the same commands that a chat edit uses, so
people can pick, change and export all of it.
"""

from __future__ import annotations

from typing import Any

from app.engines.blockout import build_preview, relit
from app.orchestrator.planner import build_plan, execute_plan
from app.orchestrator.validation import validate_blueprint
from app.schemas import EngineInfo, EnvironmentBlueprint
from app.services.scene_edits import AddObject, apply_object_commands, new_object

PROMPT = (
    "Create a small clearing in the early morning, with an old tree, a stone path through a meadow "
    "and a white cottage with a tiled roof."
)

BLUEPRINT: dict[str, Any] = {
    "name": "The Clearing",
    "summary": "A small place in morning light: an old tree, a stone path and a cottage.",
    "theme": "natural",
    "terrain": {"preset": "flat", "size_m": 100, "relief_m": 5, "water_coverage": 0, "roughness": 0.35, "seed": 41},
    "buildings": {"count": 0, "style": "residential", "min_height_m": 4, "max_height_m": 6, "footprint_m": 8},
    "roads": {"network": "none", "width_m": 4, "main_roads": 0, "sidewalks": False},
    "props": [],
    "vegetation": {"species": "broadleaf", "count": 0},
    "water": {"sea": False, "river": False, "lake": False},
    "lighting": {"time_of_day": "dawn", "weather": "clear", "fog": 0.25, "neon": False},
    "art_direction": {"palette": "cinematic", "accent_color": "#5c8a43", "secondary_color": "#6f9fb8"},
    "district_focus": "clearing",
    "key_landmarks": ["Old tree", "Cottage"],
    "assumptions": ["Laid out by hand and shipped with the studio, not AI-generated."],
}

# White plaster on a foot of stone, ivy, and tiles of baked clay.
COTTAGE = 18
# x, z, how wide and how high.
WOOD = [
    (14, -13, 7, 9), (7.5, -16.5, 8, 10.5), (-1, -19, 7.5, 9.5), (-13, -17, 8, 11), (20, -4, 7, 8.5), (18, 8, 6.5, 8),
    (-21, -6, 7.5, 10), (-20, 7, 6.5, 8.5), (24, -17, 8, 10), (-26, -18, 8, 10.5), (12.5, 13.5, 3.2, 4.2),
    (-14, 13, 3.4, 4.4),
]  # fmt: skip
# From the front of the place to the cottage's door.
PATH = [(6.5, 14.5), (4.4, 9.8), (1.6, 6.0), (-1.8, 2.8), (-4.6, 0.3), (-6.2, -1.6)]

# Where to look at it from, and at what: x, how high over the ground, z. scripts/capture_look.py draws each of them.
VIEWS: dict[str, tuple[tuple[float, float, float], tuple[float, float, float]]] = {
    "The whole place": ((9.5, 3.4, 20), (-1.5, 2.2, -3)),
    "The old tree": ((5.0, 1.6, -1.7), (3.5, 1.7, -3.2)),
    "The ground at your feet": ((2.2, 1.6, 3.4), (2.0, 0, 1.9)),
    "The path": ((6.9, 0.9, 15.6), (-0.4, 0.3, 4.2)),
    "The wall and the door": ((-4.4, 1.6, 0.8), (-7.1, 1.5, -3.4)),
    "Under the tree": ((8.6, 1.5, 3.2), (1.5, 2.6, -5)),
}


def _ground(terrain: dict[str, Any], x: float, z: float) -> float:
    side, size, heights = terrain["resolution"], terrain["size_m"], terrain["heights"]
    along, down = ((value / size + 0.5) * (side - 1) for value in (x, z))
    column, row = int(along), int(down)
    right, below = along - column, down - row
    near = heights[row * side + column] * (1 - right) + heights[row * side + column + 1] * right
    far = heights[(row + 1) * side + column] * (1 - right) + heights[(row + 1) * side + column + 1] * right
    return near * (1 - below) + far * below


def _things(terrain: dict[str, Any]) -> list[AddObject]:
    def put(kind: str, label: str, x: float, z: float, size: tuple[float, float, float], **looks: Any) -> AddObject:
        # A building stands on the lowest ground under it, so no corner hangs in the air.
        reach = (-0.4, 0.4) if kind == "building" else (0.0,)
        height = min(_ground(terrain, x + size[0] * dx, z + size[2] * dz) for dx in reach for dz in reach)
        place = (x, round(height, 3), z)
        return AddObject(type="add_object", kind=kind, label=label, position=place, size=size, **looks)

    greens = ("#6b8f3e", "#4f7a35", "#4f7a35")
    return [
        put("tree", "Old tree", 3.4, -3.2, (11.5, 12.5, 11.5), species="broadleaf", color="#567f38", rotation_y=0.6),
        put("building", "Cottage", -8.6, -5.8, (8.5, 6.0, 7.0), color="#e4d9c2", style="classic", floors=1,
            roof="gable", rotation_y=0.42),
        put("bench", "Bench", 0.2, -4.9, (1.8, 0.9, 0.7), color="#7d5a3c", rotation_y=0.35),
        *(put("tree", f"Tree {i + 1}", x, z, (wide, high, wide), species="broadleaf", color=greens[i % 3],
              rotation_y=i * 1.7 % 6.28) for i, (x, z, wide, high) in enumerate(WOOD)),
    ]


def _path(terrain: dict[str, Any]) -> dict[str, Any]:
    steps = [
        (ax + (bx - ax) * k / 4, az + (bz - az) * k / 4)
        for (ax, az), (bx, bz) in zip(PATH, PATH[1:], strict=False) for k in range(4)
    ]
    points = [[round(x, 2), round(_ground(terrain, x, z), 2), round(z, 2)] for x, z in [*steps, PATH[-1]]]
    return {"id": "path_001", "kind": "path", "width_m": 1.3, "points": points}


def _views(terrain: dict[str, Any]) -> list[dict[str, Any]]:
    def over(x: float, high: float, z: float) -> list[float]:
        return [x, round(_ground(terrain, x, z) + high, 2), z]

    return [{"name": name, "position": over(*eye), "target": over(*aim)} for name, (eye, aim) in VIEWS.items()]


def is_clearing(project: dict[str, Any]) -> bool:
    """Whether a world began as the clearing. Its plan knows nothing of what stands there, so it isn't made from it."""
    return ((project.get("engine") or {}).get("provider") == "bundled"
            and (project.get("blueprint") or {}).get("district_focus") == BLUEPRINT["district_focus"])


def clearing_as_it_began(base: dict[str, Any] | None, blueprint: EnvironmentBlueprint) -> dict[str, Any]:
    """The clearing before anyone changed it, in the light its plan asks for now. Copies that older
    versions opened didn't keep their beginning."""
    return relit(base or build_clearing()["preview"], EnvironmentBlueprint.model_validate(BLUEPRINT), blueprint)


def build_clearing() -> dict[str, Any]:
    blueprint = EnvironmentBlueprint.model_validate(BLUEPRINT)
    preview = build_preview(blueprint)
    preview["paths"] = [_path(preview["terrain"])]
    preview["views"] = _views(preview["terrain"])
    things = _things(preview["terrain"])
    preview, _, _ = apply_object_commands(blueprint, preview, things)
    # A thing's id decides its shape, so with ids of their own everybody opens the very same place.
    for i, (thing, command) in enumerate(zip(preview["objects"], things, strict=True), 1):
        thing.update(new_object(blueprint, command, [], object_id=f"clearing_{i:02d}"))
        if thing["label"] == "Cottage":
            thing["asset"]["params"]["seed"] = COTTAGE
    engine = EngineInfo(
        kind="heuristic",
        ai=False,
        name="Curated sample blueprint",
        provider="bundled",
        fallback_reason="This place ships with the app and was laid out by hand. It is not AI-generated.",
    )
    return {
        "name": blueprint.name,
        "prompt": PROMPT,
        "blueprint": blueprint.model_dump(),
        "plan": execute_plan(build_plan(blueprint), preview),
        "preview": preview,
        "validation": validate_blueprint(blueprint, ["Bundled demonstration blueprint."]).model_dump(),
        "engine": engine.model_dump(),
    }
