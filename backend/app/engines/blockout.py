"""Blueprint -> preview scene.

Real geometry data, generated from the validated blueprint: heightfield, road
ribbons, river, placed objects, props and vegetation, all deterministic for a
given seed. M3 replaces the massing volumes with detailed procedural asset
recipes (see assets.py); PBR materials are planned, not built yet.
"""

from __future__ import annotations

import base64
import math
from itertools import pairwise
import random
import time
from collections import Counter
from typing import Any, Callable

from app.engines.assets import ASSET_ENGINE, decorate_assets
from app.engines.terrain import Heightfield, build_terrain
from app.schemas import EnvironmentBlueprint

MAX_OBJECTS = 320

STYLE_PALETTE: dict[str, tuple[list[str], list[str]]] = {
    "futuristic": (["#2b3548", "#323d53", "#243043"], ["#4fd8ff", "#78e6ff", "#3fb9ff"]),
    "cyberpunk": (["#1b2130", "#242a3d", "#151a27"], ["#ff4fd8", "#4ff0ff", "#ffb84f"]),
    "industrial": (["#3a3733", "#453f38", "#2f2d2a"], ["#ffb347", "#e08a3c", "#d9d2c5"]),
    "modular": (["#3b4249", "#464e56", "#333a41"], ["#74e0b0", "#8fe3c0", "#e8e2d4"]),
    "residential": (["#464a52", "#51555d", "#3c4048"], ["#ffd166", "#ffe0a3", "#ff9f68"]),
    "brutalist": (["#5b6068", "#666b73", "#50555c"], ["#c9d6e8", "#aebdd0", "#e6edf5"]),
}

TREES: dict[str, tuple[float, float, str, str]] = {
    "pine": (4.5, 14.0, "#2f5d3a", "#203f2a"),
    "broadleaf": (7.0, 10.0, "#3f6b3b", "#2b4a2c"),
    "palm": (4.0, 11.0, "#4f7a3f", "#3a5c2e"),
    "dead": (4.0, 8.0, "#5a4a3a", "#3c3228"),
    "mixed": (5.5, 11.5, "#3a6138", "#274327"),
    "shrub": (2.2, 1.5, "#7d7a4a", "#65683f"),
}
# What a named mix is made of. Palms and pines don't share a climate.
WARM_THEMES = ("coastal",)
DRY_MIX = ("shrub", "shrub", "shrub", "dead")

PROP_DIMS: dict[str, tuple[float, float, float]] = {
    "vending_machine": (1.2, 2.0, 0.9),
    "neon_sign": (5.0, 2.4, 0.35),
    "billboard": (8.0, 4.0, 0.4),
    "bench": (2.2, 0.9, 0.7),
    "planter": (1.6, 1.0, 1.6),
    "crate": (1.2, 1.2, 1.2),
    "antenna": (0.6, 7.0, 0.6),
    "dumpster": (2.0, 1.4, 1.2),
    "vehicle": (2.2, 1.7, 4.8),
    "streetlight": (0.45, 8.0, 0.45),
}

PROP_PRIMITIVE = {
    "streetlight": "streetlight",
    "vehicle": "vehicle",
    "neon_sign": "sign",
    "billboard": "sign",
}


def _rng(seed: int, stage: str) -> random.Random:
    return random.Random(f"{seed}:{stage}")


def _mask_b64(values: list[int]) -> str:
    return base64.b64encode(bytes(values)).decode("ascii")


def _timer() -> Callable[[], int]:
    start = time.perf_counter()
    return lambda: int((time.perf_counter() - start) * 1000)


def _point_segment_distance(px: float, pz: float, ax: float, az: float, bx: float, bz: float) -> float:
    dx, dz = bx - ax, bz - az
    length_sq = dx * dx + dz * dz
    if length_sq == 0:
        return math.hypot(px - ax, pz - az)
    t = max(0.0, min(1.0, ((px - ax) * dx + (pz - az) * dz) / length_sq))
    return math.hypot(px - (ax + t * dx), pz - (az + t * dz))


def _near_road(x: float, z: float, roads: list[dict[str, Any]], margin: float) -> bool:
    for road in roads:
        pts = road["points"]
        limit = road["width_m"] / 2 + margin
        for a, b in pairwise(pts):
            if _point_segment_distance(x, z, a[0], a[2], b[0], b[2]) < limit:
                return True
    return False


def _deck_height(hf: Heightfield, x: float, z: float) -> float:
    """Where a road lies: on the ground, or on a bridge over a river."""
    clearance, level = hf.nearest_river(x, z)
    ground = hf.height_at(x, z)
    return max(ground, level + 1.2) if clearance < 1.0 else ground


def _road_runs(
    raw: list[tuple[float, float]],
    hf: Heightfield,
    road_id: str,
    label: str,
    width: float,
    max_runs: int = 4,
) -> list[dict[str, Any]]:
    runs: list[list[list[float]]] = []
    current: list[list[float]] = []
    for x, z in raw:
        if hf.is_land(x, z, 0.4, over_rivers=True):
            current.append([round(x, 2), round(_deck_height(hf, x, z) + 0.25, 2), round(z, 2)])
        else:
            if len(current) >= 2:
                runs.append(current)
            current = []
    if len(current) >= 2:
        runs.append(current)
    output = []
    for idx, pts in enumerate(runs[:max_runs]):
        if len(pts) < 2:
            continue
        output.append(
            {
                "id": f"{road_id}_{idx + 1}",
                "label": label if idx == 0 else f"{label} {chr(65 + idx)}",
                "width_m": width,
                "points": pts,
            }
        )
    return output


def _build_roads(bp: EnvironmentBlueprint, hf: Heightfield, rng: random.Random) -> list[dict[str, Any]]:
    spec = bp.roads
    if spec.network == "none" or spec.main_roads == 0:
        return []
    half = hf.size_m / 2
    roads: list[dict[str, Any]] = []
    steps = 40

    if spec.network == "grid":
        if spec.main_roads == 1:
            horizontal, vertical = 1, 0
        else:
            horizontal = max(1, spec.main_roads // 2)
            vertical = max(1, spec.main_roads - horizontal)
        for i in range(horizontal):
            v = (i + 1) / (horizontal + 1) + rng.uniform(-0.035, 0.035)
            raw = [
                (-half + (2 * half) * t / steps, (v - 0.5) * hf.size_m)
                for t in range(steps + 1)
            ]
            roads.extend(_road_runs(raw, hf, f"rd_h{i}", f"Arterial {i + 1}", spec.width_m))
        for i in range(vertical):
            u = (i + 1) / (vertical + 1) + rng.uniform(-0.035, 0.035)
            raw = [
                ((u - 0.5) * hf.size_m, -half + (2 * half) * t / steps)
                for t in range(steps + 1)
            ]
            roads.extend(_road_runs(raw, hf, f"rd_v{i}", f"Boulevard {i + 1}", spec.width_m * 1.1))
    elif spec.network == "radial":
        arms = max(1, spec.main_roads)
        for i in range(arms):
            angle = (i / arms) * math.tau + rng.uniform(-0.05, 0.05)
            raw = []
            for t in range(steps + 1):
                radius = half * 0.9 * (t / steps)
                raw.append((math.cos(angle) * radius, math.sin(angle) * radius))
            roads.extend(_road_runs(raw, hf, f"rd_r{i}", f"Radial {i + 1}", spec.width_m))
    else:  # organic / minimal
        count = max(1, spec.main_roads) if spec.network == "organic" else 1
        used_rows: list[float] = []
        for i in range(count):
            base_v = 0.3 + 0.4 * (i + 1) / (count + 1)
            phase = rng.uniform(0, math.tau)
            amp = rng.uniform(0.04, 0.11)

            def lay(
                v: float, phase: float = phase, amp: float = amp, index: int = i
            ) -> list[dict[str, Any]]:
                raw = [
                    (
                        -half + 2 * half * t / steps,
                        (v - 0.5 + amp * math.sin((t / steps) * 4.2 + phase)) * hf.size_m,
                    )
                    for t in range(steps + 1)
                ]
                return _road_runs(raw, hf, f"rd_o{index}", f"Trail {index + 1}", spec.width_m)

            runs = lay(base_v)
            if _land_share(runs, steps) < 0.4:
                # The default row crosses mostly water, as on a flooded valley floor, so every
                # road and the props that line it vanished (#55). Use the nearest drier row.
                base_v = _driest_row(base_v, used_rows, lay, steps)
                runs = lay(base_v)
            used_rows.append(base_v)
            roads.extend(runs)
    return roads


def _land_share(runs: list[dict[str, Any]], steps: int) -> float:
    return sum(len(run["points"]) for run in runs) / (steps + 1)


def _driest_row(default: float, used: list[float], lay: Any, steps: int) -> float:
    """The row nearest `default` whose trail is at least 60% land, or the driest one.

    Rows stay 0.08 apart from the trails already laid, and within the map's margins.
    """
    candidates = sorted(
        (round(0.12 + 0.02 * k, 2) for k in range(39)),
        key=lambda v: (abs(v - default), v),
    )
    best, best_share = default, -1.0
    for v in candidates:
        if any(abs(v - other) < 0.08 for other in used):
            continue
        value = _land_share(lay(v), steps)
        if value >= 0.6:
            return v
        if value > best_share:
            best, best_share = v, value
    return best


def _buildings(
    bp: EnvironmentBlueprint, hf: Heightfield, roads: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    spec = bp.buildings
    if spec.count <= 0:
        return []
    rng = _rng(bp.terrain.seed, "buildings")
    half = hf.size_m / 2
    placed: list[dict[str, Any]] = []
    bodies, accents = STYLE_PALETTE.get(spec.style, STYLE_PALETTE["futuristic"])
    nouns = {"futuristic": "Tower", "cyberpunk": "Block", "industrial": "Plant",
             "modular": "Module", "residential": "Residence", "brutalist": "Slab"}
    attempts = 0
    max_attempts = spec.count * 900 + 400
    relaxed = False
    relax_after = max(80, spec.count * 60)

    while len(placed) < spec.count and attempts < max_attempts:
        attempts += 1
        if not relaxed and attempts > relax_after:
            relaxed = True
        if relaxed:
            # Mountainous coasts can reject every buildable site. Widen the search
            # instead of silently returning fewer buildings than requested.
            x, z = rng.uniform(-half * 0.94, half * 0.94), rng.uniform(-half * 0.94, half * 0.94)
            water_margin = 0.4
            slope_limit = 0.95
            gap = 2.0
        else:
            if spec.district == "core":
                x, z = rng.gauss(0, half * 0.3), rng.gauss(0, half * 0.3)
                if max(abs(x), abs(z)) > half * 0.86:
                    continue
            else:
                if bp.theme == "coastal" and spec.district == "waterfront" and placed:
                    x = rng.gauss(placed[0]["position"][0], hf.size_m * 0.065)
                    z = rng.gauss(placed[0]["position"][2], hf.size_m * 0.065)
                    if max(abs(x), abs(z)) > half * 0.9:
                        continue
                else:
                    x, z = rng.uniform(-half * 0.9, half * 0.9), rng.uniform(-half * 0.9, half * 0.9)
                if spec.district == "waterfront" and hf.water_visible:
                    if hf.height_at(x, z) - hf.water_level_m > 16:
                        continue
            water_margin = 1.2
            slope_limit = 0.48
            gap = 5.0
        w = spec.footprint_m * rng.uniform(0.75, 1.35)
        d = (spec.footprint_depth_m or spec.footprint_m) * rng.uniform(0.72, 1.3)
        street_yaw = None
        if bp.theme in ("modern", "cyberpunk", "industrial") and bp.roads.network == "grid" and roads and not relaxed:
            road = rng.choice(roads)
            points = road["points"]
            index = max(0, min(len(points) - 2, int(rng.gauss(0.5, 0.17) * (len(points) - 1))))
            a, b = points[index], points[index + 1]
            t = rng.random()
            dx, dz = b[0] - a[0], b[2] - a[2]
            length = math.hypot(dx, dz) or 1
            side = rng.choice((-1, 1))
            nx, nz = -dz / length * side, dx / length * side
            offset = road["width_m"] / 2 + math.hypot(w, d) / 2 + rng.uniform(3, 8)
            x, z = a[0] + t * dx + nx * offset, a[2] + t * dz + nz * offset
            street_yaw = math.atan2(-nx, -nz)
        elif bp.theme == "coastal" and roads and not relaxed:
            nearest = (math.inf, 0.0, 0.0, 0.0)
            for road in roads:
                for a, b in pairwise(road["points"]):
                    dx, dz = b[0] - a[0], b[2] - a[2]
                    t = max(0, min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / max(0.001, dx*dx + dz*dz)))
                    rx, rz = a[0] + t * dx, a[2] + t * dz
                    vx, vz = rx - x, rz - z
                    distance = math.hypot(vx, vz)
                    if distance < nearest[0]:
                        nearest = (distance, rx, rz, road["width_m"])
            if nearest[0] < hf.size_m * 0.22:
                distance, rx, rz, road_width = nearest
                if distance > 0.01:
                    nx, nz = (x - rx) / distance, (z - rz) / distance
                    offset = road_width / 2 + math.hypot(w, d) / 2 + rng.uniform(2, 7)
                    x, z = rx + nx * offset, rz + nz * offset
                    street_yaw = math.atan2(-nx, -nz)
        if street_yaw is None:
            corners = [(x - w / 2, z - d / 2), (x + w / 2, z - d / 2),
                       (x - w / 2, z + d / 2), (x + w / 2, z + d / 2)]
        else:
            cos, sin = math.cos(street_yaw), math.sin(street_yaw)
            corners = [(x + u * cos + v * sin, z - u * sin + v * cos)
                       for u in (-w / 2, w / 2) for v in (-d / 2, d / 2)]
        if not all(hf.is_land(cx, cz, water_margin) for cx, cz in corners):
            continue
        ground = min(hf.height_at(cx, cz) for cx, cz in corners)
        if any(ground < lake["level_m"] and math.hypot(x - lake["center"][0], z - lake["center"][1])
               < lake["radius_m"] + math.hypot(w, d) / 2 for lake in hf.water_bodies):
            continue  # across the lake's bank, with its back lower than the water
        if hf.nearest_river(x, z)[0] < math.hypot(w, d) / 2 + water_margin:
            continue
        if hf.slope(x, z) > slope_limit:
            continue
        if _near_road(x, z, roads, max(w, d) / 2):
            continue
        if any(math.hypot(x - b["position"][0], z - b["position"][2]) <
               (w + b["size"][0]) / 2 + gap for b in placed):
            continue
        height = spec.min_height_m + (spec.max_height_m - spec.min_height_m) * (rng.random() ** 1.6)
        if rng.random() < 0.18:
            height = min(spec.max_height_m, height * 1.45)
        base_y = ground - 0.3
        steep = hf.slope(x, z) > 0.6
        index = len(placed) + 1
        placed.append(
            {
                "id": f"bld_{index:03d}",
                "label": f"{nouns.get(spec.style, 'Building')} {index:02d}",
                "kind": "building",
                "category": "Buildings",
                "position": [round(x, 2), round(base_y, 2), round(z, 2)],
                "size": [round(w, 2), round(height, 2), round(d, 2)],
                "rotation_y": round(street_yaw if street_yaw is not None else rng.uniform(-0.16, 0.16), 3),
                "color": bodies[len(placed) % len(bodies)],
                "accent": accents[len(placed) % len(accents)],
                "emissive": 0.85 if bp.lighting.neon else 0.22,
                "neon": bool(bp.lighting.neon),
                "steep_site": bool(steep),
                "detail": f"{max(1, round(height / 3.4))} floors · {round(w)}×{round(d)} m footprint"
                + (" · steep site, base extended" if steep else ""),
            }
        )
    return placed


def _road_samples(roads: list[dict[str, Any]], step: int = 3) -> list[dict[str, Any]]:
    samples = []
    for road in roads:
        pts = road["points"]
        for i in range(1, len(pts) - 1, step):
            a, b = pts[i - 1], pts[i + 1]
            dx, dz = b[0] - a[0], b[2] - a[2]
            length = math.hypot(dx, dz) or 1.0
            nx, nz = -dz / length, dx / length
            for side in (-1, 1):
                samples.append(
                    {
                        "x": pts[i][0] + nx * (road["width_m"] / 2 + 1.4) * side,
                        "z": pts[i][2] + nz * (road["width_m"] / 2 + 1.4) * side,
                        "y": pts[i][1],
                        "angle": math.atan2(dx, dz),
                    }
                )
    return samples


def _props(
    bp: EnvironmentBlueprint,
    hf: Heightfield,
    roads: list[dict[str, Any]],
    buildings: list[dict[str, Any]],
    budget: int,
) -> list[dict[str, Any]]:
    if not bp.props or budget <= 0:
        return []
    lights = [spot for spot in _road_samples(roads, step=4) if hf.is_land(spot["x"], spot["z"], 0.8)]
    objects: list[dict[str, Any]] = []
    palette = ["#d94f6a", "#4f8fd9", "#d9c14f", "#8f4fd9", "#4fd9b5", "#c7cdd6"]
    rng = _rng(bp.terrain.seed, "props")
    light_index = 0

    for spec in bp.props:
        for i in range(spec.count):
            if len(objects) >= budget:
                return objects
            kind = spec.kind
            if kind == "streetlight":
                if not lights:
                    break
                spot = lights[light_index % len(lights)]
                light_index += 1
                dims = PROP_DIMS[kind]
                objects.append(
                    {
                        "id": f"prop_{len(objects) + 1:03d}",
                        "label": f"Streetlight {i + 1:02d}",
                        "kind": "streetlight",
                        "category": "Props",
                        "position": [
                            round(spot["x"], 2),
                            round(hf.height_at(spot["x"], spot["z"]), 2),
                            round(spot["z"], 2),
                        ],
                        "size": [dims[0], dims[1], dims[2]],
                        "rotation_y": round(spot["angle"], 3),
                        "color": "#222a35",
                        "accent": "#9fe8ff" if bp.lighting.time_of_day == "night" else "#ffe2b0",
                        "emissive": 1.0 if bp.lighting.time_of_day in ("night", "dusk") else 0.15,
                        "detail": "8 m pole · emissive luminaire",
                    }
                )
                continue
            if kind == "vehicle":
                if not roads:
                    break
                for _ in range(20):
                    pts = rng.choice(roads)["points"]
                    idx = rng.randrange(1, len(pts))
                    a, b = pts[idx - 1], pts[idx]
                    t = rng.uniform(0.1, 0.9)
                    x = a[0] + (b[0] - a[0]) * t + rng.uniform(-1, 1)
                    z = a[2] + (b[2] - a[2]) * t + rng.uniform(-1, 1)
                    # A road by the shore can dip under water between two of its points.
                    if hf.is_land(x, z, 0.2, over_rivers=True):
                        break
                else:
                    continue
                dims = PROP_DIMS[kind]
                objects.append(
                    {
                        "id": f"prop_{len(objects) + 1:03d}",
                        "label": f"Vehicle {i + 1:02d}",
                        "kind": "vehicle",
                        "category": "Vehicles",
                        "position": [round(x, 2), round(_deck_height(hf, x, z) + 0.15, 2), round(z, 2)],
                        "size": [dims[0], dims[1], dims[2]],
                        "rotation_y": round(math.atan2(b[0] - a[0], b[2] - a[2]), 3),
                        "color": rng.choice(palette),
                        "accent": "#1b2230",
                        "emissive": 0.9 if bp.lighting.time_of_day == "night" else 0.1,
                        "detail": "Blockout vehicle · final model in M3",
                    }
                )
                continue

            dims = PROP_DIMS.get(kind, (1.5, 1.5, 1.5))
            x = z = 0.0
            anchor = None
            if buildings:
                anchor = rng.choice(buildings)
                angle = rng.uniform(0, math.tau)
                radius = max(anchor["size"][0], anchor["size"][2]) / 2 + rng.uniform(2.5, 9.0)
                x = anchor["position"][0] + math.cos(angle) * radius
                z = anchor["position"][2] + math.sin(angle) * radius
            else:
                half = hf.size_m / 2
                x, z = rng.uniform(-half * 0.85, half * 0.85), rng.uniform(-half * 0.85, half * 0.85)
            if not hf.is_land(x, z, 0.8):
                continue
            if _near_road(x, z, roads, 1.0):
                continue
            base_y = hf.height_at(x, z)
            if kind == "antenna" and anchor:
                base_y = anchor["position"][1] + anchor["size"][1]
            objects.append(
                {
                    "id": f"prop_{len(objects) + 1:03d}",
                    "label": f"{kind.replace('_', ' ').title()} {i + 1:02d}",
                    "kind": PROP_PRIMITIVE.get(kind, "prop"),
                    "prop_kind": kind,
                    "category": "Props",
                    "position": [round(x, 2), round(base_y, 2), round(z, 2)],
                    "size": [round(dims[0], 2), round(dims[1], 2), round(dims[2], 2)],
                    "rotation_y": round(rng.uniform(0, math.tau), 3),
                    "color": rng.choice(palette) if kind not in ("crate", "dumpster", "bench") else "#4b535e",
                    "accent": "#a8f0ff" if bp.lighting.neon else "#ffd9a1",
                    "emissive": 1.0 if kind in ("neon_sign", "billboard") else 0.1,
                    "detail": "Blockout prop · detailed asset in M3",
                }
            )
    return objects


def _vegetation(
    bp: EnvironmentBlueprint,
    hf: Heightfield,
    roads: list[dict[str, Any]],
    buildings: list[dict[str, Any]],
    budget: int,
) -> list[dict[str, Any]]:
    spec = bp.vegetation
    if spec.count <= 0 or budget <= 0:
        return []
    rng = _rng(bp.terrain.seed, "vegetation")
    half = hf.size_m / 2
    objects: list[dict[str, Any]] = []
    clusters = [(rng.uniform(-half * 0.6, half * 0.6), rng.uniform(-half * 0.6, half * 0.6)) for _ in range(3)]
    mix = {
        "mixed": ("palm", "broadleaf") if bp.theme in WARM_THEMES else ("broadleaf", "broadleaf", "pine"),
        "dry": DRY_MIX,
    }.get(spec.species, (spec.species,))
    attempts = 0
    max_attempts = spec.count * 30 + 200

    while len(objects) < spec.count and len(objects) < budget and attempts < max_attempts:
        attempts += 1
        if bp.theme == "coastal" and buildings and rng.random() < 0.72:
            building = rng.choice(buildings)
            angle = rng.uniform(0, math.tau)
            radius = max(building["size"][0], building["size"][2]) / 2 + rng.uniform(5, 22)
            x = building["position"][0] + math.cos(angle) * radius
            z = building["position"][2] + math.sin(angle) * radius
        elif rng.random() < 0.6:
            cx, cz = rng.choice(clusters)
            x = rng.gauss(cx, half * 0.13)
            z = rng.gauss(cz, half * 0.13)
        else:
            x = rng.uniform(-half * 0.94, half * 0.94)
            z = rng.uniform(-half * 0.94, half * 0.94)
        if max(abs(x), abs(z)) > half * 0.97:
            continue
        if not hf.is_land(x, z, 1.6) or hf.slope(x, z) > 0.85:
            continue
        if bp.terrain.snow != "covered" and hf.mask_at("snow", x, z) > 127:
            continue  # above the tree line
        if _near_road(x, z, roads, 2.5):
            continue
        if any(math.hypot(x - b["position"][0], z - b["position"][2]) <
               max(b["size"][0], b["size"][2]) / 2 + 4.5 for b in buildings):
            continue
        species = rng.choice(mix)
        base_w, base_h, green, dark = TREES[species]
        scale = rng.uniform(0.7, 1.25)
        objects.append(
            {
                "id": f"tree_{len(objects) + 1:03d}",
                "label": f"{species.title()} {len(objects) + 1:03d}",
                "kind": "tree",
                "species": species,
                "category": "Vegetation",
                "position": [round(x, 2), round(hf.height_at(x, z) - 0.2, 2), round(z, 2)],
                "size": [round(base_w * scale, 2), round(base_h * scale, 2), round(base_w * scale, 2)],
                "rotation_y": round(rng.uniform(0, math.tau), 3),
                "color": green if rng.random() < 0.7 else dark,
                "accent": "#26331f",
                "emissive": 0.0,
                "detail": f"{species} procedural tree",
            }
        )
    return objects


def _lighting(bp: EnvironmentBlueprint) -> dict[str, Any]:
    tod = bp.lighting.time_of_day
    presets = {
        "day": {"sky_top": "#5d8fca", "sky_horizon": "#c7dcef", "fog_color": "#b9cfe6",
                "sun": "#fff2d8", "sun_intensity": 2.8, "ambient": "#cfe0f5", "ambient_intensity": 0.85,
                "direction": [0.45, 0.78, 0.35], "exposure": 1.0},
        "dusk": {"sky_top": "#2e2c4f", "sky_horizon": "#e09a6a", "fog_color": "#7a6474",
                 "sun": "#ffd3ad", "sun_intensity": 2.0, "ambient": "#9aa6cf", "ambient_intensity": 1.0,
                 "direction": [0.8, 0.22, 0.25], "exposure": 1.14},
        "night": {"sky_top": "#0a1830", "sky_horizon": "#24405c", "fog_color": "#14283c",
                  "sun": "#9cc0ff", "sun_intensity": 1.8, "ambient": "#4d6a8c", "ambient_intensity": 1.35,
                  "direction": [-0.35, 0.55, -0.4], "exposure": 1.35},
        "dawn": {"sky_top": "#3b466c", "sky_horizon": "#e7a79e", "fog_color": "#b79aa2",
                 "sun": "#ffd0ae", "sun_intensity": 2.4, "ambient": "#9aa6c9", "ambient_intensity": 1.0,
                 "direction": [-0.55, 0.35, 0.4], "exposure": 1.2},
    }
    preset = dict(presets.get(tod, presets["day"]))
    weather = bp.lighting.weather
    if weather in ("overcast", "foggy", "rain"):
        preset["sky_top"] = "#6f7c8c" if tod == "day" else "#2a3446" if tod == "dawn" else "#1a2433"
        preset["sky_horizon"] = "#aab6c4" if tod == "day" else "#c9a9a8" if tod == "dawn" else "#2b3a4d"
        preset["sun_intensity"] *= 0.7
        preset["ambient_intensity"] = max(preset["ambient_intensity"], 0.9)
        preset["fog_color"] = "#9aa3b0" if tod in ("day", "dawn") else "#2b3a4d"
    fog = max(float(bp.lighting.fog), 0.55 if weather == "foggy" else 0.3 if weather == "rain" else 0.0)
    preset.update(
        {
            "time_of_day": tod,
            "weather": weather,
            "fog_density": round(fog, 3),
            "neon": bool(bp.lighting.neon),
            "rain": weather == "rain",
        }
    )
    return preset


def build_preview(bp: EnvironmentBlueprint, resolution: int | None = None) -> dict[str, Any]:
    total_start = time.perf_counter()
    stage_ms: dict[str, int] = {}

    tick = _timer()
    hf = build_terrain(bp.terrain, bp.water, resolution=resolution)
    stage_ms["terrain"] = hf.stage_ms.get("terrain", tick())
    stage_ms["erosion"] = hf.stage_ms.get("erosion", 0)
    stage_ms["hydrology"] = hf.stage_ms.get("hydrology", 0)
    stage_ms["analysis"] = hf.stage_ms.get("analysis", 0)
    rivers = hf.rivers

    rng_roads = _rng(bp.terrain.seed, "roads")
    tick = _timer()
    roads = _build_roads(bp, hf, rng_roads)
    stage_ms["roads"] = tick()

    tick = _timer()
    buildings = _buildings(bp, hf, roads)
    stage_ms["buildings"] = tick()

    budget = MAX_OBJECTS - len(buildings)
    tick = _timer()
    props = _props(bp, hf, roads, buildings, budget)
    stage_ms["props"] = tick()

    tick = _timer()
    trees = _vegetation(bp, hf, roads, buildings, budget - len(props))
    stage_ms["vegetation"] = tick()

    tick = _timer()
    lighting = _lighting(bp)
    stage_ms["lighting"] = tick()

    objects = buildings + trees + props
    tick = _timer()
    assets = decorate_assets(bp, objects)
    stage_ms["assets"] = tick()

    requested = (
        bp.buildings.count
        + sum(p.count for p in bp.props)
        + bp.vegetation.count
    )
    truncated = max(0, requested - len(objects))
    counts = Counter(o["category"] for o in objects)
    preview = {
        "version": 3,
        "generator": "terrain-v2 + assets-v1",
        "theme": bp.theme,
        "source": {"name": bp.name, "seed": bp.terrain.seed, "milestone": "M3 procedural assets"},
        "art": {
            "palette": bp.art_direction.palette,
            "accent": bp.art_direction.accent_color,
            "secondary": bp.art_direction.secondary_color,
        },
        "terrain": {
            "engine": "p2w-terrain-v2",
            "size_m": hf.size_m,
            "resolution": hf.resolution,
            "heights": hf.heights,
            "water_level_m": round(hf.water_level_m, 2),
            "relief_m": bp.terrain.relief_m,
            "preset": bp.terrain.preset,
            "seed": bp.terrain.seed,
            "min_height_m": hf.min_height_m,
            "max_height_m": hf.max_height_m,
            "mask_encoding": "u8-base64",
            "masks": {name: _mask_b64(values) for name, values in hf.masks.items()},
            "erosion": hf.erosion,
            "hydrology": hf.hydrology,
        },
        "water": {
            "visible": hf.water_visible,
            "level_m": round(hf.water_level_m, 2),
            "kind": hf.water_kind,
            "coverage": bp.terrain.water_coverage,
            "bodies": hf.water_bodies,
        },
        "roads": roads,
        "rivers": rivers,
        "objects": objects,
        "lighting": lighting,
        "stats": {
            "object_count": len(objects),
            "by_category": dict(counts),
            "requested_objects": requested,
            "truncated_objects": truncated,
            "object_budget": MAX_OBJECTS,
            "terrain_triangles": (hf.resolution - 1) ** 2 * 2,
            "asset_engine": ASSET_ENGINE,
            "asset_triangles": assets["triangles"],
            "asset_archetypes": assets["archetypes"],
            "asset_unique_meshes": assets["unique_meshes"],
            "asset_categories": assets["categories"],
            "terrain_engine": "p2w-terrain-v2",
            "terrain_resolution": hf.resolution,
            "erosion_ms": hf.erosion.get("duration_ms", 0),
            "river_count": len(rivers),
            "river_length_m": round(sum(r.get("length_m", 0) for r in rivers), 1),
            "road_count": len(roads),
            "seed": bp.terrain.seed,
        },
        "assets": assets,
        "stage_ms": {**stage_ms, "assemble": 0},
        "total_ms": 0,
    }
    preview["stage_ms"]["assemble"] = tick()
    preview["total_ms"] = int((time.perf_counter() - total_start) * 1000)
    return preview
