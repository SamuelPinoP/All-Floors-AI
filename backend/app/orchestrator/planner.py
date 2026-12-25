"""Registered operations and deterministic task planning.

The AI describes an environment. It never chooses arbitrary code paths. This
module turns a validated blueprint into the fixed set of operations the engines
can execute, with explicit dependencies and honest implementation status.
"""

from __future__ import annotations

from typing import Any

from app.engines.blockout import object_budget
from app.engines.assets import ASSET_ARCHETYPES
from app.schemas import EnvironmentBlueprint

# name -> (title, subsystem, milestone, implemented)
OPERATIONS: dict[str, tuple[str, str, str, bool]] = {
    "terrain.heightfield": ("Generate base heightfield", "Terrain Engine", "M2", True),
    "terrain.hydrology": ("Route flow, rivers and water bodies", "Terrain Engine", "M2", True),
    "roads.network": ("Lay out road network", "Assembly Engine", "M0 preview · M2 terrain", True),
    "assets.buildings": ("Generate building massing", "Asset Engine", "M0 preview · M3 engine", True),
    "props.scatter": ("Place street props and vehicles", "Assembly Engine", "M0 preview · M3 engine", True),
    "vegetation.scatter": ("Scatter vegetation", "Assembly Engine", "M0 preview · M3 engine", True),
    "people.settle": ("Place people", "Assembly Engine", "M6", True),
    "lighting.setup": ("Configure lighting and atmosphere", "Export & Preview", "M0/M1", True),
    "preview.assemble": ("Assemble preview scene graph", "Export & Preview", "M2", True),
    "terrain.erosion": ("Hydraulic + thermal erosion pass", "Terrain Engine", "M2", True),
    "assets.detailed_mesh": ("Generate detailed asset meshes", "Asset Engine", "M3", True),
    "materials.pbr": ("Assign PBR materials and UVs", "Asset Engine", "Planned", False),
}

STAGE_BY_OP = {
    "terrain.heightfield": "terrain",
    "terrain.hydrology": "hydrology",
    "terrain.erosion": "erosion",
    "roads.network": "roads",
    "assets.buildings": "buildings",
    "props.scatter": "props",
    "vegetation.scatter": "vegetation",
    "people.settle": "people",
    "lighting.setup": "lighting",
    "assets.detailed_mesh": "assets",
    "preview.assemble": "assemble",
}


def _water_text(bp: EnvironmentBlueprint) -> str:
    parts = [name for name, on in (("sea", bp.water.sea), ("river", bp.water.river), ("lake", bp.water.lake)) if on]
    return " + ".join(parts) if parts else "dry terrain"


def _params(op: str, bp: EnvironmentBlueprint) -> str:
    t = bp.terrain
    if op == "terrain.heightfield":
        return (
            f"{t.size_m:.0f} m · {t.preset.replace('_', ' ')} · {t.relief_m:.0f} m relief "
            f"· gradient fBm · seed {t.seed}"
        )
    if op == "terrain.hydrology":
        return f"{_water_text(bp)} · D8 flow · {t.water_coverage * bp.terrain.size_m:.0f} m coverage hint"
    if op == "terrain.erosion":
        return f"hydraulic droplets + thermal talus · {t.preset.replace('_', ' ')} · seed {t.seed}"
    if op == "roads.network":
        if bp.roads.network == "none":
            return "no roads requested"
        return f"{bp.roads.network} · {bp.roads.main_roads} main roads · {bp.roads.width_m:.0f} m wide"
    if op == "assets.buildings":
        if bp.buildings.count == 0:
            return "no buildings requested"
        footprint = (
            f"{bp.buildings.footprint_m:.0f} × {bp.buildings.footprint_depth_m:.0f} m footprints"
            if bp.buildings.footprint_depth_m is not None
            else f"{bp.buildings.footprint_m:.0f} m footprints"
        )
        return (
            f"{bp.buildings.count} × {bp.buildings.style} · "
            f"{bp.buildings.min_height_m:.0f}–{bp.buildings.max_height_m:.0f} m · "
            f"{footprint} · {bp.buildings.district}"
        )
    if op == "props.scatter":
        if not bp.props:
            return "no props requested"
        return f"{sum(p.count for p in bp.props)} objects · " + ", ".join(
            f"{p.kind.replace('_', ' ')} ×{p.count}" for p in bp.props
        )
    if op == "vegetation.scatter":
        return f"{bp.vegetation.count} × {bp.vegetation.species}"
    if op == "people.settle":
        return f"{bp.people.count} people" if bp.people.count else "nobody lives here"
    if op == "lighting.setup":
        return f"{bp.lighting.time_of_day} · {bp.lighting.weather} · fog {bp.lighting.fog:.2f}"
    if op == "preview.assemble":
        total = bp.buildings.count + sum(p.count for p in bp.props) + bp.vegetation.count + bp.people.count
        return f"scene graph · {min(total, object_budget(bp.terrain.size_m))} of {total} objects in preview budget"
    if op == "assets.detailed_mesh":
        total = bp.buildings.count + sum(p.count for p in bp.props) + bp.vegetation.count
        return (
            f"{min(total, object_budget(bp.terrain.size_m))} objects · {len(ASSET_ARCHETYPES)} archetypes · "
            f"{bp.buildings.style} buildings · {bp.vegetation.species} vegetation · "
            f"{bp.art_direction.palette} palette"
        )
    if op == "materials.pbr":
        return "waiting for the planned material pipeline"
    return ""


def build_plan(bp: EnvironmentBlueprint) -> dict[str, Any]:
    specs = [
        ("t01", "terrain.heightfield", [], "Gradient-noise heightfield shaped from preset, relief and seed."),
        ("t09", "terrain.erosion", ["t01"], "Hydraulic droplets and thermal talus move real material."),
        (
            "t02",
            "terrain.hydrology",
            ["t01", "t09"],
            "Flow routing, river channels and lake surfaces derived from the terrain.",
        ),
        ("t03", "roads.network", ["t01"], "Road splines clipped to land."),
        ("t04", "assets.buildings", ["t01", "t03"], "Buildings placed on buildable land, kept off roads."),
        ("t05", "props.scatter", ["t03", "t04"], "Streetlights follow roads; signs and props anchor to buildings."),
        ("t06", "vegetation.scatter", ["t01", "t04"], "Trees avoid water, roads and building footprints."),
        ("t12", "people.settle", ["t03", "t04", "t06"], "People stand by doors, streets and greens."),
        (
            "t10",
            "assets.detailed_mesh",
            ["t04", "t05", "t06"],
            "Parametric buildings, vegetation and props with per-object export.",
        ),
        ("t07", "lighting.setup", [], "Sun, sky, fog and neon accents."),
        (
            "t08",
            "preview.assemble",
            ["t02", "t05", "t06", "t07", "t10", "t12"],
            "Detailed procedural assets assembled into the scene graph.",
        ),
        ("t11", "materials.pbr", ["t10"], "Reserved interface; PBR materials are planned."),
    ]
    tasks = []
    for task_id, op, deps, detail in specs:
        title, subsystem, milestone, implemented = OPERATIONS[op]
        tasks.append(
            {
                "id": task_id,
                "op": op,
                "title": title,
                "subsystem": subsystem,
                "status": "planned" if implemented else "deferred",
                "depends_on": deps,
                "params": _params(op, bp),
                "milestone": milestone,
                "implemented": implemented,
                "duration_ms": None,
                "detail": detail if implemented else f"{detail} Target: {milestone}.",
            }
        )
    implemented = sum(1 for t in tasks if t["implemented"])
    return {
        "seed": bp.terrain.seed,
        "tasks": tasks,
        "summary": {
            "tasks": len(tasks),
            "implemented": implemented,
            "deferred": len(tasks) - implemented,
            "requested_objects": (
                bp.buildings.count + sum(p.count for p in bp.props) + bp.vegetation.count + bp.people.count
            ),
            "preview_budget": object_budget(bp.terrain.size_m),
        },
    }


def execute_plan(plan: dict[str, Any], preview: dict[str, Any]) -> dict[str, Any]:
    """Attach measured stage durations. Only implemented operations become 'done'."""
    stage_ms = preview.get("stage_ms", {})
    for task in plan["tasks"]:
        if not task.get("implemented"):
            task["status"] = "deferred"
            continue
        stage = STAGE_BY_OP.get(task["op"])
        if stage is None or stage not in stage_ms:
            task["status"] = "failed"
            task["detail"] = "Engine stage did not report a result."
            continue
        task["status"] = "done"
        task["duration_ms"] = int(stage_ms[stage])
    plan["summary"]["executed"] = sum(1 for t in plan["tasks"] if t["status"] == "done")
    plan["summary"]["deferred"] = sum(1 for t in plan["tasks"] if t["status"] == "deferred")
    return plan
