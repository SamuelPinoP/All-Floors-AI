"""The clearing (#479): first layout. Run from the repository with its .venv; writes previews/clearing.json."""
import json, math, sys
sys.path.insert(0, "/work/b156/backend")
from app.engines.blockout import build_preview
from app.schemas import EnvironmentBlueprint
from app.services.scene_edits import AddObject, SceneEditBatch, apply_object_commands, normalize_edit_units
B = EnvironmentBlueprint.model_validate({
    "name": "The Clearing", "summary": "A small place in morning light: an old tree, a path and the corner of a cottage.", "theme": "natural",
    "terrain": {"preset": "flat", "size_m": 100, "relief_m": 5, "water_coverage": 0, "roughness": 0.35, "seed": 41, "snow": "none"},
    "buildings": {"count": 0, "style": "residential", "min_height_m": 4, "max_height_m": 6, "footprint_m": 8, "district": "core"},
    "roads": {"network": "none", "width_m": 4, "main_roads": 0, "sidewalks": False}, "props": [],
    "vegetation": {"species": "broadleaf", "count": 0}, "water": {"sea": False, "river": False, "river_count": 1, "lake": False},
    "lighting": {"time_of_day": "dawn", "weather": "clear", "fog": 0.25, "neon": False},
    "art_direction": {"palette": "cinematic", "accent_color": "#5c8a43", "secondary_color": "#6f9fb8"},
    "district_focus": "clearing", "key_landmarks": ["Old tree"], "assumptions": ["Bundled sample blueprint, not AI-generated."]})
P = build_preview(B); T = P["terrain"]; n, S, H = T["resolution"], T["size_m"], T["heights"]
def ground(x, z):
    c = S / (n - 1); i, j = (x + S / 2) / c, (z + S / 2) / c; a, b = int(i), int(j); u, v = i - a, j - b
    return (H[b*n+a]*(1-u)+H[b*n+a+1]*u)*(1-v) + (H[(b+1)*n+a]*(1-u)+H[(b+1)*n+a+1]*u)*v
def add(kind, label, x, z, size, turn=0.0, **more):
    y = min(ground(x + dx * size[0] * .4, z + dz * size[2] * .4) for dx in (-1, 1) for dz in (-1, 1)) if kind == "building" else ground(x, z)
    return AddObject(type="add_object", kind=kind, label=label, position=[x, round(y, 3), z], size=size, rotation_y=turn, **more)
G = "#4f7a35"
C = [add("tree", "Old tree", 3.4, -3.2, [11.5, 12.5, 11.5], .6, species="broadleaf", color="#567f38"),
     add("building", "Cottage", -8.6, -5.8, [8.5, 6.0, 7.0], .42, color="#e4d9c2", style="classic", floors=1, roof="gable"),
     add("bench", "Bench", 0.2, -4.9, [1.8, .9, .7], .35, color="#7d5a3c"),
     add("barrel", "Rain barrel", -3.7, -4.9, [.7, 1.0, .7], 0, color="#6b4a30") if False else None]
C = [c for c in C if c]
for i, (x, z, w, h) in enumerate([(14, -13, 7, 9), (7.5, -16.5, 8, 10.5), (-1, -19, 7.5, 9.5), (-13, -17, 8, 11), (20, -4, 7, 8.5), (18, 8, 6.5, 8), (-21, -6, 7.5, 10), (-20, 7, 6.5, 8.5), (24, -17, 8, 10), (-26, -18, 8, 10.5), (12.5, 13.5, 3.2, 4.2), (-14, 13, 3.4, 4.4)]):
    C.append(add("tree", f"Tree {i+1}", x, z, [w, h, w], (i * 1.7) % 6.28, species="broadleaf", color=G if i % 3 else "#6b8f3e"))
batch = SceneEditBatch(message="The clearing", commands=C) if "message" in SceneEditBatch.model_fields else SceneEditBatch(commands=C)
batch = normalize_edit_units(batch, 3.2)
P, _, _ = apply_object_commands(B, P, batch.commands)
# A path from the front to the door and on past the tree.
line = [(6.5, 14.5), (4.4, 9.8), (1.6, 6.0), (-1.8, 2.8), (-4.6, .3), (-6.2, -1.6)]
fine = []
for (a, b), (c, d) in zip(line, line[1:]):
    for k in range(4): fine.append((a + (c - a) * k / 4, b + (d - b) * k / 4))
fine.append(line[-1])
P["paths"] = [{"id": "path_001", "kind": "path", "width_m": 1.3, "points": [[round(x, 2), round(ground(x, z), 2), round(z, 2)] for x, z in fine]}]
P["version"] = 3
json.dump(P, open("/work/render/previews/clearing.json", "w")); print(len(P["objects"]), "objects", "ground", round(ground(0, 6), 2), "tree", round(ground(3.4, -3.2), 2))
