"""Export a saved terrain preview as a portable ZIP.

Contents:
    heightmap.png       16-bit grayscale
    normal_map.png      8-bit OpenGL-style tangent-space RGB
    masks/*.png         8-bit grayscale biome masks
    terrain.obj         mesh with UVs and vertex normals
    metadata.json       settings, erosion, hydrology, rivers, stats
"""

from __future__ import annotations

import base64
import io
import json
import struct
import zipfile
import zlib
from typing import Any

from app.engines.terrain import MASK_NAMES, surface_maps


def _png(width: int, height: int, bit_depth: int, color_type: int, rows: list[bytes]) -> bytes:
    raw = b"".join(b"\x00" + row for row in rows)

    def chunk(tag: bytes, data: bytes) -> bytes:
        return (
            struct.pack(">I", len(data))
            + tag
            + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    header = struct.pack(">IIBBBBB", width, height, bit_depth, color_type, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(raw, 6))
        + chunk(b"IEND", b"")
    )


def _grayscale_png(values: list[int], width: int, height: int) -> bytes:
    rows = [bytes(values[y * width : (y + 1) * width]) for y in range(height)]
    return _png(width, height, 8, 0, rows)


def _heightmap_png(heights: list[float], width: int, height: int) -> bytes:
    low = min(heights)
    high = max(heights)
    span = max(1e-9, high - low)
    rows = []
    for y in range(height):
        row = bytearray()
        for x in range(width):
            value = int(round((heights[y * width + x] - low) / span * 65535))
            row += struct.pack(">H", max(0, min(65535, value)))
        rows.append(bytes(row))
    return _png(width, height, 16, 0, rows)


def _normal_map_png(normals: list[tuple[float, float, float]], n: int) -> bytes:
    """Encode Y-up object normals in the tangent frame T=+X, B=-Z, N=+Y."""
    rows = []
    for y in range(n):
        row = bytearray()
        for x in range(n):
            nx, ny, nz = normals[y * n + x]
            tx = nx
            ty = -nz
            tz = ny
            row += bytes(
                (
                    max(0, min(255, int(round((tx * 0.5 + 0.5) * 255)))),
                    max(0, min(255, int(round((ty * 0.5 + 0.5) * 255)))),
                    max(0, min(255, int(round((tz * 0.5 + 0.5) * 255)))),
                )
            )
        rows.append(bytes(row))
    return _png(n, n, 8, 2, rows)


def _obj(heights: list[float], normals: list[tuple[float, float, float]], n: int, size_m: float, name: str) -> str:
    half = size_m / 2.0
    cell = size_m / max(1, n - 1)
    lines = [
        "# All Floors AI terrain mesh",
        f"# {name} · {n}x{n} · {size_m:.0f} m",
        "o terrain",
    ]
    for y in range(n):
        for x in range(n):
            lines.append(f"v {x * cell - half:.4f} {heights[y * n + x]:.4f} {y * cell - half:.4f}")
    for y in range(n):
        for x in range(n):
            lines.append(f"vt {x / (n - 1):.6f} {1.0 - y / (n - 1):.6f}")
    for nx, ny, nz in normals:
        lines.append(f"vn {nx:.5f} {ny:.5f} {nz:.5f}")
    for y in range(n - 1):
        for x in range(n - 1):
            a = y * n + x + 1
            b = a + 1
            c = a + n
            d = c + 1
            lines.append(f"f {a}/{a}/{a} {b}/{b}/{b} {d}/{d}/{d}")
            lines.append(f"f {a}/{a}/{a} {d}/{d}/{d} {c}/{c}/{c}")
    return "\n".join(lines) + "\n"


def export_terrain_zip(project: dict[str, Any]) -> bytes:
    preview = project.get("preview") or {}
    terrain = preview.get("terrain") or {}
    if not terrain.get("heights") or not terrain.get("masks"):
        raise ValueError("This project has no M2 terrain output. Rebuild it first.")

    n = int(terrain.get("resolution") or 0)
    heights = [float(value) for value in terrain["heights"]]
    if n < 3 or len(heights) != n * n:
        raise ValueError("The saved terrain grid is incomplete. Rebuild the project.")
    size_m = float(terrain.get("size_m") or 0)
    normals, _, _ = surface_maps(heights, n, size_m)
    masks = terrain.get("masks") or {}
    mask_values: dict[str, bytes] = {}
    for mask_name in MASK_NAMES:
        encoded = masks.get(mask_name)
        if not encoded:
            raise ValueError(f"Terrain mask '{mask_name}' is missing. Rebuild the project.")
        raw = base64.b64decode(encoded)
        if len(raw) != n * n:
            raise ValueError(f"Terrain mask '{mask_name}' has the wrong size. Rebuild the project.")
        mask_values[mask_name] = raw

    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("heightmap.png", _heightmap_png(heights, n, n))
        archive.writestr("normal_map.png", _normal_map_png(normals, n))
        for mask_name, raw in mask_values.items():
            archive.writestr(f"masks/{mask_name}.png", _grayscale_png(list(raw), n, n))
        archive.writestr("terrain.obj", _obj(heights, normals, n, size_m, str(project.get("name") or "terrain")))
        metadata = {
            "format": "prompt2world-terrain-v2",
            "project": {
                "id": project.get("id"),
                "name": project.get("name"),
                "prompt": project.get("prompt"),
            },
            "engine": terrain.get("engine", "p2w-terrain-v2"),
            "preset": terrain.get("preset"),
            "seed": terrain.get("seed"),
            "size_m": size_m,
            "resolution": n,
            "relief_m": terrain.get("relief_m"),
            "min_height_m": terrain.get("min_height_m"),
            "max_height_m": terrain.get("max_height_m"),
            "water": {
                "level_m": preview.get("water", {}).get("level_m"),
                "kind": preview.get("water", {}).get("kind"),
                "bodies": preview.get("water", {}).get("bodies", []),
            },
            "erosion": terrain.get("erosion", {}),
            "hydrology": terrain.get("hydrology", {}),
            "rivers": preview.get("rivers", []),
            "water_features": preview.get("water_features", []),
            "masks": {
                "encoding": "8-bit grayscale PNG",
                "names": list(MASK_NAMES),
                "files": [f"masks/{name}.png" for name in MASK_NAMES],
            },
            "mesh": {
                "file": "terrain.obj",
                "vertices": n * n,
                "triangles": (n - 1) * (n - 1) * 2,
                "uvs": "per-vertex, one UV set: u=+X, v=-Z",
                "normal_map": "normal_map.png",
                "normal_map_space": "tangent (OpenGL, +Y up)",
                "normal_map_flat": [128, 128, 255],
                "heightmap": "heightmap.png",
            },
            "note": "Heightfield generated locally by All Floors AI. No external service was used.",
        }
        archive.writestr("metadata.json", json.dumps(metadata, indent=2))
    return buffer.getvalue()
