"""A floor that starts from the land of its master.

``cut`` takes a square out of a world: its ground, its water, the pieces of roads and rivers that cross it and
everything that stands there. Brought back untouched, it fits where it came from.
"""

from __future__ import annotations

import base64
import copy
import math
from collections import Counter
from typing import Any

from app.engines.join import _clip, _described, _flow, _runs, field_of
from app.engines.landforms import refine
from app.engines.noise import clamp
from app.engines.seam import Place
from app.engines.terrain import Heightfield, covers, grid_for
from app.services.grass import cut_out


def cut(world: dict[str, Any], place: Place) -> dict[str, Any]:
    """The part of a world that lies on a floor's place, as a world of its own."""
    land = field_of(world)
    n, size = grid_for(place.size_m), place.size_m
    heights = [round(height, 2) for height in _sampled(land, land.heights, place, n)]
    masks = {name: [int(clamp(round(value), 0, 255)) for value in _sampled(land, mask, place, n)]
             for name, mask in land.masks.items()}
    half = size / 2

    def inside(x: float, z: float, room: float = 0.0) -> bool:
        px, pz = place.into(x, z)
        return max(abs(px), abs(pz)) <= half - room

    result = {key: copy.deepcopy(value) for key, value in world.items()
              if key in ("version", "generator", "theme", "source", "art", "lighting", "wind", "atmosphere",
                         "atmosphere_presets", "terrain_material", "swimming")}
    if grass := cut_out(world.get("grass"), place.into, half):
        result["grass"] = grass
    result["water"], bodies = _water(world, land, place, heights, n)
    level = result["water"]["level_m"]
    result["terrain"] = {
        **{key: value for key, value in world["terrain"].items() if key not in ("heights", "masks", "hydrology")},
        "size_m": size, "resolution": n, "heights": heights, "water_level_m": level,
        "min_height_m": min(heights), "max_height_m": max(heights),
        "relief_m": round(max(4.0, max(heights) - min(heights)), 1),
        "masks": {name: base64.b64encode(bytes(mask)).decode("ascii") for name, mask in masks.items()},
        "hydrology": {**((world["terrain"].get("hydrology")) or {}), "lake_count": len(bodies)},
    }
    objects = []
    for obj in world["objects"]:
        x, y, z = obj["position"]
        room = math.hypot(obj["size"][0], obj["size"][2]) / 2 if obj["kind"] == "building" else 1.0
        if inside(x, z, room):
            objects.append(_moved(obj, place))
    present = {obj["id"] for obj in objects}
    for obj in objects:
        rules = (obj.get("parts") or {}).get("rules") or []
        for rule in rules:
            rule["do"] = [act for act in rule["do"] if "object" not in act or act["object"] in present]
        if rules:
            obj["parts"]["rules"] = [rule for rule in rules if rule["do"]]
    result["objects"] = objects

    result["roads"] = []
    for road in world.get("roads") or []:
        points = [[*_on(place, p)] for p in road["points"]]
        for k, (first, last) in enumerate(_runs(points, lambda p: max(abs(p[0]), abs(p[2])) <= half)):
            result["roads"].append(road | {"id": road["id"] if k == 0 else f"{road['id']}_{k + 1}",
                                           "points": points[first:last + 1]})
    result["rivers"] = []
    for river in world.get("rivers") or []:
        flow = _flow(river, [[*_on(place, p)] for p in river["points"]], 0.0, "")
        result["rivers"] += [_described(piece) for piece in
                             _clip(flow, lambda p: max(abs(p[0]), abs(p[2])) <= half)]
    result["paths"] = [
        path | {"points": [_on(place, p) for p in path["points"]]} for path in world.get("paths") or []
        if all(inside(p[0], p[2]) for p in path["points"])]
    result["water_features"] = [
        copy.deepcopy(feature) | {"points": [_on(place, p) for p in feature["points"]]}
        for feature in world.get("water_features") or [] if all(inside(p[0], p[2]) for p in feature["points"])]
    names = {river["id"] for river in result["rivers"]}
    result["hidden_water_ids"] = [name for name in world.get("hidden_water_ids") or [] if name in names]
    landmark = world.get("landmark")
    if landmark and landmark.get("object_id") in present:
        by_id = {obj["id"]: obj for obj in objects}
        result["landmark"] = landmark | {"position": by_id[landmark["object_id"]]["position"]}
    result["stats"] = {**(world.get("stats") or {}), "object_count": len(objects),
                       "by_category": dict(Counter(obj["category"] for obj in objects)),
                       "requested_objects": len(objects), "truncated_objects": 0,
                       "terrain_triangles": (n - 1) ** 2 * 2, "terrain_resolution": n,
                       "river_count": len(result["rivers"]), "road_count": len(result["roads"]),
                       "river_length_m": round(sum(river["length_m"] for river in result["rivers"]), 1)}
    result |= {"stage_ms": {}, "total_ms": 0}
    return result


def _on(place: Place, point: list[float]) -> list[float]:
    x, z = place.into(point[0], point[2])
    return [round(x, 2), point[1], round(z, 2)]


def _moved(obj: dict[str, Any], place: Place) -> dict[str, Any]:
    moved = copy.deepcopy(obj)
    x, z = place.into(obj["position"][0], obj["position"][2])
    moved["position"] = [round(x, 3), obj["position"][1], round(z, 3)]
    if place.turn % 4:
        moved["rotation_y"] = round(math.remainder(obj.get("rotation_y", 0) - place.yaw, math.tau), 4)
    person = moved.get("person")
    if person and person.get("route"):
        person["route"] = [[round(value, 2) for value in place.into(*stop)] for stop in person["route"]]
    return moved


def _sampled(land: Heightfield, values: list[float], place: Place, n: int) -> list[float]:
    """A square of a grid on a grid of its own, through a smooth curve between the points."""
    cell, half = land.size_m / (land.resolution - 1), land.size_m / 2
    # A finer copy first, so that what lies between two points follows a curve and not a straight line.
    fine, times = land.resolution, 1
    while cell / times > place.size_m / (n - 1) and times < 4:
        times *= 2
    if times > 1:
        fine = (land.resolution - 1) * times + 1
        # Only the part around the place is needed.
        x0, z0, x1, z1 = place.rect
        first = [max(0, int((edge + half) / cell) - 3) for edge in (x0, z0)]
        last = [min(land.resolution - 1, int((edge + half) / cell) + 4) for edge in (x1, z1)]
        count = max(last[0] - first[0], last[1] - first[1]) + 1
        first = [min(start, land.resolution - count) for start in first]
        part = [float(values[(first[1] + iz) * land.resolution + first[0] + ix])
                for iz in range(count) for ix in range(count)]
        fine = (count - 1) * times + 1
        values = refine(part, count, fine)
        left, top, cell = first[0] * cell - half, first[1] * cell - half, cell / times
    else:
        left = top = -half
    out = []
    step, reach = place.size_m / (n - 1), place.size_m / 2
    for iz in range(n):
        for ix in range(n):
            x, z = place.out(ix * step - reach, iz * step - reach)
            u, v = clamp((x - left) / cell, 0, fine - 1.0001), clamp((z - top) / cell, 0, fine - 1.0001)
            k, m = int(u), int(v)
            u, v, at = u - k, v - m, m * fine + k
            upper = values[at] * (1 - u) + values[at + 1] * u
            out.append(upper * (1 - v) + (values[at + fine] * (1 - u) + values[at + fine + 1] * u) * v)
    return out


def _water(
    world: dict[str, Any], land: Heightfield, place: Place, heights: list[float], n: int
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """The sea and the lakes that reach into the place. What stays dry has none."""
    water = dict(world.get("water") or {})
    step, half = place.size_m / (n - 1), place.size_m / 2
    sea = land.water_visible and land.water_kind.startswith("sea")
    wet: dict[int, list[tuple[float, float, float]]] = {}
    lying = 0
    for i, height in enumerate(heights):
        x, z = i % n * step - half, i // n * step - half
        there = place.out(x, z)
        for k, body in enumerate(land.water_bodies):
            if height < body["level_m"] and covers(body, *there):
                wet.setdefault(k, []).append((body["level_m"] - height, x, z))
                break
        else:
            lying += sea and height < land.water_level_m
    bodies = []
    for k, spots in wet.items():
        if len(spots) < 12:
            continue
        body = land.water_bodies[k]
        # The middle of a lake has to lie in its water, or nobody finds it.
        cx, cz = sum(s[1] for s in spots) / len(spots), sum(s[2] for s in spots) / len(spots)
        deep = max(spots, key=lambda s: min(s[0], 4.0) * 12 - math.hypot(s[1] - cx, s[2] - cz))
        reach = max(math.hypot(s[1] - deep[1], s[2] - deep[2]) for s in spots)
        bodies.append({"kind": "lake", "level_m": body["level_m"], "center": [round(deep[1], 1), round(deep[2], 1)],
                       "radius_m": round(reach + step, 1)})
    sea = lying > n
    kind = "sea_and_lake" if sea and bodies else "sea" if sea else "lake" if bodies else "none"
    level = land.water_level_m if sea or not bodies else bodies[0]["level_m"]
    if kind == "none":
        # Below the lowest ground, so that nothing here counts as wet.
        level = min(land.water_level_m, min(heights) - 1.0)
    water |= {"visible": kind != "none", "kind": kind, "level_m": round(level, 2), "bodies": bodies}
    return water, bodies
