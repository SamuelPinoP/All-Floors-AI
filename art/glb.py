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

    def _numbers(self, values: np.ndarray, kind: str, target: int, limits: bool = False) -> int:
        component = {"float32": 5126, "uint16": 5123, "uint32": 5125}[values.dtype.name]
        accessor = {"bufferView": self._view(values.tobytes(), target), "componentType": component,
                    "count": len(values), "type": kind}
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

    def material(self, name: str, colour: np.ndarray, normal: np.ndarray, orm: np.ndarray, **more) -> int:
        shared = self._texture(orm, f"T_{name}_ORM", 84)
        self.json.setdefault("materials", []).append({
            "name": f"M_{name}",
            "pbrMetallicRoughness": {"baseColorTexture": self._texture(colour, f"T_{name}_BaseColor", 84),
                                     "metallicRoughnessTexture": shared, "metallicFactor": 1, "roughnessFactor": 1},
            "normalTexture": self._texture(normal, f"T_{name}_Normal", 87),
            "occlusionTexture": dict(shared), **more,
        })
        return len(self.json["materials"]) - 1

    def mesh(self, name: str, position, faces, normal=None, uv=None, material: int | None = None, parent: int | None = None,
             more: dict[str, np.ndarray] | None = None) -> int:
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
        index = self._numbers(faces.astype(np.uint16 if len(position) < 65535 else np.uint32), "SCALAR", 34963)
        primitive = {"attributes": attributes, "indices": index}
        if material is not None:
            primitive["material"] = material
        self.json["meshes"].append({"name": name, "primitives": [primitive]})
        return self.node(name, parent, mesh=len(self.json["meshes"]) - 1)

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
