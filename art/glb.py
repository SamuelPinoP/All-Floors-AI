"""Write a small binary glTF file: named meshes that share one set of surface pictures."""

from __future__ import annotations

import io
import json
import struct
from pathlib import Path

import numpy as np
from PIL import Image


def picture(pixels: np.ndarray, quality: int = 88) -> tuple[bytes, str]:
    """A JPEG that keeps every pixel's own colour, because a normal map with shared colours shows blocks."""
    out = io.BytesIO()
    Image.fromarray(pixels.astype(np.uint8), "RGB").save(out, "JPEG", quality=quality, subsampling=0, optimize=True)
    return out.getvalue(), "image/jpeg"


class Glb:
    def __init__(self, extras: dict | None = None):
        self.data = bytearray()
        self.json: dict = {
            "asset": {"version": "2.0", "generator": "All Floors AI art", "extras": extras or {}},
            "scene": 0, "scenes": [{"nodes": []}], "nodes": [], "meshes": [], "accessors": [], "bufferViews": [],
        }

    def _view(self, raw: bytes, target: int | None = None) -> int:
        while len(self.data) % 4:
            self.data.append(0)
        view = {"buffer": 0, "byteOffset": len(self.data), "byteLength": len(raw)}
        if target:
            view["target"] = target
        self.data += raw
        self.json["bufferViews"].append(view)
        return len(self.json["bufferViews"]) - 1

    def _numbers(self, values: np.ndarray, kind: str, target: int, limits: bool = False, whole: bool = False) -> int:
        component = {"float32": 5126, "uint8": 5121, "uint16": 5123, "uint32": 5125}[values.dtype.name]
        accessor = {"bufferView": self._view(values.tobytes(), target), "componentType": component,
                    "count": len(values), "type": kind}
        if component in (5121, 5123) and target == 34962 and not whole:
            accessor["normalized"] = True  # whole numbers that stand for 0 to 1
        if limits:
            accessor["min"], accessor["max"] = values.min(0).tolist(), values.max(0).tolist()
        self.json["accessors"].append(accessor)
        return len(self.json["accessors"]) - 1

    def _texture(self, pixels: np.ndarray, name: str, quality: int) -> dict:
        # Twice the pixels hide twice the blur, and these files ship with the app.
        quality -= 9 if len(pixels) >= 2048 else 0
        raw, mime = picture(pixels, quality)
        images, textures = self.json.setdefault("images", []), self.json.setdefault("textures", [])
        self.json.setdefault("samplers", [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}])
        images.append({"name": name, "mimeType": mime, "bufferView": self._view(raw)})
        textures.append({"source": len(images) - 1, "sampler": 0})
        return {"index": len(textures) - 1}

    def material(self, name: str, colour: np.ndarray, normal: np.ndarray, orm: np.ndarray, emissive: np.ndarray | None = None,
                 thrift: int = 0, **more) -> int:
        """`thrift` takes that much off the quality of the pictures, for a file that would weigh too much."""
        shared = self._texture(orm, f"T_{name}_ORM", 84 - thrift)
        if emissive is not None:
            more |= {"emissiveTexture": self._texture(emissive, f"T_{name}_Emissive", 86 - thrift), "emissiveFactor": [1, 1, 1]}
        self.json.setdefault("materials", []).append({
            "name": f"M_{name}",
            "pbrMetallicRoughness": {"baseColorTexture": self._texture(colour, f"T_{name}_BaseColor", 84 - thrift),
                                     "metallicRoughnessTexture": shared, "metallicFactor": 1, "roughnessFactor": 1},
            "normalTexture": self._texture(normal, f"T_{name}_Normal", 87 - thrift),
            "occlusionTexture": dict(shared), **more,
        })
        return len(self.json["materials"]) - 1

    def slots(self, base: np.ndarray, orm: np.ndarray, glow: np.ndarray) -> dict[str, int]:
        """A car's three materials: paint in white for a game to colour, one picture of flat swatches for everything else, and glass."""
        def flat(pixels: np.ndarray, name: str) -> dict:
            out = io.BytesIO()
            Image.fromarray(pixels).save(out, "PNG", optimize=True)
            images, textures = self.json.setdefault("images", []), self.json.setdefault("textures", [])
            self.json.setdefault("samplers", [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}])
            images.append({"name": name, "mimeType": "image/png", "bufferView": self._view(out.getvalue())})
            textures.append({"source": len(images) - 1, "sampler": 0})
            return {"index": len(textures) - 1}

        colour, finish, light = flat(base, "T_Car_BaseColor"), flat(orm, "T_Car_ORM"), flat(glow, "T_Car_Emissive")
        self.json["extensionsUsed"] = ["KHR_materials_clearcoat"]
        self.json["materials"] = [
            {"name": "M_Car_Paint", "pbrMetallicRoughness": {"baseColorFactor": [1, 1, 1, 1], "metallicFactor": 0.25, "roughnessFactor": 0.36},
             "extensions": {"KHR_materials_clearcoat": {"clearcoatFactor": 1, "clearcoatRoughnessFactor": 0.03}}},
            {"name": "M_Car_Trim", "pbrMetallicRoughness": {"baseColorTexture": colour, "metallicRoughnessTexture": finish, "metallicFactor": 1, "roughnessFactor": 1},
             "emissiveTexture": light, "emissiveFactor": [1, 1, 1]},
            {"name": "M_Car_Glass", "alphaMode": "BLEND", "pbrMetallicRoughness": {"baseColorTexture": dict(colour), "metallicFactor": 0, "roughnessFactor": 0.03}},
        ]
        return {"Paint": 0, "Trim": 1, "Glass": 2}

    def pieces(self, name: str, lists: dict[str, dict], slots: dict[str, int], parent: int, at, mesh: int | None = None, turned=None) -> int:
        """A piece made of several materials, at a place of its own. Gives its mesh, so that another node can use it again."""
        if mesh is None:
            primitives = []
            for slot, part in sorted(lists.items(), key=lambda item: slots[item[0]]):
                normal = part["normal"].astype(np.float64)
                normal /= np.maximum(np.linalg.norm(normal, axis=1, keepdims=True), 1e-9)
                shade = np.full((len(normal), 4), 255, np.uint8)
                shade[:, :3] = np.round(np.clip(part["shade"], 0, 1) * 255)[:, None]
                spot = np.round(np.clip(part["uv"], 0, 1) * 65535).astype(np.uint16)
                primitives.append({"attributes": {
                    "POSITION": self._numbers(part["position"].astype(np.float32), "VEC3", 34962, True), "NORMAL": self._numbers(normal.astype(np.float32), "VEC3", 34962),
                    "TEXCOORD_0": self._numbers(spot, "VEC2", 34962), "COLOR_0": self._numbers(shade, "VEC4", 34962)},
                    "indices": self._numbers(part["faces"].reshape(-1).astype(np.uint16 if len(part["position"]) < 65535 else np.uint32), "SCALAR", 34963), "material": slots[slot]})
            self.json["meshes"].append({"name": name, "primitives": primitives})
            mesh = len(self.json["meshes"]) - 1
        more = {"translation": [round(float(v), 5) for v in at]} if any(at) else {}
        if turned:
            more["rotation"] = turned
        self.node(name, parent, mesh=mesh, **more)
        return mesh

    def mesh(self, name: str, position, faces, normal=None, uv=None, material: int | None = None, parent: int | None = None,
             more: dict[str, np.ndarray] | None = None, joints: np.ndarray | None = None, skin: int | None = None) -> int:
        faces = np.asarray(faces).reshape(-1)
        attributes = {"POSITION": self._numbers(np.asarray(position, np.float32), "VEC3", 34962, True)}
        if normal is not None:
            normal = np.asarray(normal, np.float64)
            length = np.linalg.norm(normal, axis=1, keepdims=True)
            # Thinning a shape can leave a corner that points nowhere. Up is as good as any for a sliver.
            normal = np.where(length > 1e-6, normal / np.maximum(length, 1e-6), (0.0, 1.0, 0.0))
            attributes["NORMAL"] = self._numbers(np.asarray(normal, np.float32), "VEC3", 34962)
        if uv is not None:
            attributes["TEXCOORD_0"] = self._numbers(np.asarray(uv, np.float32), "VEC2", 34962)
        for key, values in (more or {}).items():  # glTF lets a file carry its own numbers under a name that starts with _
            attributes[key] = self._numbers(np.asarray(values, np.float32), "SCALAR", 34962)
        if joints is not None:  # each point hangs on one joint of the skin
            whole = np.zeros((len(joints), 4), np.uint8)
            whole[:, 0] = joints
            attributes["JOINTS_0"] = self._numbers(whole, "VEC4", 34962, whole=True)
            attributes["WEIGHTS_0"] = self._numbers(np.where(whole * 0 + np.arange(4) == 0, 255, 0).astype(np.uint8), "VEC4", 34962)
        index = self._numbers(faces.astype(np.uint16 if len(position) < 65535 else np.uint32), "SCALAR", 34963)
        primitive = {"attributes": attributes, "indices": index}
        if material is not None:
            primitive["material"] = material
        self.json["meshes"].append({"name": name, "primitives": [primitive]})
        return self.node(name, parent, mesh=len(self.json["meshes"]) - 1, **({} if skin is None else {"skin": skin}))

    def skin(self, name: str, joints: list[int], places: list[tuple[float, float, float]], root: int) -> int:
        """A skeleton: nodes that already exist, and where each stands in the pose the mesh was made in."""
        back = np.tile(np.eye(4, dtype=np.float32), (len(joints), 1, 1))
        back[:, 3, :3] = -np.asarray(places, np.float32)
        numbers = self._numbers(back.reshape(-1, 16), "MAT4", 0)
        self.json.setdefault("skins", []).append({"name": name, "joints": joints, "skeleton": root, "inverseBindMatrices": numbers})
        return len(self.json["skins"]) - 1

    def node(self, name: str, parent: int | None = None, **more) -> int:
        self.json["nodes"].append({"name": name, **more})
        at = len(self.json["nodes"]) - 1
        (self.json["scenes"][0]["nodes"] if parent is None else self.json["nodes"][parent].setdefault("children", [])).append(at)
        return at

    def save(self, path: Path) -> int:
        while len(self.data) % 4:
            self.data.append(0)
        self.json["buffers"] = [{"byteLength": len(self.data)}]
        text = json.dumps(self.json, separators=(",", ":")).encode()
        text += b" " * (-len(text) % 4)
        total = 12 + 8 + len(text) + 8 + len(self.data)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(struct.pack("<III", 0x46546C67, 2, total) + struct.pack("<II", len(text), 0x4E4F534A) + text
                         + struct.pack("<II", len(self.data), 0x004E4942) + bytes(self.data))
        return total
