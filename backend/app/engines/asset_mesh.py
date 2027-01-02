"""Procedural asset geometry (Milestone 3).

frontend/src/viewport/assets.ts builds what the studio draws and exports. This
older builder of the same recipes gives the backend triangle counts and the
pictures in the library, so a new look belongs there and not here.

Coordinates are local, Y-up, with the base at y = 0. Colours are sRGB hex.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Any

from app.engines.creatures import KINDS, kind_of
from app.engines.tree_kinds import KINDS as TREE_KINDS

BROAD_LEAVED = ("broadleaf_tree", *(f"{kind}_tree" for kind in TREE_KINDS))

Vec3 = tuple[float, float, float]
TAU = math.tau


# --------------------------------------------------------------------- colours
def clamp(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


def _rgb_ints(value: str, fallback: str = "#808080") -> tuple[int, int, int]:
    text = str(value).strip().lstrip("#")
    if len(text) == 3 and all(char in "0123456789abcdefABCDEF" for char in text):
        text = "".join(char * 2 for char in text)
    if len(text) != 6 or any(char not in "0123456789abcdefABCDEF" for char in text):
        text = fallback.lstrip("#")
    return int(text[0:2], 16), int(text[2:4], 16), int(text[4:6], 16)


def hex_to_rgb(value: str, fallback: str = "#808080") -> tuple[float, float, float]:
    red, green, blue = _rgb_ints(value, fallback)
    return red / 255.0, green / 255.0, blue / 255.0


def rgb_to_hex(rgb: tuple[float, float, float]) -> str:
    return "#" + "".join(f"{int(round(clamp(channel, 0.0, 1.0) * 255)):02x}" for channel in rgb)


def mix_color(a: str, b: str, ratio: float) -> str:
    ar, ag, ab = hex_to_rgb(a)
    br, bg, bb = hex_to_rgb(b)
    t = clamp(ratio, 0.0, 1.0)
    return rgb_to_hex((ar + (br - ar) * t, ag + (bg - ag) * t, ab + (bb - ab) * t))


def shade_color(color: str, factor: float) -> str:
    """Multiply sRGB channels and round like JavaScript's Math.round.

    The browser's shade() helper does the same on hex strings, so both sides
    produce the same palette for dark and bright variants.
    """
    channels = []
    for channel in _rgb_ints(color):
        value = int(math.floor(clamp(channel * factor, 0.0, 255.0) + 0.5))
        channels.append(f"{value:02x}")
    return "#" + "".join(channels)


# --------------------------------------------------------------------- mesh
@dataclass
class MeshData:
    triangles: list[tuple[Vec3, Vec3, Vec3, str, str]] = field(default_factory=list)
    materials: dict[str, str] = field(default_factory=dict)
    used: set[str] = field(default_factory=set)

    def tri(self, a: Vec3, b: Vec3, c: Vec3, color: str, role: str) -> None:
        self.triangles.append((a, b, c, color, role))
        self.used.add(role)

    def quad(self, a: Vec3, b: Vec3, c: Vec3, d: Vec3, color: str, role: str) -> None:
        self.tri(a, b, c, color, role)
        self.tri(a, c, d, color, role)


def _num(params: dict[str, Any], key: str, fallback: float) -> float:
    value = params.get(key, fallback)
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return float(fallback)
    return float(value) if math.isfinite(value) else float(fallback)


def _text(params: dict[str, Any], key: str, fallback: str) -> str:
    value = params.get(key)
    return value if isinstance(value, str) else fallback


def _flag(params: dict[str, Any], key: str) -> bool:
    return params.get(key) is True


def _box(mesh: MeshData, cx: float, y: float, cz: float, w: float, h: float, d: float, color: str, role: str) -> None:
    x0, x1 = cx - w / 2, cx + w / 2
    y0, y1 = y, y + h
    z0, z1 = cz - d / 2, cz + d / 2
    mesh.quad((x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1), color, role)
    mesh.quad((x0, y1, z0), (x0, y1, z1), (x1, y1, z1), (x1, y1, z0), color, role)
    mesh.quad((x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1), color, role)
    mesh.quad((x1, y0, z0), (x0, y0, z0), (x0, y1, z0), (x1, y1, z0), color, role)
    mesh.quad((x1, y0, z1), (x1, y0, z0), (x1, y1, z0), (x1, y1, z1), color, role)
    mesh.quad((x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0), color, role)


def _cylinder(
    mesh: MeshData,
    cx: float,
    y: float,
    cz: float,
    r_bottom: float,
    r_top: float,
    h: float,
    color: str,
    segments: int = 8,
    role: str = "body",
) -> None:
    y0, y1 = y, y + h
    bottom = [
        (cx + math.cos(TAU * i / segments) * r_bottom, y0, cz + math.sin(TAU * i / segments) * r_bottom)
        for i in range(segments)
    ]
    top = [
        (cx + math.cos(TAU * i / segments) * r_top, y1, cz + math.sin(TAU * i / segments) * r_top)
        for i in range(segments)
    ]
    for index in range(segments):
        nxt = (index + 1) % segments
        mesh.quad(bottom[index], bottom[nxt], top[nxt], top[index], color, role)
    for index in range(1, segments - 1):
        mesh.tri(bottom[0], bottom[index + 1], bottom[index], color, role)
        mesh.tri(top[0], top[index], top[index + 1], color, role)


def _cone(
    mesh: MeshData,
    cx: float,
    y: float,
    cz: float,
    radius: float,
    h: float,
    color: str,
    segments: int = 8,
    role: str = "foliage",
) -> None:
    apex = (cx, y + h, cz)
    ring = [
        (cx + math.cos(TAU * i / segments) * radius, y, cz + math.sin(TAU * i / segments) * radius)
        for i in range(segments)
    ]
    for index in range(segments):
        mesh.tri(ring[index], ring[(index + 1) % segments], apex, color, role)
    for index in range(1, segments - 1):
        mesh.tri(ring[0], ring[index + 1], ring[index], color, role)


def _sphere(
    mesh: MeshData,
    cx: float,
    cy: float,
    cz: float,
    rx: float,
    ry: float,
    rz: float,
    color: str,
    segments: int = 8,
    rings: int = 5,
    role: str = "foliage",
) -> None:
    def point(phi: float, theta: float) -> Vec3:
        return (
            cx + rx * math.sin(phi) * math.cos(theta),
            cy + ry * math.cos(phi),
            cz + rz * math.sin(phi) * math.sin(theta),
        )

    for ring in range(rings):
        phi0 = math.pi * ring / rings
        phi1 = math.pi * (ring + 1) / rings
        for segment in range(segments):
            theta0 = TAU * segment / segments
            theta1 = TAU * (segment + 1) / segments
            a, b = point(phi0, theta0), point(phi0, theta1)
            c, d = point(phi1, theta1), point(phi1, theta0)
            if ring == 0:
                mesh.tri(a, c, d, color, role)
            elif ring == rings - 1:
                mesh.tri(a, b, c, color, role)
            else:
                mesh.quad(a, b, c, d, color, role)


def _gable(
    mesh: MeshData,
    cx: float,
    y: float,
    cz: float,
    w: float,
    d: float,
    h: float,
    color: str,
    role: str = "body",
) -> None:
    x0, x1 = cx - w / 2, cx + w / 2
    z0, z1 = cz - d / 2, cz + d / 2
    y0, y1 = y, y + h
    mesh.quad((x0, y0, z1), (x1, y0, z1), (x1, y1, cz), (x0, y1, cz), color, role)
    mesh.quad((x1, y0, z0), (x0, y0, z0), (x0, y1, cz), (x1, y1, cz), color, role)
    # Gable end walls meet the ridge at the two X ends, not at the roof centre.
    mesh.tri((x0, y0, z0), (x0, y0, z1), (x0, y1, cz), color, role)
    mesh.tri((x1, y0, z1), (x1, y0, z0), (x1, y1, cz), color, role)


def _beam(
    mesh: MeshData,
    a: Vec3,
    b: Vec3,
    radius: float,
    color: str,
    sides: int = 5,
    role: str = "body",
) -> None:
    ax, ay, az = a
    bx, by, bz = b
    dx, dy, dz = bx - ax, by - ay, bz - az
    length = math.sqrt(dx * dx + dy * dy + dz * dz) or 1.0
    up = (0.0, 1.0, 0.0) if abs(dy / length) < 0.92 else (1.0, 0.0, 0.0)
    ux, uy, uz = (dy * up[2] - dz * up[1], dz * up[0] - dx * up[2], dx * up[1] - dy * up[0])
    norm = math.sqrt(ux * ux + uy * uy + uz * uz) or 1.0
    ux, uy, uz = ux / norm, uy / norm, uz / norm
    vx, vy, vz = (uy * dz - uz * dy, uz * dx - ux * dz, ux * dy - uy * dx)
    vnorm = math.sqrt(vx * vx + vy * vy + vz * vz) or 1.0
    vx, vy, vz = vx / vnorm, vy / vnorm, vz / vnorm
    ring_a: list[Vec3] = []
    ring_b: list[Vec3] = []
    for index in range(sides):
        angle = TAU * index / sides
        ca, sa = math.cos(angle) * radius, math.sin(angle) * radius
        ring_a.append((ax + ux * ca + vx * sa, ay + uy * ca + vy * sa, az + uz * ca + vz * sa))
        ring_b.append(
            (
                bx + ux * ca * 0.55 + vx * sa * 0.55,
                by + uy * ca * 0.55 + vy * sa * 0.55,
                bz + uz * ca * 0.55 + vz * sa * 0.55,
            )
        )
    for index in range(sides):
        nxt = (index + 1) % sides
        mesh.quad(ring_a[index], ring_a[nxt], ring_b[nxt], ring_b[index], color, role)


# ------------------------------------------------------------------ buildings
def _build_tower_setback(
    solid: MeshData, glow: MeshData, params: dict[str, Any], c: dict[str, str], w: float, h: float, d: float
) -> None:
    body, trim, glow_c = c["body"], c["trim"], c["glow"]
    tiers = max(2, min(3, int(_num(params, "tiers", 3))))
    floors = max(2, min(40, int(_num(params, "floors", 12))))
    total = h * 0.9
    fractions = [0.52, 0.3, 0.18] if tiers == 3 else [0.64, 0.36]
    base = 0.0
    for tier in range(tiers):
        tier_h = total * fractions[tier]
        tw, td = w * (1 - tier * 0.12), d * (1 - tier * 0.12)
        _box(solid, 0, base, 0, tw, tier_h, td, shade_color(body, 0.9) if tier % 2 else body, "body")
        _box(solid, 0, base, 0, tw * 1.015, min(0.35, tier_h * 0.05), td * 1.015, trim, "trim")
        levels = max(1, int(math.floor(floors * fractions[tier] + 0.5)))
        bays = max(3, min(8, int(tw / 4 + 0.5)))
        sides = max(3, min(8, int(td / 4 + 0.5)))
        step = tier_h / levels
        glass, lit_glass = shade_color(c["glass"], 1.65), shade_color(glow_c, 0.78)
        for floor in range(levels):
            y0, y1 = base + step * (floor + 0.18), base + step * (floor + 0.86)
            for bay in range(bays):
                x0, x1 = -tw / 2 + tw * (bay + 0.10) / bays, -tw / 2 + tw * (bay + 0.90) / bays
                lit = (floor * 7 + bay * 3 + tier * 5) % 13 < 4
                pane, role = (glow, "glow") if lit else (solid, "glass")
                tint = lit_glass if lit else glass
                pane.quad((x0,y0,td/2+0.035), (x1,y0,td/2+0.035), (x1,y1,td/2+0.035), (x0,y1,td/2+0.035), tint, role)
                pane.quad((x1,y0,-td/2-0.035), (x0,y0,-td/2-0.035),
                          (x0,y1,-td/2-0.035), (x1,y1,-td/2-0.035), tint, role)
            for bay in range(sides):
                z0, z1 = -td / 2 + td * (bay + 0.10) / sides, -td / 2 + td * (bay + 0.90) / sides
                lit = (floor * 5 + bay * 7 + tier * 3) % 13 < 4
                pane, role = (glow, "glow") if lit else (solid, "glass")
                tint = lit_glass if lit else glass
                pane.quad((tw/2+0.035,y0,z1), (tw/2+0.035,y0,z0), (tw/2+0.035,y1,z0), (tw/2+0.035,y1,z1), tint, role)
                pane.quad((-tw/2-0.035,y0,z0), (-tw/2-0.035,y0,z1),
                          (-tw/2-0.035,y1,z1), (-tw/2-0.035,y1,z0), tint, role)
        for sx in (-1, 1):
            for sz in (-1, 1):
                _box(solid, sx * tw / 2, base, sz * td / 2, 0.22, tier_h, 0.22, trim, "trim")
                _box(glow, sx * (tw / 2 + 0.04), base + tier_h * 0.08, sz * (td / 2 + 0.04),
                     0.09, tier_h * 0.82, 0.09, shade_color(glow_c, 0.7), "glow")
        _box(glow, 0, base + tier_h - 0.15, 0, tw * 1.008, 0.10, td * 1.008, shade_color(glow_c, 0.65), "glow")
        base += tier_h
    crown = _text(params, "crown", "spire")
    if crown == "spire":
        _cone(solid, 0, base, 0, w * 0.16, h * 0.16, trim, 6, "trim")
        _cone(glow, 0, base + h * 0.12, 0, w * 0.045, h * 0.06, glow_c, 5, "glow")
    elif crown == "ring":
        _cylinder(solid, 0, base, 0, w * 0.16, w * 0.16, 0.55, trim, 12, "trim")
        _cylinder(glow, 0, base + 0.55, 0, w * 0.17, w * 0.17, 0.12, glow_c, 12, "glow")
    elif crown == "antenna":
        _cylinder(solid, 0, base, 0, 0.16, 0.06, h * 0.16, trim, 5, "trim")
        _sphere(glow, 0, base + h * 0.17, 0, 0.3, 0.3, 0.3, glow_c, 6, 3, "glow")
    _box(solid, w * 0.12, base, -d * 0.1, w * 0.2, 1.4, d * 0.2, trim, "trim")
    _box(solid, 0, 2.6, d / 2 + 1.15, w * 0.44, 0.24, 2.5, trim, "trim")
    for sx in (-1, 1):
        _cylinder(solid, sx * w * 0.18, 0.2, d / 2 + 2.0, 0.12, 0.12, 2.45, trim, 5, "trim")
    glow.quad(
        (-w * 0.13, 0.4, d / 2 + 0.06),
        (w * 0.13, 0.4, d / 2 + 0.06),
        (w * 0.13, 2.35, d / 2 + 0.06),
        (-w * 0.13, 2.35, d / 2 + 0.06),
        glow_c,
        "glow",
    )


def _build_tower_glass(
    solid: MeshData, glow: MeshData, params: dict[str, Any], c: dict[str, str],
    w: float, h: float, d: float,
) -> None:
    floors = max(3, min(32, int(_num(params, "floors", 12))))
    podium = min(4.5, h * 0.14)
    tw, td = w * 0.82, d * 0.82
    top = h * 0.91
    _box(solid, 0, 0, 0, w * 1.04, podium, d * 1.04, c["body"], "body")
    _box(solid, 0, podium, 0, tw, top - podium, td, shade_color(c["body"], 0.85), "body")
    _box(solid, 0, podium - 0.22, 0, w * 1.07, 0.22, d * 1.07, c["trim"], "trim")
    _box(solid, 0, 0, 0, w * 1.09, min(0.4, h * 0.025), d * 1.09, c["trim"], "trim")
    step = (top - podium) / floors
    bays = max(3, min(8, int(tw / 4 + 0.5)))
    side_bays = max(3, min(8, int(td / 4 + 0.5)))
    for floor in range(floors):
        y0 = podium + floor * step + step * 0.16
        y1 = podium + (floor + 1) * step - step * 0.10
        for bay in range(bays):
            x0 = -tw / 2 + tw * (bay + 0.07) / bays
            x1 = -tw / 2 + tw * (bay + 0.93) / bays
            lit = (floor * 7 + bay * 3) % 11 < 3
            pane, role = (glow, "glow") if lit else (solid, "glass")
            tint = c["glow"] if lit else shade_color(c["glass"], 1.08 if (floor + bay) % 3 == 0 else 0.92)
            pane.quad((x0,y0,td/2+0.035), (x1,y0,td/2+0.035), (x1,y1,td/2+0.035), (x0,y1,td/2+0.035), tint, role)
            pane.quad((x1,y0,-td/2-0.035), (x0,y0,-td/2-0.035), (x0,y1,-td/2-0.035), (x1,y1,-td/2-0.035), tint, role)
        for bay in range(side_bays):
            z0 = -td / 2 + td * (bay + 0.07) / side_bays
            z1 = -td / 2 + td * (bay + 0.93) / side_bays
            lit = (floor * 5 + bay * 7) % 13 < 3
            pane, role = (glow, "glow") if lit else (solid, "glass")
            tint = c["glow"] if lit else c["glass"]
            pane.quad((tw/2+0.035,y0,z1), (tw/2+0.035,y0,z0), (tw/2+0.035,y1,z0), (tw/2+0.035,y1,z1), tint, role)
            pane.quad((-tw/2-0.035,y0,z0), (-tw/2-0.035,y0,z1), (-tw/2-0.035,y1,z1), (-tw/2-0.035,y1,z0), tint, role)
    for sx in (-1, 1):
        for sz in (-1, 1):
            _box(solid, sx * tw / 2, podium, sz * td / 2, 0.22, top - podium, 0.22, c["trim"], "trim")
            _box(glow, sx * (tw / 2 + 0.04), podium + (top - podium) * 0.08, sz * (td / 2 + 0.04),
                 0.09, (top - podium) * 0.84, 0.09, shade_color(c["glow"], 0.7), "glow")
    _box(solid, 0, top, 0, tw * 1.04, h * 0.018, td * 1.04, c["trim"], "trim")
    _box(solid, 0, top + h * 0.018, 0, tw * 0.66, h * 0.055, td * 0.66, shade_color(c["body"], 0.9), "body")
    _box(solid, 0, h * 0.983, 0, tw * 0.68, h * 0.017, td * 0.68, c["trim"], "trim")
    _box(solid, 0, podium * 0.78, d * 0.52 + 0.9, w * 0.48, 0.18, 2.2, c["trim"], "trim")
    glow.quad(
        (-w * 0.17, 0.35, d * 0.52 + 0.04), (w * 0.17, 0.35, d * 0.52 + 0.04),
        (w * 0.17, podium * 0.72, d * 0.52 + 0.04), (-w * 0.17, podium * 0.72, d * 0.52 + 0.04),
        c["glow"], "glow",
    )


def _build_slab_residential(
    solid: MeshData, glow: MeshData, params: dict[str, Any], c: dict[str, str], w: float, h: float, d: float
) -> None:
    body, trim, glow_c = c["body"], c["trim"], c["glow"]
    floors = max(2, _num(params, "floors", 8))
    wing = _flag(params, "wing")
    slab_w = w * (0.72 if wing else 0.9)
    slab_d = d * 0.58
    _box(solid, -w * 0.05, 0, 0, slab_w, h * 0.92, slab_d, body, "body")
    if wing:
        _box(solid, w * 0.34, 0, d * 0.06, w * 0.3, h, d * 0.66, shade_color(body, 0.92), "body")
    step = h * 0.92 / max(1, floors)
    for floor in range(1, int(floors)):
        y = floor * step
        _box(solid, -w * 0.05, y, slab_d / 2 + 1.05, slab_w * 0.78, 0.14, 2.0, trim, "trim")
        _box(solid, -w * 0.05, y + 0.14, slab_d / 2 + 2.0, slab_w * 0.78, 0.72, 0.08, trim, "trim")
        glow.quad(
            (-w * 0.05 - slab_w * 0.35, y + 0.2, slab_d / 2 + 2.06),
            (-w * 0.05 + slab_w * 0.35, y + 0.2, slab_d / 2 + 2.06),
            (-w * 0.05 + slab_w * 0.35, y + 0.75, slab_d / 2 + 2.06),
            (-w * 0.05 - slab_w * 0.35, y + 0.75, slab_d / 2 + 2.06),
            glow_c,
            "glow",
        )
        for bay in range(3):
            x = -w * 0.05 + (bay - 1) * slab_w * 0.26
            glow.quad(
                (x - slab_w * 0.09, y + step * 0.18, slab_d / 2 + 0.04),
                (x + slab_w * 0.09, y + step * 0.18, slab_d / 2 + 0.04),
                (x + slab_w * 0.09, y + step * 0.62, slab_d / 2 + 0.04),
                (x - slab_w * 0.09, y + step * 0.62, slab_d / 2 + 0.04),
                glow_c,
                "glow",
            )
        for bar in range(5):
            x = -w * 0.05 - slab_w * 0.35 + slab_w * 0.7 * bar / 4
            _box(solid, x, y + 0.14, slab_d / 2 + 2.0, 0.06, 0.72, 0.06, trim, "trim")
        _box(glow, -w * 0.05, y + step * 0.25, -slab_d / 2 - 0.03, slab_w * 0.74, step * 0.34, 0.06, glow_c, "glow")
    if _text(params, "roof", "flat") == "gable":
        _gable(solid, -w * 0.05, h * 0.92, 0, slab_w * 1.1, slab_d * 1.14, h * 0.18, trim, "trim")
    else:
        _box(solid, -w * 0.05, h * 0.92, 0, slab_w * 0.94, 0.35, slab_d * 0.94, trim, "trim")
        _cylinder(solid, w * 0.16, h * 0.92, -d * 0.1, w * 0.055, w * 0.055, 1.6, trim, 6, "trim")
        _box(solid, w * 0.16, h * 1.02, -d * 0.1, w * 0.13, 0.1, w * 0.13, trim, "trim")
    _box(solid, -w * 0.42, 0, d * 0.2, 0.8, h * 0.55, 0.8, trim, "trim")
    _box(glow, -w * 0.42, h * 0.55, d * 0.2, 0.3, 0.08, 0.3, glow_c, "glow")
    glow.quad(
        (-w * 0.09, 0.3, slab_d / 2 + 0.03),
        (w * 0.09, 0.3, slab_d / 2 + 0.03),
        (w * 0.09, 2.2, slab_d / 2 + 0.03),
        (-w * 0.09, 2.2, slab_d / 2 + 0.03),
        glow_c,
        "glow",
    )


def _face_z(mesh: MeshData, x: float, y: float, z: float, w: float, h: float, sign: int, color: str, role: str) -> None:
    a, b = (x - w / 2, y, z), (x + w / 2, y, z)
    c, d = (x + w / 2, y + h, z), (x - w / 2, y + h, z)
    if sign > 0:
        mesh.quad(a, b, c, d, color, role)
    else:
        mesh.quad(b, a, d, c, color, role)


def _face_x(mesh: MeshData, x: float, y: float, z: float, w: float, h: float, sign: int, color: str, role: str) -> None:
    a, b = (x, y, z + w / 2), (x, y, z - w / 2)
    c, d = (x, y + h, z - w / 2), (x, y + h, z + w / 2)
    if sign > 0:
        mesh.quad(a, b, c, d, color, role)
    else:
        mesh.quad(b, a, d, c, color, role)


def _build_slab_residential_v3(
    solid: MeshData, glow: MeshData, params: dict[str, Any], c: dict[str, str], w: float, h: float, d: float
) -> None:
    floors = max(2, min(32, int(_num(params, "floors", 8))))
    wing, cx = _flag(params, "wing"), -w * 0.05
    sw, sd = w * (0.72 if wing else 0.9), d * 0.58
    pitched = _text(params, "roof", "flat") == "gable"
    roof_h = min(h * 0.12, sd * 0.18, 3.2) if pitched else min(0.55, h * 0.055)
    body_h = h - roof_h
    step = body_h / floors
    seed = int(_num(params, "seed", 0))
    _box(solid, cx, 0, 0, sw, body_h, sd, c["body"], "body")
    _box(solid, cx, 0, 0, sw * 1.01, min(0.45, h * 0.04), sd * 1.02, shade_color(c["body"], 0.76), "body")
    if wing:
        _box(solid, w * 0.34, 0, d * 0.06, w * 0.3, body_h, d * 0.66, shade_color(c["body"], 0.92), "body")
    for floor in range(floors):
        y = floor * step
        for sign in (-1, 1):
            for bay in range(3):
                x = cx + (bay - 1) * sw * 0.27
                ww, wh, wy = sw * 0.19, step * 0.56, y + step * 0.19
                _face_z(solid, x, wy, sign * (sd / 2 + 0.025), ww, wh, sign, shade_color(c["body"], 0.6), "body")
                lit = (floor * 7 + bay * 3 + seed % 11 + (2 if sign < 0 else 0)) % 11 < 2
                _face_z(
                    glow if lit else solid, x, wy + wh * 0.07, sign * (sd / 2 + 0.045),
                    ww * 0.9, wh * 0.86, sign,
                    shade_color(c["glow"], 0.7) if lit else shade_color(c["glass"], 1.5),
                    "glow" if lit else "glass",
                )
        for sign in (-1, 1):
            if wing and sign > 0:
                continue
            for bay in range(2):
                z = (bay - 0.5) * sd * 0.46
                _face_x(solid, cx + sign * (sw / 2 + 0.025), y + step * 0.2, z,
                        sd * 0.3, step * 0.54, sign, shade_color(c["glass"], 1.5), "glass")
        if floor > 0:
            depth, bw = min(1.5, sd * 0.18), sw * 0.79
            _box(solid, cx, y, sd / 2 + depth / 2, bw, 0.14, depth, shade_color(c["trim"], 0.8), "trim")
            _box(solid, cx, y + 0.83, sd / 2 + depth - 0.04, bw, 0.05, 0.07, c["trim"], "trim")
            for post in range(4):
                x = cx - bw / 2 + bw * post / 3
                _box(solid, x, y + 0.14, sd / 2 + depth - 0.04, 0.05, 0.69, 0.05, c["trim"], "trim")
        if wing:
            for sign in (-1, 1):
                _face_z(solid, w * 0.34, y + step * 0.2, d * 0.06 + sign * (d * 0.33 + 0.025),
                        w * 0.19, step * 0.54, sign, shade_color(c["glass"], 1.5), "glass")
    if pitched:
        _gable(solid, cx, body_h, 0, sw * 1.04, sd * 1.06, roof_h, shade_color(c["trim"], 0.75), "trim")
    else:
        _box(solid, cx, body_h, 0, sw * 1.02, roof_h * 0.36, sd * 1.02, shade_color(c["trim"], 0.8), "trim")
        wall, ph = min(0.22, sd * 0.04), roof_h * 0.64
        for sign in (-1, 1):
            _box(solid, cx, body_h + roof_h * 0.36, sign * (sd / 2 - wall / 2), sw, ph, wall, c["body"], "body")
            _box(solid, cx + sign * (sw / 2 - wall / 2), body_h + roof_h * 0.36, 0,
                 wall, ph, sd, c["body"], "body")


def _build_parametric_building(
    solid: MeshData,
    glow: MeshData,
    params: dict[str, Any],
    c: dict[str, str],
    w: float,
    h: float,
    d: float,
) -> None:
    """Build a configurable low-rise facade with matching browser geometry."""
    w -= min(0.5, w * 0.04)
    d -= 2 * min(1.4, d * 0.12)
    style = _text(params, "style", "modern")
    wall_material = _text(params, "wall_material", "concrete")
    roof = _text(params, "roof", "flat")
    floors = max(1, min(80, int(_num(params, "floors", max(1, round(h / 3.0))))))
    columns = max(1, min(16, int(_num(params, "window_columns", max(1, round(w / 4.0))))))
    rows = max(1, min(16, int(_num(params, "window_rows", floors))))
    has_door = _flag(params, "door")
    body_h = h * 0.84
    roof_h = h * 0.16
    body, trim, glass, glow_c = c["body"], c["trim"], c["glass"], c["glow"]
    _box(solid, 0, 0, 0, w, body_h, d, body, "body")
    base_h = min(0.6, h * 0.055)
    edge = min(0.08, w * 0.018, d * 0.018)
    _box(solid, 0, 0, 0, w + edge * 2, base_h, d + edge * 2, shade_color(body, 0.78), "body")
    _box(solid, 0, body_h - h * 0.025, 0, w + edge * 2, h * 0.025, d + edge * 2, trim, "trim")

    # Material-specific facade joints or panels stay within the object bounds.
    if wall_material in ("concrete", "brick", "metal"):
        bands = max(1, min(floors, 12))
        for index in range(1, bands + 1):
            y = body_h * index / (bands + 1)
            band_color = shade_color(body, 0.84) if wall_material == "concrete" else trim
            _box(solid, 0, y, d / 2 + 0.012, w * 0.98, 0.035, 0.025, band_color, "body")
            _box(solid, 0, y, -d / 2 - 0.012, w * 0.98, 0.035, 0.025, band_color, "body")
    elif wall_material == "timber":
        battens = max(3, min(columns * 2 + 1, 17))
        for index in range(battens):
            x = -w * 0.46 + w * 0.92 * index / max(1, battens - 1)
            _box(solid, x, 0, d / 2 + 0.015, 0.045, body_h, 0.03, trim, "trim")
            _box(solid, x, 0, -d / 2 - 0.015, 0.045, body_h, 0.03, trim, "trim")

    front_z = d / 2 + 0.035
    back_z = -d / 2 - 0.035
    side_x = w / 2 + 0.035
    left_x = -w / 2 - 0.035
    window_width = w * (0.74 if wall_material == "glass" else 0.68) * 0.72 / columns
    window_height = body_h * 0.55 / rows
    pane = glow if style == "futuristic" else solid
    pane_color = glow_c if style == "futuristic" else glass
    pane_role = "glow" if style == "futuristic" else "glass"
    for row in range(rows):
        centre_y = body_h * 0.22 + body_h * 0.62 * (row + 0.5) / rows
        y0 = centre_y - window_height / 2
        y1 = centre_y + window_height / 2
        for column in range(columns):
            centre_x = -w * 0.34 + w * 0.68 * (column + 0.5) / columns
            x0 = centre_x - window_width / 2
            x1 = centre_x + window_width / 2
            lit = params.get("detail_version") == 3 and style != "futuristic" and (
                row * 7 + column * 3 + abs(int(_num(params, "seed", 0))) % 11
            ) % 11 < 2
            front_pane = glow if lit else pane
            front_color = (
                shade_color(glow_c, 0.7) if lit else
                shade_color(glass, 1.65) if params.get("detail_version") == 3 and style != "futuristic" else pane_color
            )
            front_role = "glow" if lit else pane_role
            if not (has_door and row == 0 and abs(centre_x) < w * (0.16 if style == "industrial" else 0.1)):
                border = min(0.16, window_width * 0.09, (y1 - y0) * 0.12)
                frame = shade_color(body, 0.62)
                solid.quad(
                    (x0 - border, y0 - border, front_z - 0.01), (x1 + border, y0 - border, front_z - 0.01),
                    (x1 + border, y1 + border, front_z - 0.01), (x0 - border, y1 + border, front_z - 0.01),
                    frame, "body",
                )
                solid.quad(
                    (x1 + border, y0 - border, back_z + 0.01), (x0 - border, y0 - border, back_z + 0.01),
                    (x0 - border, y1 + border, back_z + 0.01), (x1 + border, y1 + border, back_z + 0.01),
                    frame, "body",
                )
                front_pane.quad(
                    (x0, y0, front_z), (x1, y0, front_z), (x1, y1, front_z), (x0, y1, front_z),
                    front_color, front_role,
                )
                front_pane.quad(
                    (x1, y0, back_z), (x0, y0, back_z), (x0, y1, back_z), (x1, y1, back_z),
                    front_color, front_role,
                )
                bar, bar_color = min(0.055, window_width * 0.06), shade_color(body, 0.8)
                solid.quad(
                    (centre_x-bar, y0, front_z+0.006), (centre_x+bar, y0, front_z+0.006),
                    (centre_x+bar, y1, front_z+0.006), (centre_x-bar, y1, front_z+0.006), bar_color, "body",
                )
                solid.quad(
                    (centre_x+bar, y0, back_z-0.006), (centre_x-bar, y0, back_z-0.006),
                    (centre_x-bar, y1, back_z-0.006), (centre_x+bar, y1, back_z-0.006), bar_color, "body",
                )
                if style in ("classic", "modern"):
                    _box(solid, centre_x, y0 - border, front_z + border * 0.5,
                         window_width + border * 2, border * 0.65, border * 2, trim, "trim")
            side_width = d * 0.62 * 0.72 / columns
            centre_z = -d * 0.31 + d * 0.62 * (column + 0.5) / columns
            z0, z1 = centre_z - side_width / 2, centre_z + side_width / 2
            pane.quad(
                (side_x, y0, z1), (side_x, y0, z0), (side_x, y1, z0), (side_x, y1, z1),
                pane_color, pane_role,
            )
            pane.quad(
                (left_x, y0, z0), (left_x, y0, z1), (left_x, y1, z1), (left_x, y1, z0),
                pane_color, pane_role,
            )
            if style == "classic":
                _box(solid, centre_x, y1, d / 2 + 0.02, window_width * 1.14, 0.06, 0.035, trim, "trim")

    if wall_material == "brick":
        for column in range(max(1, min(columns * 2, 16))):
            x = -w * 0.46 + w * 0.92 * (column + 0.5) / max(1, min(columns * 2, 16))
            for row in range(max(1, min(floors * 2, 20))):
                y = body_h * (row + 0.5) / max(1, min(floors * 2, 20))
                if (row + column) % 2 == 0:
                    _box(solid, x, y, d / 2 + 0.016, w * 0.018, 0.025, 0.025, trim, "trim")

    if has_door:
        door_width = w * (0.42 if style == "industrial" else 0.2)
        door_height = min(body_h * 0.58, h * (0.52 if style == "industrial" else 0.28))
        _box(solid, 0, 0, d / 2 + 0.045, door_width, door_height, 0.08, trim, "trim")
        _box(solid, 0, 0.06, d / 2 + 0.09, door_width * 0.78, max(0.1, door_height - 0.06), 0.03, body, "body")
        if style == "futuristic":
            glow.quad(
                (-door_width * 0.39, 0.1, d / 2 + 0.11),
                (door_width * 0.39, 0.1, d / 2 + 0.11),
                (door_width * 0.39, door_height, d / 2 + 0.11),
                (-door_width * 0.39, door_height, d / 2 + 0.11),
                glow_c,
                "glow",
            )
        if style == "modern" and h >= 4:
            canopy_h = door_height + min(0.25, h * 0.025)
            depth = min(1.3, d * 0.12)
            _box(solid, 0, canopy_h, d / 2 + depth / 2, door_width * 1.65,
                 min(0.18, h * 0.025), depth, trim, "trim")
        if style == "classic" and h >= 4:
            depth, porch_width = min(1.2, d * 0.12), door_width * 1.8
            _box(solid, 0, door_height, d / 2 + depth / 2, porch_width,
                 min(0.18, h * 0.025), depth, trim, "trim")
            for side in (-1, 1):
                _box(solid, side * porch_width * 0.43, 0, d / 2 + depth * 0.85,
                     0.12, door_height, 0.12, trim, "trim")

    if roof == "gable":
        _gable(solid, 0, body_h, 0, w, d, roof_h, trim, "trim")
        tile = shade_color(trim, 0.84)
        for sign in (-1, 1):
            for row in range(1, 6):
                z0, z1 = sign * d / 2 * (row / 6), sign * d / 2 * (row / 6 + 0.018)
                y0 = body_h + roof_h * (1 - abs(z0) / (d / 2)) + 0.012
                y1 = body_h + roof_h * (1 - abs(z1) / (d / 2)) + 0.012
                a, b, c1, d1 = (-w/2, y0, z0), (w/2, y0, z0), (w/2, y1, z1), (-w/2, y1, z1)
                if sign < 0:
                    solid.quad(a, b, c1, d1, tile, "trim")
                else:
                    solid.quad(b, a, d1, c1, tile, "trim")
        _box(solid, w * 0.24, body_h + roof_h * 0.65, 0, w * 0.09, roof_h * 0.3, d * 0.1, body, "body")
    elif roof == "hip":
        x0, x1 = -w / 2, w / 2
        z0, z1 = -d / 2, d / 2
        ridge = (0.0, body_h + roof_h, 0.0)
        corners = ((x0, body_h, z0), (x1, body_h, z0), (x1, body_h, z1), (x0, body_h, z1))
        for index in range(4):
            solid.tri(corners[(index + 1) % 4], corners[index], ridge, trim, "trim")
    elif roof == "shed":
        solid.quad(
            (w / 2, body_h, -d / 2),
            (-w / 2, body_h, -d / 2),
            (-w / 2, body_h + roof_h, d / 2),
            (w / 2, body_h + roof_h, d / 2),
            trim,
            "trim",
        )
    else:
        deck = body_h + max(0.08, h * 0.035)
        _box(solid, 0, body_h, 0, w, deck - body_h, d, trim, "trim")
        parapet_h = min(0.65, h * 0.055)
        rim = min(0.28, w * 0.025, d * 0.025)
        for sign in (-1, 1):
            _box(solid, 0, deck, sign * (d - rim) / 2, w, parapet_h, rim, body, "body")
            _box(solid, sign * (w - rim) / 2, deck, 0, rim, parapet_h, d - rim * 2, body, "body")
        if w >= 5 and d >= 5:
            _box(solid, w * 0.18, deck, -d * 0.15, w * 0.19, parapet_h * 0.8,
                 d * 0.22, shade_color(trim, 0.8), "trim")

    if style == "futuristic":
        fin_width = max(0.06, min(w * 0.025, 0.35))
        for x in (-w * 0.46, w * 0.46):
            _box(glow, x, 0, d / 2 + 0.018, fin_width, body_h, 0.035, glow_c, "glow")
    if params.get("detail_version") == 3:
        pier = min(0.25, w * 0.02)
        for sx in (-1, 1):
            for sz in (-1, 1):
                _box(solid, sx * (w / 2 - pier / 2), base_h, sz * (d / 2 + 0.035),
                     pier, body_h - base_h, 0.12, shade_color(body, 0.85), "body")
        if style == "modern" and h >= 8 and int(_num(params, "seed", 0)) % 3 == 0:
            depth = min(0.85, d * 0.08)
            for row in range(1, rows):
                y = body_h * 0.22 + body_h * 0.62 * (row + 0.5) / rows - window_height / 2
                _box(solid, 0, y - 0.13, d / 2 + depth / 2, w * 0.72, 0.11, depth,
                     shade_color(trim, 0.8), "trim")
                _box(solid, 0, y + 0.7, d / 2 + depth - 0.04, w * 0.72, 0.045, 0.06, trim, "trim")
                for sx in (-1, 0, 1):
                    _box(solid, sx * w * 0.35, y - 0.02, d / 2 + depth - 0.04,
                         0.045, 0.72, 0.045, trim, "trim")
        if has_door and style != "futuristic":
            door_width = w * (0.42 if style == "industrial" else 0.2)
            door_height = min(body_h * 0.58, h * (0.52 if style == "industrial" else 0.28))
            _box(solid, door_width * 0.27, door_height * 0.4, d / 2 + 0.13, 0.035,
                 door_height * 0.23, 0.05, trim, "trim")


def _build_hall_industrial(
    solid: MeshData, glow: MeshData, params: dict[str, Any], c: dict[str, str], w: float, h: float, d: float
) -> None:
    body, trim, glow_c = c["body"], c["trim"], c["glow"]
    body_h = h * 0.66
    _box(solid, 0, 0, 0, w, body_h, d, body, "body")
    _gable(solid, 0, body_h, 0, w * 1.04, d * 1.02, max(2.0, h * 0.24), trim, "trim")
    bays = int(max(2, _num(params, "bays", 4)))
    for bay in range(bays):
        x = -w / 2 + w * (bay + 0.5) / bays
        _box(glow, x, body_h * 0.12, d / 2 + 0.06, (w / bays) * 0.7, body_h * 0.55, 0.12, glow_c, "glow")
        _box(solid, x, 0, d / 2 + 0.2, (w / bays) * 0.86, 0.4, 0.35, trim, "trim")
        _box(glow, x, body_h + 0.16, -d * 0.16, (w / bays) * 0.42, 0.22, d * 0.5, glow_c, "glow")
    vents = int(max(1, _num(params, "vents", 3)))
    for index in range(vents):
        x = -w * 0.3 + w * 0.6 * index / max(1, vents - 1)
        _cylinder(solid, x, body_h + h * 0.18, -d * 0.1, w * 0.03, w * 0.03, h * 0.16, trim, 6, "trim")
        _cylinder(glow, x, body_h + h * 0.34, -d * 0.1, w * 0.032, w * 0.02, 0.12, glow_c, 6, "glow")
    if _flag(params, "chimney"):
        _cylinder(solid, w * 0.38, body_h, -d * 0.3, w * 0.04, w * 0.03, h * 0.4, trim, 7, "trim")
        _cylinder(glow, w * 0.38, body_h + h * 0.4, -d * 0.3, w * 0.055, w * 0.03, 0.45, glow_c, 7, "glow")
    _box(solid, 0, 0.2, d / 2 + 0.28, w * 0.24, body_h * 0.55, 0.4, trim, "trim")
    glow.quad(
        (-w * 0.06, 0.5, d / 2 + 0.5),
        (w * 0.06, 0.5, d / 2 + 0.5),
        (w * 0.06, body_h * 0.45, d / 2 + 0.5),
        (-w * 0.06, body_h * 0.45, d / 2 + 0.5),
        glow_c,
        "glow",
    )
    _box(solid, 0, body_h + h * 0.24, d * 0.02, w * 0.18, 0.5, 0.1, trim, "trim")


def _build_pavilion(
    solid: MeshData, glow: MeshData, params: dict[str, Any], c: dict[str, str], w: float, h: float, d: float
) -> None:
    body, trim, glow_c = c["body"], c["trim"], c["glow"]
    base_h = min(0.5, h * 0.08)
    _box(solid, 0, 0, 0, w * 1.08, base_h, d * 1.08, trim, "trim")
    body_h = h * 0.52
    _box(solid, 0, base_h, 0, w, body_h, d, body, "body")
    _gable(solid, 0, base_h + body_h, 0, w * 1.25, d * 1.25, h * 0.28, trim, "trim")
    glow.quad(
        (-w * 0.11, base_h + 0.5, d / 2 + 0.04),
        (w * 0.11, base_h + 0.5, d / 2 + 0.04),
        (w * 0.11, base_h + body_h * 0.62, d / 2 + 0.04),
        (-w * 0.11, base_h + body_h * 0.62, d / 2 + 0.04),
        glow_c,
        "glow",
    )
    for sx in (-1, 1):
        glow.quad(
            (sx * w * 0.36 - w * 0.08, base_h + body_h * 0.34, d / 2 + 0.04),
            (sx * w * 0.36 + w * 0.08, base_h + body_h * 0.34, d / 2 + 0.04),
            (sx * w * 0.36 + w * 0.08, base_h + body_h * 0.66, d / 2 + 0.04),
            (sx * w * 0.36 - w * 0.08, base_h + body_h * 0.66, d / 2 + 0.04),
            glow_c,
            "glow",
        )
    _box(solid, 0, base_h + body_h * 0.62, d / 2 + 1.15, w * 0.8, 0.16, 2.3, trim, "trim")
    for sx in (-1, 1):
        _box(solid, sx * w * 0.33, base_h, d / 2 + 2.1, 0.18, body_h * 0.62, 0.18, trim, "trim")
    if _flag(params, "chimney"):
        _box(solid, w * 0.3, base_h + body_h, -d * 0.2, w * 0.08, h * 0.24, d * 0.08, trim, "trim")
        _box(glow, w * 0.3, base_h + body_h + h * 0.24 - 0.1, -d * 0.2, w * 0.1, 0.12, d * 0.1, glow_c, "glow")
    _box(solid, 0, base_h + body_h + h * 0.28, 0, w * 1.26, 0.12, 0.32, trim, "trim")


# ----------------------------------------------------------------- vegetation
def _build_ground_foliage(solid: MeshData, params: dict[str, Any], c: dict[str, str],
                          w: float, h: float, d: float, archetype: str) -> None:
    seed = int(_num(params, "seed", 0))
    detail = int(max(4, min(24, _num(params, "detail", 12))))
    for i in range(detail):
        angle = TAU * (i * 0.61803398875 + (seed % 17) / 17)
        radius = 0.15 + 0.35 * ((i * 37 + seed) % 100) / 100
        x, z = math.cos(angle) * w * radius, math.sin(angle) * d * radius
        color = shade_color(c["trim"], 0.78 + ((i * 23 + seed) % 40) / 100)
        if archetype == "grass_tuft":
            dx, dz = -math.sin(angle) * w * 0.025, math.cos(angle) * d * 0.025
            tip = (x * 1.4, h * (0.55 + ((i * 19 + seed) % 45) / 100), z * 1.4)
            left, right = (x - dx, 0, z - dz), (x + dx, 0, z + dz)
            mid_left = (x * 1.12 - dx * 0.7, tip[1] * 0.55, z * 1.12 - dz * 0.7)
            mid_right = (x * 1.12 + dx * 0.7, tip[1] * 0.55, z * 1.12 + dz * 0.7)
            solid.tri(left, right, mid_right, color, "foliage")
            solid.tri(left, mid_right, mid_left, color, "foliage")
            solid.tri(mid_left, mid_right, tip, color, "foliage")
        else:
            _sphere(solid, x, h * 0.25, z, w * 0.16, h * 0.3, d * 0.16, color, 6, 3, "foliage")


def _build_pine(solid: MeshData, params: dict[str, Any], c: dict[str, str], w: float, h: float) -> None:
    body, trim = c["body"], c["trim"]
    _cylinder(solid, 0, 0, 0, w * 0.05, w * 0.03, h * 0.72, body, 6, "body")
    layers = int(max(3, _num(params, "layers", 5)))
    segments = int(max(5, _num(params, "segments", 8)))
    variation = ((_num(params, "seed", 0) % 17) - 8) / 100 if "detail" in params else 0
    for layer in range(layers):
        t = layer / max(1, layers - 1)
        y = h * (0.16 + t * 0.62)
        radius = w * 0.52 * (1 - t * 0.72) * (1 + variation * t)
        colour = trim if layer % 2 == 0 else shade_color(trim, 0.72)
        _cone(solid, 0, y, 0, radius, h * (0.34 - t * 0.08), colour, segments, "foliage")
    for index in range(4):
        angle = TAU * index / 4 + 0.4
        _beam(
            solid,
            (0, h * 0.24, 0),
            (math.cos(angle) * w * 0.34, h * 0.36, math.sin(angle) * w * 0.34),
            w * 0.018,
            body,
            4,
            "body",
        )
    _cone(solid, 0, h * 0.82, 0, w * 0.1, h * 0.18, shade_color(trim, 1.18), 6, "foliage")


def _build_broadleaf(solid: MeshData, params: dict[str, Any], c: dict[str, str], w: float, h: float) -> None:
    body, trim = c["body"], c["trim"]
    phase = (_num(params, "seed", 0) % 19) / 19 if "detail" in params else 0
    _cylinder(solid, 0, 0, 0, w * 0.07, w * 0.045, h * 0.48, body, 7, "body")
    branches = int(max(3, _num(params, "branches", 4)))
    for index in range(branches):
        angle = TAU * index / branches + 0.2 + phase
        _beam(
            solid,
            (0, h * 0.4, 0),
            (math.cos(angle) * w * 0.3, h * 0.7, math.sin(angle) * w * 0.3),
            w * 0.035,
            body,
            5,
            "body",
        )
    canopy = int(max(4, _num(params, "canopy", 6)))
    for index in range(canopy):
        angle = TAU * index / canopy + 0.15 + phase
        radius = w * (0.14 + ((index * 37) % 100) / 100 * 0.16)
        if index % 3 == 0:
            colour = shade_color(trim, 0.82)
        elif index % 3 == 1:
            colour = trim
        else:
            colour = shade_color(trim, 1.12)
        _sphere(
            solid,
            math.cos(angle) * w * 0.24,
            h * (0.66 + ((index * 23) % 100) / 100 * 0.26),
            math.sin(angle) * w * 0.24,
            radius,
            radius * 0.85,
            radius,
            colour,
            7,
            4,
            "foliage",
        )


def _build_palm(solid: MeshData, params: dict[str, Any], c: dict[str, str], w: float, h: float) -> None:
    body, trim = c["body"], c["trim"]
    lean = _num(params, "lean", 0.08)
    segments = 7
    for index in range(segments):
        t0, t1 = index / segments, (index + 1) / segments
        x0, x1 = lean * h * t0 * t0, lean * h * t1 * t1
        _cylinder(
            solid,
            x0,
            h * 0.78 * t0,
            0,
            w * 0.045 * (1 - t0 * 0.4),
            w * 0.045 * (1 - t1 * 0.4),
            h * 0.78 / segments,
            body,
            6,
            "body",
        )
        _box(
            solid,
            x1,
            h * 0.78 * t1 - 0.05,
            0,
            w * 0.09 * (1 - t1 * 0.4),
            0.12,
            w * 0.09 * (1 - t1 * 0.4),
            shade_color(body, 0.86),
            "body",
        )
    # The last trunk cylinder is centred at x0 of the final segment. Its top has
    # y = 0.78 h, so the crown sits there instead of floating off to one side.
    top_x = lean * h * ((segments - 1) / segments) ** 2
    top_y = h * 0.78
    fronds = int(max(8, _num(params, "fronds", 11)))
    for index in range(fronds):
        angle = TAU * index / fronds + 0.1
        droop = 0.08 + ((index * 17) % 100) / 100 * 0.16
        tip = (top_x + math.cos(angle) * w * 0.65, top_y - h * droop, math.sin(angle) * w * 0.65)
        colour = trim if index % 2 == 0 else shade_color(trim, 0.78)
        _beam(solid, (top_x, top_y, 0), tip, w * 0.038, colour, 4, "foliage")
        perp_x, perp_z = -math.sin(angle) * w * 0.13, math.cos(angle) * w * 0.13
        solid.quad(
            (top_x + perp_x, top_y, perp_z),
            (top_x - perp_x, top_y, -perp_z),
            (tip[0] - perp_x * 0.18, tip[1], tip[2] - perp_z * 0.18),
            (tip[0] + perp_x * 0.18, tip[1], tip[2] + perp_z * 0.18),
            colour,
            "foliage",
        )
        _beam(
            solid,
            tip,
            (tip[0] + math.cos(angle + 0.5) * w * 0.18, tip[1] - h * 0.06, tip[2] + math.sin(angle + 0.5) * w * 0.18),
            w * 0.018,
            trim,
            3,
            "foliage",
        )
    for index in range(3):
        angle = TAU * index / 3
        _sphere(
            solid,
            top_x + math.cos(angle) * 0.3,
            top_y - 0.32,
            math.sin(angle) * 0.3,
            0.23,
            0.23,
            0.23,
            shade_color(body, 0.8),
            6,
            3,
            "body",
        )


def _build_dead_tree(solid: MeshData, params: dict[str, Any], c: dict[str, str], w: float, h: float) -> None:
    body = c["body"]
    _cylinder(solid, 0, 0, 0, w * 0.06, w * 0.03, h * 0.8, body, 6, "body")
    branches = int(max(4, _num(params, "branches", 6)))
    for index in range(branches):
        angle = TAU * index / branches + 0.3
        start_y = h * (0.3 + 0.5 * (index / max(1, branches)))
        end = (
            math.cos(angle) * w * 0.46,
            start_y + h * (0.08 + ((index * 29) % 100) / 100 * 0.16),
            math.sin(angle) * w * 0.46,
        )
        _beam(solid, (0, start_y, 0), end, w * 0.028, body, 4, "body")
        if index % 2 == 0:
            _beam(solid, end, (end[0] * 1.3, end[1] + h * 0.08, end[2] * 1.2), w * 0.016, body, 3, "body")
    _cylinder(solid, 0, h * 0.78, 0, w * 0.02, w * 0.01, h * 0.18, body, 4, "body")


# ---------------------------------------------------------------------- props
def _build_streetlight(
    solid: MeshData, glow: MeshData, params: dict[str, Any], c: dict[str, str], w: float, h: float
) -> None:
    body, trim, glow_c = c["body"], c["trim"], c["glow"]
    _cylinder(solid, 0, 0, 0, w * 0.5, w * 0.34, 0.3, trim, 8, "trim")
    _cylinder(solid, 0, 0.3, 0, w * 0.22, w * 0.12, h * 0.94, body, 7, "body")
    _box(solid, 0, h * 0.9, 0.42, 0.16, 0.16, 0.95, body, "body")
    _box(solid, 0, h * 0.84, 0.98, 0.46, 0.2, 0.58, trim, "trim")
    _box(glow, 0, h * 0.8, 0.98, 0.3, 0.06, 0.4, glow_c, "glow")
    if _flag(params, "banner"):
        _box(solid, 0.22, h * 0.55, 0, 0.06, 1.6, 0.8, trim, "trim")
        glow.quad(
            (0.26, h * 0.6, -0.22),
            (0.26, h * 0.6, 0.22),
            (0.26, h * 0.78, 0.22),
            (0.26, h * 0.78, -0.22),
            glow_c,
            "glow",
        )


def _build_vehicle(
    solid: MeshData, glow: MeshData, params: dict[str, Any], c: dict[str, str], w: float, h: float, d: float
) -> None:
    body, trim, glass, glow_c = c["body"], c["trim"], c["glass"], c["glow"]
    van = _text(params, "type", "car") == "van"
    _box(solid, 0, h * 0.16, 0, w, h * (0.5 if van else 0.36), d * 0.96, body, "body")
    if van:
        _box(solid, 0, h * 0.66, -d * 0.04, w * 0.92, h * 0.3, d * 0.7, body, "body")
        glow.quad(
            (-w * 0.32, h * 0.72, d * 0.32),
            (w * 0.32, h * 0.72, d * 0.32),
            (w * 0.32, h * 0.88, d * 0.32),
            (-w * 0.32, h * 0.88, d * 0.32),
            glow_c,
            "glow",
        )
    else:
        _box(solid, 0, h * 0.48, -d * 0.04, w * 0.76, h * 0.3, d * 0.5, glass, "glass")
        _box(solid, 0, h * 0.15, d * 0.44, w * 0.6, h * 0.22, 0.5, shade_color(body, 1.1), "body")
        _box(solid, 0, h * 0.45, -d * 0.34, w * 0.7, h * 0.12, d * 0.2, shade_color(body, 0.9), "body")
    for sx in (-1, 1):
        for sz in (-1, 1):
            _beam(
                solid,
                (sx * w * 0.44 - 0.12, h * 0.2, sz * d * 0.3),
                (sx * w * 0.44 + 0.12, h * 0.2, sz * d * 0.3),
                h * 0.17,
                glass,
                7,
                "glass",
            )
            _beam(
                solid,
                (sx * w * 0.44 - 0.13, h * 0.2, sz * d * 0.3),
                (sx * w * 0.44 + 0.13, h * 0.2, sz * d * 0.3),
                h * 0.1,
                body,
                6,
                "body",
            )
    if params.get("detail_version") != 3:
        _box(glow, 0, h * 0.26, d * 0.5, w * 0.56, h * 0.1, 0.05, glow_c, "glow")
    _box(glow, w * 0.32, h * 0.26, -d * 0.49, w * 0.16, h * 0.09, 0.05, trim, "glow")
    _box(glow, -w * 0.32, h * 0.26, -d * 0.49, w * 0.16, h * 0.09, 0.05, trim, "glow")


def _build_neon_sign(
    solid: MeshData, glow: MeshData, params: dict[str, Any], c: dict[str, str], w: float, h: float, d: float
) -> None:
    body, trim, glow_c = c["body"], c["trim"], c["glow"]
    for sx in (-1, 1):
        _box(solid, sx * w * 0.34, 0, 0, 0.14, h * 0.9, 0.14, body, "body")
    _box(solid, 0, h * 0.32, 0, w, h * 0.5, d * 0.32, trim, "trim")
    bars = int(max(2, _num(params, "bars", 3)))
    for index in range(bars):
        y = h * (0.38 + index * 0.13)
        _box(glow, 0, y, d * 0.18, w * 0.82, 0.1, 0.05, glow_c, "glow")
    _box(glow, 0, h * 0.82, 0, w * 1.04, 0.08, d * 0.4, glow_c, "glow")
    _box(solid, 0, h * 0.8, 0, w * 1.04, 0.12, d * 0.4, trim, "trim")


def _build_billboard(
    solid: MeshData, glow: MeshData, params: dict[str, Any], c: dict[str, str], w: float, h: float, d: float
) -> None:
    body, trim, glass, glow_c = c["body"], c["trim"], c["glass"], c["glow"]
    for sx in (-1, 1):
        _cylinder(solid, sx * w * 0.32, 0, 0, 0.2, 0.14, h * 0.78, body, 6, "body")
    _box(solid, 0, h * 0.32, 0, w, h * 0.5, d * 0.22, glass, "glass")
    _box(solid, 0, h * 0.32, d * 0.12, w * 1.04, 0.12, 0.1, trim, "trim")
    _box(solid, 0, h * 0.78, 0.06, w * 1.04, 0.1, 0.16, trim, "trim")
    glow.quad(
        (-w * 0.42, h * 0.36, d * 0.14),
        (w * 0.42, h * 0.36, d * 0.14),
        (w * 0.42, h * 0.68, d * 0.14),
        (-w * 0.42, h * 0.68, d * 0.14),
        glow_c,
        "glow",
    )
    _box(glow, 0, h * 0.8, 0.12, w * 1.02, 0.06, 0.06, glow_c, "glow")
    if _flag(params, "catwalk"):
        _box(solid, 0, h * 0.34, d * 0.34, w * 0.9, 0.08, 0.5, trim, "trim")
        for index in range(-2, 3):
            _box(solid, index * w * 0.18, h * 0.34, d * 0.55, 0.05, 0.7, 0.05, trim, "trim")


def _build_bench(solid: MeshData, params: dict[str, Any], c: dict[str, str], w: float, h: float, d: float) -> None:
    body, trim = c["body"], c["trim"]
    slats = int(max(3, _num(params, "slats", 4)))
    for index in range(slats):
        _box(solid, 0, h * (0.38 + index * 0.055), -d * 0.3 + index * d * 0.17, w, 0.07, d * 0.13, trim, "trim")
    _box(solid, 0, h * 0.55, -d * 0.48, w, h * 0.34, 0.08, shade_color(trim, 0.9), "trim")
    for sx in (-1, 1):
        _box(solid, sx * w * 0.42, 0, 0, 0.12, h * 0.48, d * 0.86, body, "body")
        _box(solid, sx * w * 0.42, h * 0.5, -d * 0.44, 0.1, h * 0.4, 0.1, body, "body")


def _build_planter(
    solid: MeshData, glow: MeshData, params: dict[str, Any], c: dict[str, str], w: float, h: float, d: float
) -> None:
    body, trim, glow_c = c["body"], c["trim"], c["glow"]
    _box(solid, 0, 0, 0, w, h * 0.42, d, body, "body")
    _box(solid, 0, h * 0.38, 0, w * 1.06, 0.12, d * 1.06, trim, "trim")
    for index in range(3):
        angle = TAU * index / 3
        _sphere(
            solid,
            math.cos(angle) * w * 0.18,
            h * 0.62,
            math.sin(angle) * d * 0.18,
            w * 0.28,
            h * 0.32,
            d * 0.28,
            trim if index % 2 else shade_color(trim, 0.82),
            7,
            4,
            "foliage",
        )
    flowers = int(max(3, _num(params, "flowers", 5)))
    for index in range(flowers):
        angle = TAU * index / flowers
        _sphere(
            glow,
            math.cos(angle) * w * 0.24,
            h * 0.82,
            math.sin(angle) * d * 0.24,
            0.08,
            0.08,
            0.08,
            glow_c,
            5,
            3,
            "glow",
        )


def _build_crate(solid: MeshData, params: dict[str, Any], c: dict[str, str], w: float, h: float, d: float) -> None:
    body, trim = c["body"], c["trim"]
    _box(solid, 0, 0, 0, w, h, d, body, "body")
    for sx in (-1, 1):
        for sz in (-1, 1):
            _box(solid, sx * w * 0.46, 0, sz * d * 0.46, 0.08, h, 0.08, trim, "trim")
    _box(solid, 0, h * 0.47, d * 0.5, w * 0.96, 0.08, 0.06, trim, "trim")
    _box(solid, 0, h * 0.47, -d * 0.5, w * 0.96, 0.08, 0.06, trim, "trim")
    if _flag(params, "braces"):
        _beam(solid, (-w * 0.44, h * 0.1, d * 0.5), (w * 0.44, h * 0.9, d * 0.5), 0.035, trim, 3, "trim")
        _beam(solid, (w * 0.44, h * 0.1, -d * 0.5), (-w * 0.44, h * 0.9, -d * 0.5), 0.035, trim, 3, "trim")


def _build_vending(
    solid: MeshData, glow: MeshData, params: dict[str, Any], c: dict[str, str], w: float, h: float, d: float
) -> None:
    body, trim, glass, glow_c = c["body"], c["trim"], c["glass"], c["glow"]
    _box(solid, 0, 0, 0, w, h, d, body, "body")
    _box(solid, 0, h * 0.18, d * 0.5, w * 0.82, h * 0.62, 0.05, glass, "glass")
    rows = int(max(2, _num(params, "rows", 3)))
    for row in range(rows):
        _box(glow, 0, h * (0.24 + row * 0.18), d * 0.53, w * 0.72, 0.06, 0.04, glow_c, "glow")
    _box(solid, w * 0.34, h * 0.55, d * 0.53, w * 0.14, h * 0.24, 0.04, trim, "trim")
    _box(solid, 0, 0, 0, w * 1.02, 0.1, d * 1.02, trim, "trim")
    _box(glow, 0, h * 0.06, d * 0.52, w * 0.26, 0.05, 0.03, glow_c, "glow")


def _build_dumpster(solid: MeshData, params: dict[str, Any], c: dict[str, str], w: float, h: float, d: float) -> None:
    body, trim, glass = c["body"], c["trim"], c["glass"]
    _box(solid, 0, 0, 0, w, h * 0.78, d, body, "body")
    _box(solid, 0, h * 0.78, 0, w * 1.02, h * 0.12, d * 1.02, trim, "trim")
    _box(solid, 0, h * 0.9, -d * 0.06, w * 0.96, 0.1, d * 0.9, body, "body")
    for sx in (-1, 1):
        _cylinder(solid, sx * w * 0.3, 0, d * 0.36, h * 0.09, h * 0.09, 0.1, glass, 6, "glass")
        _box(solid, sx * w * 0.5, h * 0.5, 0, 0.06, 0.12, d * 0.5, trim, "trim")
    for index in range(int(_num(params, "wheels", 2))):
        _cylinder(solid, (1 if index else -1) * w * 0.3, 0.02, -d * 0.34, h * 0.08, h * 0.08, 0.08, glass, 6, "glass")


def _build_antenna(
    solid: MeshData, glow: MeshData, params: dict[str, Any], c: dict[str, str], w: float, h: float, d: float
) -> None:
    body, trim, glow_c = c["body"], c["trim"], c["glow"]
    _box(solid, 0, 0, 0, w * 0.8, h * 0.06, d * 0.8, trim, "trim")
    _cylinder(solid, 0, h * 0.05, 0, w * 0.1, w * 0.04, h * 0.9, body, 6, "body")
    crossbars = int(max(2, _num(params, "crossbars", 3)))
    for index in range(crossbars):
        y = h * (0.35 + index * 0.17)
        _box(solid, 0, y, 0, w * 0.8, 0.06, 0.06, trim, "trim")
        _box(solid, -w * 0.22, y, 0, 0.06, 0.4, 0.06, trim, "trim")
        _box(solid, w * 0.22, y, 0, 0.06, 0.4, 0.06, trim, "trim")
    _cone(solid, w * 0.16, h * 0.6, 0, w * 0.18, h * 0.12, trim, 7, "trim")
    _cylinder(solid, w * 0.16, h * 0.55, 0, 0.05, 0.05, h * 0.1, trim, 4, "trim")
    _sphere(glow, 0, h * 0.97, 0, 0.16, 0.16, 0.16, glow_c, 6, 3, "glow")


def _build_fence(solid: MeshData, params: dict[str, Any], c: dict[str, str], w: float, h: float, d: float) -> None:
    body = c["body"]
    pickets = int(max(2, _num(params, "pickets", 8)))
    posts = max(1, math.floor(w / 2.4 + 0.5))
    for index in range(posts + 1):
        _box(solid, (index / posts - 0.5) * (w - 0.12), 0, 0, 0.12, h, 0.12, shade_color(body, 0.86), "body")
    for level in (0.34, 0.72):
        _box(solid, 0, h * level, -d * 0.2, w, 0.07, 0.04, shade_color(body, 0.92), "body")
    for index in range(pickets):
        _box(solid, ((index + 0.5) / pickets - 0.5) * w, h * 0.1, d * 0.2, 0.09, h * 0.82, 0.03, body, "body")


def _build_bridge(solid: MeshData, params: dict[str, Any], c: dict[str, str], w: float, h: float, d: float) -> None:
    """A plain version of what frontend/src/viewport/pieces/bridges.ts draws, for the cards in the library."""
    body, dark = c["body"], shade_color(c["body"], 0.75)
    parts = max(4, min(24, round(w / 1.5)))
    rise = max(0.0, h - 1.19 - abs(float(params.get("fall") or 0.0)))
    for index in range(parts):
        t = (index + 0.5) / parts * 2 - 1
        y = 0.14 + rise * (1 - t * t)
        _box(solid, t * w / 2, max(0.0, y - 0.2), 0, w / parts, min(y, 0.2), d, body, "body")
        for side in (-1, 1):
            _box(solid, t * w / 2, y + 0.93, side * (d / 2 - 0.06), w / parts, 0.1, 0.1, dark, "trim")
            _box(solid, t * w / 2, y, side * (d / 2 - 0.06), 0.1, 0.95, 0.08, dark, "trim")


def _build_wall(solid: MeshData, params: dict[str, Any], c: dict[str, str], w: float, h: float, d: float) -> None:
    """A plain version of what frontend/src/viewport/pieces/walls.ts draws, for the cards in the library."""
    body, dark = c["body"], shade_color(c["body"], 0.82)
    opening, top = str(params.get("opening", "none")), str(params.get("top", "flat"))
    wide, low, high = {"door": (1.1, 0.0, 2.15), "window": (1.1, 1.0, 2.1), "gate": (3.0, 0.0, 3.2)}.get(
        opening, (0.0, 0.0, 0.0))
    wide, high = min(wide, w * 0.7), min(high, h * 0.88)
    low = min(low, high * 0.5)
    middle = (float(params.get("at", 0.5)) - 0.5) * max(0.0, w - wide - 0.5)
    left, right = middle - wide / 2 + w / 2, w / 2 - middle - wide / 2
    if wide:
        _box(solid, -w / 2 + left / 2, 0, 0, left, h, d, body, "body")
        _box(solid, w / 2 - right / 2, 0, 0, right, h, d, body, "body")
        _box(solid, middle, high, 0, wide, h - high, d, body, "body")
        if low:
            _box(solid, middle, 0, 0, wide, low, d, body, "body")
    else:
        _box(solid, 0, 0, 0, w, h, d, body, "body")
    # A little wider at its foot, whatever it is made of.
    for x, long in ((-w / 2 + left / 2, left), (w / 2 - right / 2, right)) if wide else ((0.0, w),):
        _box(solid, x, 0, 0, long, 0.12, d + 0.04, dark, "body")
    if top in ("cap", "tiles"):
        _box(solid, 0, h * 0.97, 0, w + 0.08, h * 0.03, d + 0.1, dark if top == "cap" else "#a65b42", "trim")
    elif top == "battlements":
        for index in range(max(1, round(w / 1.6))):
            step = w / max(1, round(w / 1.6))
            _box(solid, -w / 2 + (index + 0.5) * step, h, 0, step * 0.55, 0.6, d, dark, "trim")


def _build_creature(
    solid: MeshData, glow: MeshData, params: dict[str, Any], c: dict[str, str], w: float, h: float, d: float
) -> None:
    """A few blocks where the studio models the real body (frontend/src/viewport/creatures)."""
    form, body, dark = KINDS[kind_of(params.get("kind"))].form, c["body"], c["glass"]
    if form == "biped":
        for sign in (-1, 1):
            _box(solid, sign * w * 0.14, 0, 0, w * 0.16, h * 0.48, h * 0.1, dark, "body")
            _box(solid, sign * w * 0.36, h * 0.38, 0, w * 0.12, h * 0.42, h * 0.08, body, "body")
        _box(solid, 0, h * 0.46, 0, w * 0.5, h * 0.38, h * 0.16, body, "body")
        _box(solid, 0, h * 0.86, 0, h * 0.13, h * 0.14, h * 0.14, c["trim"], "trim")
        eyes = (h * 0.93, h * 0.075)
    elif form in ("snake", "blob"):
        _box(solid, 0, 0, -d * 0.1, w * 0.6, h * 0.35, d * 0.8, body, "body")
        _box(solid, 0, h * 0.3, d * 0.28, w * 0.45, h * 0.7, d * 0.3, c["trim"], "trim")
        eyes = (h * 0.85, d * 0.44)
    else:
        for side in (-1, 1):
            for end in (-1, 1):
                out = w * (0.42 if form == "bug" else 0.3)
                _box(solid, side * out, 0, end * d * 0.2, w * 0.1, h * 0.5, w * 0.1, dark, "body")
        _box(solid, 0, h * 0.4, -d * 0.04, w * (0.4 if form == "bug" else 0.7), h * 0.45, d * 0.55, body, "body")
        _box(solid, 0, h * 0.6, d * 0.32, w * 0.4, h * 0.4, d * 0.2, c["trim"], "trim")
        eyes = (h * 0.85, d * 0.43)
    for sign in (-1, 1):
        _box(glow, sign * w * 0.08, eyes[0], eyes[1], w * 0.05, h * 0.03, 0.02, c["glow"], "glow")


GAME_PIECES = ("door", "platform", "coin", "button", "flag", "signpost", "block", "ball", "barrel", "golem",
               "wraith")
# Things made of iron, each as boxes: where the middle of its foot is, and how wide, high and deep it is, in shares of
# the whole. The studio models them in frontend/src/viewport/relics.
RELICS: dict[str, tuple[tuple[str, float, float, float, float, float, float], ...]] = {
    "anvil": (("body", 0.05, 0, 0, 0.5, 0.2, 1), ("body", 0.05, 0.2, 0, 0.28, 0.38, 0.6),
              ("body", 0.08, 0.58, 0, 0.62, 0.42, 0.72), ("body", -0.36, 0.7, 0, 0.28, 0.24, 0.5)),
    "hammer": (("trim", 0, 0, 0, 0.1, 0.8, 0.2), ("body", 0, 0.72, 0, 1, 0.28, 1)),
    "axe": (("trim", 0, 0, 0, 0.07, 1, 0.5), ("body", 0.26, 0.62, 0, 0.48, 0.34, 0.5),
            ("body", -0.26, 0.62, 0, 0.48, 0.34, 0.5)),
    "sword": (("body", 0, 0, 0, 0.22, 0.76, 0.3), ("body", 0, 0.76, 0, 1, 0.04, 0.9),
              ("trim", 0, 0.8, 0, 0.12, 0.2, 0.5)),
    "spear": (("body", 0, 0, 0, 1, 0.14, 0.4), ("trim", 0, 0.14, 0, 0.24, 0.86, 0.5)),
    "anchor": (("body", 0, 0.05, 0, 0.12, 0.85, 0.24), ("body", 0, 0, 0, 0.7, 0.14, 0.24),
               ("body", -0.42, 0.1, 0, 0.14, 0.25, 0.3), ("body", 0.42, 0.1, 0, 0.14, 0.25, 0.3),
               ("trim", 0, 0.78, 0, 0.2, 0.07, 1)),
    "bell": (("body", 0, 0, 0, 1, 0.18, 1), ("body", 0, 0.18, 0, 0.72, 0.62, 0.72),
             ("body", 0, 0.8, 0, 0.24, 0.2, 0.2)),
}


def _build_game_piece(
    solid: MeshData, glow: MeshData, archetype: str, c: dict[str, str], w: float, h: float, d: float
) -> None:
    """Plain versions of the pieces in frontend/src/viewport/pieces, for the cards in the library."""
    body, dark = c["body"], shade_color(c["body"], 0.6)
    if archetype == "door":
        for sign in (-1, 1):
            _box(solid, sign * w * 0.45, 0, 0, w * 0.1, h, d, dark, "body")
        _box(solid, 0, h * 0.95, 0, w, h * 0.05, d, dark, "body")
        _box(solid, 0, h * 0.02, 0, w * 0.8, h * 0.93, d * 0.5, body, "body")
        for level in (0.16, 0.78):
            _box(solid, -w * 0.04, h * level, 0, w * 0.7, h * 0.03, d * 0.62, "#2b2e33", "trim")
        _box(solid, w * 0.3, h * 0.45, d * 0.32, w * 0.08, h * 0.06, d * 0.2, "#c8a24e", "trim")
    elif archetype == "platform":
        _box(solid, 0, h * 0.1, 0, w, h * 0.8, d, "#4b525a", "trim")
        for index in range(5):
            _box(solid, 0, h * 0.9, (index / 5 - 0.4) * d * 0.96, w * 0.94, h * 0.1, d * 0.17, body, "body")
    elif archetype == "coin":
        radius = min(w / 2, h * 0.42)
        for index in range(20):
            a, b = TAU * index / 20, TAU * (index + 1) / 20
            rim = [(math.cos(t) * radius, h - radius + math.sin(t) * radius) for t in (a, b)]
            for side in (-1, 1):
                solid.tri((0, h - radius, side * d / 2), (*rim[0], side * d / 2), (*rim[1], side * d / 2), body, "body")
            solid.tri((*rim[0], -d / 2), (*rim[1], -d / 2), (*rim[1], d / 2), dark, "trim")
            solid.tri((*rim[0], -d / 2), (*rim[1], d / 2), (*rim[0], d / 2), dark, "trim")
    elif archetype == "button":
        _box(solid, 0, 0, 0, w, h * 0.05, d, "#33383e", "trim")
        _box(solid, 0, h * 0.05, 0, w * 0.62, h * 0.73, d * 0.62, "#5a6169", "trim")
        _box(solid, 0, h * 0.78, 0, w * 0.92, h * 0.1, d * 0.92, "#33383e", "trim")
        _cylinder(solid, 0, h * 0.88, 0, w * 0.3, w * 0.24, h * 0.1, body, 14, "body")
    elif archetype == "flag":
        x = -w / 2 + 0.09
        _cylinder(solid, x, 0, 0, min(0.24, d / 2), min(0.24, d / 2), 0.1, "#a7a39a", 10, "trim")
        _cylinder(solid, x, 0.1, 0, 0.035, 0.026, h - 0.14, "#d9dde1", 8, "trim")
        for column in range(6):
            for row in range(4):
                color = "#1b1d21" if (column + row) % 2 else "#f3f1ea"
                _box(solid, x + 0.03 + (column + 0.5) * w * 0.14, h * (0.93 - (row + 1) * 0.075), 0,
                     w * 0.14, h * 0.075, 0.02, color, "body")
    elif archetype == "signpost":
        _box(solid, 0, 0, -d * 0.4, 0.11, h * 0.97, d * 0.3, dark, "body")
        for index in range(3):
            _box(solid, 0, h * (0.52 + index * 0.16), 0, w, h * 0.155, d * 0.4, body, "body")
        _box(solid, 0, h * 0.75, d * 0.21, w * 0.7, h * 0.03, 0.01, "#2a1d12", "trim")
    elif archetype == "ball":
        rows, sides = 8, 12

        def on(row: int, side: int) -> tuple[float, float, float]:
            down, turn = math.pi * row / rows, TAU * side / sides
            return (math.sin(down) * math.cos(turn) * w / 2, h / 2 + math.cos(down) * h / 2,
                    math.sin(down) * math.sin(turn) * d / 2)

        for row in range(rows):
            for side in range(sides):
                stripe = side // 2 % 2 or row in (0, rows - 1)
                color, slot = (c["trim"], "trim") if stripe else (body, "body")
                a, b, e, f = on(row, side), on(row, side + 1), on(row + 1, side + 1), on(row + 1, side)
                if row:
                    solid.tri(a, b, e, color, slot)
                if row < rows - 1:
                    solid.tri(a, e, f, color, slot)
    elif archetype == "barrel":
        radius = min(w, d) / 2
        wide = [0.84, 0.95, 1.0, 1.0, 0.95, 0.84]
        for index in range(5):
            _cylinder(solid, 0, h * index / 5, 0, radius * wide[index], radius * wide[index + 1], h / 5,
                      shade_color(body, 0.94 + index % 2 * 0.1), 14, "body")
        for level in (0.06, 0.28, 0.66, 0.88):
            _cylinder(solid, 0, h * level, 0, radius * 1.02, radius * 1.02, h * 0.05, c["trim"], 14, "trim")
    elif archetype == "golem":
        for sign in (-1, 1):
            _box(solid, sign * w * 0.13, 0, 0, w * 0.17, h * 0.1, d * 0.6, dark, "body")
            _box(solid, sign * w * 0.13, h * 0.1, 0, w * 0.14, h * 0.27, d * 0.36, body, "body")
            _box(solid, sign * w * 0.38, h * 0.18, d * 0.06, w * 0.2, h * 0.36, d * 0.5, shade_color(body, 0.9), "body")
            _box(solid, sign * w * 0.34, h * 0.54, 0, w * 0.18, h * 0.28, d * 0.46, body, "body")
        _box(solid, 0, h * 0.34, 0, w * 0.32, h * 0.18, d * 0.5, dark, "body")
        _box(solid, 0, h * 0.5, 0, w * 0.52, h * 0.36, d * 0.72, body, "body")
        _box(solid, 0, h * 0.72, d * 0.3, w * 0.2, h * 0.16, d * 0.4, shade_color(body, 0.85), "body")
        _box(glow, 0, h * 0.58, d * 0.36, w * 0.09, h * 0.09, d * 0.06, c["glow"], "glow")
    elif archetype == "wraith":
        radius = min(w, d) / 2
        for low, high, wide, narrow, color in (
                (0.05, 0.42, 0.84, 0.44, dark), (0.42, 0.72, 0.44, 0.62, body), (0.62, 0.77, 0.74, 0.20, dark),
                (0.74, 0.86, 0.26, 0.36, body), (0.86, 0.93, 0.36, 0.06, body)):
            _cylinder(solid, 0, h * low, 0, radius * wide, radius * narrow, h * (high - low), color, 14, "body")
        _box(solid, 0, h * 0.77, d * 0.22, w * 0.12, h * 0.12, d * 0.06, "#b9ad95", "trim")
        for sign in (-1, 1):
            _box(glow, sign * w * 0.03, h * 0.845, d * 0.25, w * 0.035, h * 0.008, d * 0.02, c["glow"], "glow")
            _box(solid, sign * w * 0.36, h * 0.42, d * 0.05, w * 0.1, h * 0.28, d * 0.14, dark, "body")
        for index in range(7):
            turn = math.radians(-120 + index * 40)
            _box(solid, math.sin(turn) * w * 0.28, h * 0.845 + math.cos(turn) * h * 0.15, -d * 0.14,
                 w * 0.035, h * 0.05, d * 0.02, "#4a4d52", "trim")
    elif archetype in RELICS:
        for slot, x, y, z, wide, high, deep in RELICS[archetype]:
            _box(solid, x * w, y * h, z * d, wide * w, high * h, deep * d, c[slot], slot)
    elif archetype == "cannonball":
        for index in range(6):
            low, high = math.pi * index / 6, math.pi * (index + 1) / 6
            _cylinder(solid, 0, h * (1 - math.cos(low)) / 2, 0, w / 2 * math.sin(low), w / 2 * math.sin(high),
                      h * (math.cos(low) - math.cos(high)) / 2, body, 14, "body")
    else:
        _box(solid, 0, 0, 0, w, h * 0.94, d, body, "body")
        _box(solid, 0, h * 0.94, 0, w * 0.94, h * 0.06, d * 0.94, shade_color(body, 1.1), "body")


# ---------------------------------------------------------------------- entry
def _add_street_details(
    solid: MeshData, glow: MeshData, archetype: str, w: float, h: float, d: float, c: dict[str, str]
) -> None:
    dark = shade_color(c["body"], 0.65)
    if archetype == "vehicle":
        for sign in (-1, 1):
            _box(solid, sign * w * 0.36, h * 0.25, d * 0.49, w * 0.23, h * 0.17, 0.08, dark, "body")
            _box(glow, sign * w * 0.36, h * 0.28, d * 0.5 + 0.04, w * 0.17, h * 0.1, 0.04,
                 shade_color(c["glow"], 0.75), "glow")
            _box(solid, sign * w * 0.51, h * 0.56, d * 0.16, w * 0.13, h * 0.12, d * 0.07, c["body"], "body")
            _box(solid, sign * w * 0.505, h * 0.4, -d * 0.12, 0.035, h * 0.035, d * 0.1, c["trim"], "trim")
        _box(solid, 0, h * 0.2, d * 0.505, w * 0.44, h * 0.17, 0.07, dark, "body")
        for i in range(3):
            _box(solid, 0, h * (0.22 + i * 0.045), d * 0.52, w * 0.37, 0.018, 0.035, c["trim"], "trim")
    elif archetype in ("streetlight", "antenna"):
        _cylinder(solid, 0, h * 0.045, 0, w * 0.36, w * 0.36, h * 0.025, dark, 8, "body")
        for sign in (-1, 1):
            _cylinder(solid, sign * w * 0.24, h * 0.05, 0, w * 0.06, w * 0.06, h * 0.018, c["trim"], 6, "trim")
    elif archetype == "bench":
        for sign in (-1, 1):
            _box(solid, sign * w * 0.42, h * 0.67, 0, 0.08, 0.07, d * 0.78, dark, "body")
            _box(solid, sign * w * 0.42, h * 0.43, d * 0.31, 0.07, h * 0.25, 0.07, dark, "body")
    elif archetype in ("crate", "dumpster"):
        for sign in (-1, 1):
            _box(solid, sign * w * 0.28, h * 0.08, d * 0.505, w * 0.045, h * 0.65, 0.04, dark, "body")
            _box(solid, sign * w * 0.28, h * 0.08, -d * 0.505, w * 0.045, h * 0.65, 0.04, dark, "body")
    elif archetype == "vending_machine":
        _box(solid, 0, h * 0.82, d * 0.51, w * 0.88, h * 0.045, 0.06, c["trim"], "trim")
        _box(solid, w * 0.34, h * 0.43, d * 0.55, w * 0.08, h * 0.06, 0.05, dark, "body")
        _box(solid, 0, h * 0.045, d * 0.55, w * 0.3, h * 0.035, 0.04, dark, "body")
    elif archetype in ("billboard", "neon_sign"):
        for sign in (-1, 1):
            _box(solid, sign * w * 0.48, h * 0.33, d * 0.15, w * 0.025, h * 0.46, 0.06, c["trim"], "trim")
    elif archetype == "planter":
        for sign in (-1, 1):
            _box(solid, 0, h * 0.1, sign * d * 0.5, w * 0.9, h * 0.035, 0.04, dark, "body")


def build_asset_parts(recipe: dict[str, Any], size: tuple[float, float, float]) -> tuple[MeshData, MeshData]:
    """Build the solid and glow meshes for one recipe, mirroring assets.ts."""
    materials = recipe.get("materials") or {}
    colors = {
        "body": materials.get("body", "#8a8f98"),
        "trim": materials.get("trim", "#c8d0d8"),
        "glass": materials.get("glass", "#101722"),
        "glow": materials.get("glow", materials.get("trim", "#7fe8ff")),
    }
    colors["foliage"] = colors["trim"]
    palette = {
        "body": colors["body"],
        "trim": colors["trim"],
        "glass": colors["glass"],
        "glow": colors["glow"],
        "foliage": colors["trim"],
    }
    solid = MeshData(materials=palette)
    glow = MeshData(materials=palette)
    archetype = recipe["archetype"]
    params = recipe.get("params") or {}
    w, h, d = size
    if archetype in ("grass_tuft", "moss_patch"):
        _build_ground_foliage(solid, params, colors, w, h, d, archetype)
        return solid, glow
    if archetype == "shrub":
        _build_ground_foliage(solid, params, colors, w, h, d, archetype)
        return solid, glow
    if archetype == "own_model":
        # Its own file has the shape. Here it is the box it fills.
        solid.box(0, 0, 0, w, h, d, colors["body"])
        return solid, glow
    if archetype == "imported_mesh":
        custom = recipe["custom_mesh"]
        vertices = [tuple(v[i] * size[i] for i in range(3)) for v in custom["vertices"]]
        for a, b, c in custom["faces"]:
            solid.tri(vertices[a], vertices[b], vertices[c], colors["body"], "body")
        return solid, glow
    # Saved recipes without a detail version retain their original geometry and triangle counts.
    detailed = params.get("detail_version") == 2
    if archetype == "tower_setback":
        builder = _build_tower_setback if detailed else _build_legacy_tower_setback
        builder(solid, glow, params, colors, w, h, d)
    elif archetype == "tower_glass":
        builder = _build_tower_glass if detailed else _build_legacy_tower_glass
        builder(solid, glow, params, colors, w, h, d)
    elif archetype == "slab_residential":
        builder = _build_slab_residential_v3 if params.get("detail_version") == 3 else _build_slab_residential
        builder(solid, glow, params, colors, w, h, d)
    elif archetype == "parametric_building":
        builder = (
            _build_parametric_building if params.get("detail_version") in (2, 3) else _build_legacy_parametric_building
        )
        builder(solid, glow, params, colors, w, h, d)
    elif archetype == "hall_industrial":
        _build_hall_industrial(solid, glow, params, colors, w, h, d)
    elif archetype == "pavilion":
        _build_pavilion(solid, glow, params, colors, w, h, d)
    elif archetype == "pine_tree":
        _build_pine(solid, params, colors, w, h)
    elif archetype in BROAD_LEAVED:
        _build_broadleaf(solid, params, colors, w, h)
    elif archetype == "palm_tree":
        _build_palm(solid, params, colors, w, h)
    elif archetype == "dead_tree":
        _build_dead_tree(solid, params, colors, w, h)
    elif archetype == "streetlight":
        _build_streetlight(solid, glow, params, colors, w, h)
    elif archetype == "vehicle":
        _build_vehicle(solid, glow, params, colors, w, h, d)
    elif archetype == "neon_sign":
        _build_neon_sign(solid, glow, params, colors, w, h, d)
    elif archetype == "billboard":
        _build_billboard(solid, glow, params, colors, w, h, d)
    elif archetype == "bench":
        _build_bench(solid, params, colors, w, h, d)
    elif archetype == "planter":
        _build_planter(solid, glow, params, colors, w, h, d)
    elif archetype == "crate":
        _build_crate(solid, params, colors, w, h, d)
    elif archetype == "vending_machine":
        _build_vending(solid, glow, params, colors, w, h, d)
    elif archetype == "dumpster":
        _build_dumpster(solid, params, colors, w, h, d)
    elif archetype == "antenna":
        _build_antenna(solid, glow, params, colors, w, h, d)
    elif archetype == "wall":
        _build_wall(solid, params, colors, w, h, d)
    elif archetype == "bridge":
        _build_bridge(solid, params, colors, w, h, d)
    elif archetype == "creature":
        _build_creature(solid, glow, params, colors, w, h, d)
    elif archetype == "fence":
        _build_fence(solid, params, colors, w, h, d)
    elif archetype in GAME_PIECES or archetype in (*RELICS, "cannonball"):
        _build_game_piece(solid, glow, archetype, colors, w, h, d)
    else:
        _box(solid, 0, 0, 0, w, h, d, colors["body"], "body")
    if params.get("detail_version") == 3 and archetype in (
        "streetlight", "vehicle", "neon_sign", "billboard", "bench", "planter",
        "crate", "vending_machine", "dumpster", "antenna",
    ):
        _add_street_details(solid, glow, archetype, w, h, d, colors)
    return solid, glow


def build_asset_mesh(recipe: dict[str, Any], size: tuple[float, float, float]) -> MeshData:
    """Build the export mesh (solid + glow) for one recipe."""
    solid, glow = build_asset_parts(recipe, size)
    mesh = MeshData(
        triangles=solid.triangles + glow.triangles,
        materials=solid.materials,
        used=solid.used | glow.used,
    )
    return mesh


def _build_legacy_tower_setback(
    solid: MeshData, glow: MeshData, params: dict[str, Any], c: dict[str, str], w: float, h: float, d: float
) -> None:
    body, trim, glow_c = c["body"], c["trim"], c["glow"]
    tiers = max(2, min(3, int(_num(params, "tiers", 3))))
    floors = max(2, _num(params, "floors", 12))
    total = h * 0.9
    fractions = [0.52, 0.3, 0.18] if tiers == 3 else [0.64, 0.36]
    base = 0.0
    for tier in range(tiers):
        fraction = fractions[tier]
        tier_h = total * fraction
        tw = w * (1 - tier * 0.12)
        td = d * (1 - tier * 0.12)
        _box(solid, 0, base, 0, tw, tier_h, td, shade_color(body, 0.9) if tier % 2 else body, "body")
        floors_in_tier = max(1, int(math.floor(floors * fraction + 0.5)))
        step = tier_h / max(1, floors_in_tier)
        for floor in range(1, floors_in_tier):
            y = base + floor * step
            band = max(0.22, min(step * 0.34, 1.1))
            window_colour = trim if floor % 3 == 0 else glow_c
            glow.quad(
                (-tw * 0.43, y, td / 2 + 0.03),
                (tw * 0.43, y, td / 2 + 0.03),
                (tw * 0.43, y + band, td / 2 + 0.03),
                (-tw * 0.43, y + band, td / 2 + 0.03),
                window_colour,
                "glow",
            )
            glow.quad(
                (tw * 0.43, y, -td / 2 - 0.03),
                (-tw * 0.43, y, -td / 2 - 0.03),
                (-tw * 0.43, y + band, -td / 2 - 0.03),
                (tw * 0.43, y + band, -td / 2 - 0.03),
                window_colour,
                "glow",
            )
            glow.quad(
                (tw / 2 + 0.03, y, -td * 0.41),
                (tw / 2 + 0.03, y, td * 0.41),
                (tw / 2 + 0.03, y + band, td * 0.41),
                (tw / 2 + 0.03, y + band, -td * 0.41),
                window_colour,
                "glow",
            )
            glow.quad(
                (-tw / 2 - 0.03, y, td * 0.41),
                (-tw / 2 - 0.03, y, -td * 0.41),
                (-tw / 2 - 0.03, y + band, -td * 0.41),
                (-tw / 2 - 0.03, y + band, td * 0.41),
                window_colour,
                "glow",
            )
        for offset in (-0.3, 0, 0.3):
            _box(solid, offset * tw, base, td / 2 + 0.06, 0.12, tier_h, 0.1, trim, "trim")
            _box(solid, offset * tw, base, -td / 2 - 0.06, 0.12, tier_h, 0.1, trim, "trim")
            _box(solid, tw / 2 + 0.06, base, offset * td, 0.1, tier_h, 0.12, trim, "trim")
            _box(solid, -tw / 2 - 0.06, base, offset * td, 0.1, tier_h, 0.12, trim, "trim")
        glow.quad(
            (-tw * 0.4, 0.45, td / 2 + 0.04),
            (tw * 0.4, 0.45, td / 2 + 0.04),
            (tw * 0.4, 1.5, td / 2 + 0.04),
            (-tw * 0.4, 1.5, td / 2 + 0.04),
            glow_c,
            "glow",
        )
        glow.quad(
            (tw * 0.4, 0.45, -td / 2 - 0.04),
            (-tw * 0.4, 0.45, -td / 2 - 0.04),
            (-tw * 0.4, 1.5, -td / 2 - 0.04),
            (tw * 0.4, 1.5, -td / 2 - 0.04),
            glow_c,
            "glow",
        )
        for sx in (-1, 1):
            for sz in (-1, 1):
                _box(solid, sx * (tw / 2 - 0.18), base, sz * (td / 2 - 0.18), 0.3, tier_h, 0.3, trim, "trim")
        _box(solid, 0, base, 0, tw * 1.01, 0.18, td * 1.01, trim, "trim")
        base += tier_h
    crown = _text(params, "crown", "spire")
    if crown == "spire":
        _cone(solid, 0, base, 0, w * 0.16, h * 0.16, trim, 6, "trim")
        _cone(glow, 0, base + h * 0.12, 0, w * 0.045, h * 0.06, glow_c, 5, "glow")
    elif crown == "ring":
        _cylinder(solid, 0, base, 0, w * 0.16, w * 0.16, 0.55, trim, 12, "trim")
        _cylinder(glow, 0, base + 0.55, 0, w * 0.17, w * 0.17, 0.12, glow_c, 12, "glow")
    elif crown == "antenna":
        _cylinder(solid, 0, base, 0, 0.16, 0.06, h * 0.16, trim, 5, "trim")
        _sphere(glow, 0, base + h * 0.17, 0, 0.3, 0.3, 0.3, glow_c, 6, 3, "glow")
    _box(solid, w * 0.12, base, -d * 0.1, w * 0.2, 1.4, d * 0.2, trim, "trim")
    _box(solid, 0, 2.6, d / 2 + 1.15, w * 0.44, 0.24, 2.5, trim, "trim")
    for sx in (-1, 1):
        _cylinder(solid, sx * w * 0.18, 0.2, d / 2 + 2.0, 0.12, 0.12, 2.45, trim, 5, "trim")
    glow.quad(
        (-w * 0.13, 0.4, d / 2 + 0.06),
        (w * 0.13, 0.4, d / 2 + 0.06),
        (w * 0.13, 2.35, d / 2 + 0.06),
        (-w * 0.13, 2.35, d / 2 + 0.06),
        glow_c,
        "glow",
    )



def _build_legacy_tower_glass(
    solid: MeshData, glow: MeshData, params: dict[str, Any], c: dict[str, str], w: float, h: float, d: float
) -> None:
    body, trim, glass, glow_c = c["body"], c["trim"], c["glass"], c["glow"]
    floors = max(3, _num(params, "floors", 12))
    podium_h = min(4.5, h * 0.12)
    body_w, body_d = w * 0.86, d * 0.86
    tower_h = h - podium_h - h * 0.05
    top = podium_h + tower_h
    _box(solid, 0, 0, 0, w * 1.14, podium_h, d * 1.14, body, "body")
    _box(solid, 0, podium_h, 0, body_w, tower_h, body_d, body, "body")
    columns = (-0.3, 0.0, 0.3)
    strip_w, strip_d = body_w * 0.08, body_d * 0.08
    bottom, top_edge = podium_h + 1.4, top - 1.2
    for index, column in enumerate(columns):
        colour = trim if index == 1 else glass
        x, z = column * body_w, column * body_d
        glow.quad(
            (x - strip_w / 2, bottom, body_d / 2 + 0.03),
            (x + strip_w / 2, bottom, body_d / 2 + 0.03),
            (x + strip_w / 2, top_edge, body_d / 2 + 0.03),
            (x - strip_w / 2, top_edge, body_d / 2 + 0.03),
            colour,
            "glow",
        )
        glow.quad(
            (x + strip_w / 2, bottom, -body_d / 2 - 0.03),
            (x - strip_w / 2, bottom, -body_d / 2 - 0.03),
            (x - strip_w / 2, top_edge, -body_d / 2 - 0.03),
            (x + strip_w / 2, top_edge, -body_d / 2 - 0.03),
            colour,
            "glow",
        )
        glow.quad(
            (body_w / 2 + 0.03, bottom, z + strip_d / 2),
            (body_w / 2 + 0.03, bottom, z - strip_d / 2),
            (body_w / 2 + 0.03, top_edge, z - strip_d / 2),
            (body_w / 2 + 0.03, top_edge, z + strip_d / 2),
            colour,
            "glow",
        )
        glow.quad(
            (-body_w / 2 - 0.03, bottom, z - strip_d / 2),
            (-body_w / 2 - 0.03, bottom, z + strip_d / 2),
            (-body_w / 2 - 0.03, top_edge, z + strip_d / 2),
            (-body_w / 2 - 0.03, top_edge, z - strip_d / 2),
            colour,
            "glow",
        )
    floor = 3
    while floor < floors:
        y = podium_h + tower_h * floor / floors
        _box(solid, 0, y, 0, body_w * 1.02, 0.14, body_d * 1.02, trim, "trim")
        floor += 3
    floor = 6
    while floor < floors:
        y = podium_h + tower_h * floor / floors
        band = min(0.8, tower_h / floors * 0.5)
        glow.quad(
            (-body_w * 0.4, y, body_d / 2 + 0.04),
            (body_w * 0.4, y, body_d / 2 + 0.04),
            (body_w * 0.4, y + band, body_d / 2 + 0.04),
            (-body_w * 0.4, y + band, body_d / 2 + 0.04),
            glow_c,
            "glow",
        )
        glow.quad(
            (body_w * 0.4, y, -body_d / 2 - 0.04),
            (-body_w * 0.4, y, -body_d / 2 - 0.04),
            (-body_w * 0.4, y + band, -body_d / 2 - 0.04),
            (body_w * 0.4, y + band, -body_d / 2 - 0.04),
            glow_c,
            "glow",
        )
        glow.quad(
            (body_w / 2 + 0.04, y, -body_d * 0.4),
            (body_w / 2 + 0.04, y, body_d * 0.4),
            (body_w / 2 + 0.04, y + band, body_d * 0.4),
            (body_w / 2 + 0.04, y + band, -body_d * 0.4),
            glow_c,
            "glow",
        )
        glow.quad(
            (-body_w / 2 - 0.04, y, body_d * 0.4),
            (-body_w / 2 - 0.04, y, -body_d * 0.4),
            (-body_w / 2 - 0.04, y + band, -body_d * 0.4),
            (-body_w / 2 - 0.04, y + band, body_d * 0.4),
            glow_c,
            "glow",
        )
        floor += 6
    for sx in (-1, 1):
        for sz in (-1, 1):
            _box(solid, sx * (body_w / 2 - 0.12), podium_h, sz * (body_d / 2 - 0.12), 0.26, tower_h, 0.26, trim, "trim")
    crown_h = tower_h * 0.14
    _box(solid, 0, top - crown_h, 0, body_w * 0.72, crown_h, body_d * 0.72, shade_color(body, 0.92), "body")
    for sx in (-1, 1):
        _box(glow, sx * body_w * 0.36, top - 0.35, 0, 0.16, 0.16, body_d * 0.72, glow_c, "glow")
        _box(glow, 0, top - 0.35, sx * body_d * 0.36, body_w * 0.72, 0.16, 0.16, glow_c, "glow")
    _box(solid, 0, h - h * 0.025, 0, body_w * 0.74, h * 0.025, body_d * 0.74, trim, "trim")
    crown = _text(params, "crown", "ring")
    if crown == "spire":
        _cylinder(solid, 0, h, 0, 0.16, 0.05, h * 0.12, trim, 5, "trim")
        _sphere(glow, 0, h + h * 0.12, 0, 0.24, 0.24, 0.24, glow_c, 6, 3, "glow")
    else:
        _cylinder(solid, 0, h, 0, 0.08, 0.03, h * 0.08, trim, 4, "trim")
        _sphere(glow, 0, h + h * 0.08, 0, 0.18, 0.18, 0.18, glow_c, 5, 3, "glow")
    glow.quad(
        (-body_w * 0.4, 0.45, body_d / 2 + 0.04),
        (body_w * 0.4, 0.45, body_d / 2 + 0.04),
        (body_w * 0.4, 1.6, body_d / 2 + 0.04),
        (-body_w * 0.4, 1.6, body_d / 2 + 0.04),
        glow_c,
        "glow",
    )
    glow.quad(
        (body_w * 0.4, 0.45, -body_d / 2 - 0.04),
        (-body_w * 0.4, 0.45, -body_d / 2 - 0.04),
        (-body_w * 0.4, 1.6, -body_d / 2 - 0.04),
        (body_w * 0.4, 1.6, -body_d / 2 - 0.04),
        glow_c,
        "glow",
    )
    _box(solid, 0, 2.8, body_d / 2 + 1.2, w * 0.42, 0.22, 2.4, trim, "trim")
    for sx in (-1, 1):
        _cylinder(solid, sx * w * 0.17, 0.2, body_d / 2 + 2.1, 0.12, 0.12, 2.6, trim, 5, "trim")
    glow.quad(
        (-w * 0.12, 0.4, body_d / 2 + 0.06),
        (w * 0.12, 0.4, body_d / 2 + 0.06),
        (w * 0.12, 2.4, body_d / 2 + 0.06),
        (-w * 0.12, 2.4, body_d / 2 + 0.06),
        glow_c,
        "glow",
    )
    _box(solid, 0, 0, 0, w * 1.2, 0.35, d * 1.2, trim, "trim")



def _build_legacy_parametric_building(
    solid: MeshData,
    glow: MeshData,
    params: dict[str, Any],
    c: dict[str, str],
    w: float,
    h: float,
    d: float,
) -> None:
    """Build a configurable low-rise facade with matching browser geometry."""
    style = _text(params, "style", "modern")
    wall_material = _text(params, "wall_material", "concrete")
    roof = _text(params, "roof", "flat")
    floors = max(1, min(80, int(_num(params, "floors", max(1, round(h / 3.0))))))
    columns = max(1, min(16, int(_num(params, "window_columns", max(1, round(w / 4.0))))))
    rows = max(1, min(16, int(_num(params, "window_rows", floors))))
    has_door = _flag(params, "door")
    body_h = h * 0.84
    roof_h = h * 0.12
    body, trim, glass, glow_c = c["body"], c["trim"], c["glass"], c["glow"]
    _box(solid, 0, 0, 0, w, body_h, d, body, "body")

    # Material-specific facade joints or panels stay within the object bounds.
    if wall_material in ("concrete", "brick", "metal"):
        bands = max(1, min(floors, 12))
        for index in range(1, bands + 1):
            y = body_h * index / (bands + 1)
            band_color = shade_color(body, 0.84) if wall_material == "concrete" else trim
            _box(solid, 0, y, d / 2 + 0.012, w * 0.98, 0.035, 0.025, band_color, "body")
            _box(solid, 0, y, -d / 2 - 0.012, w * 0.98, 0.035, 0.025, band_color, "body")
    elif wall_material == "timber":
        battens = max(3, min(columns * 2 + 1, 17))
        for index in range(battens):
            x = -w * 0.46 + w * 0.92 * index / max(1, battens - 1)
            _box(solid, x, 0, d / 2 + 0.015, 0.045, body_h, 0.03, trim, "trim")
            _box(solid, x, 0, -d / 2 - 0.015, 0.045, body_h, 0.03, trim, "trim")

    front_z = d / 2 + 0.035
    back_z = -d / 2 - 0.035
    side_x = w / 2 + 0.035
    left_x = -w / 2 - 0.035
    window_width = w * (0.74 if wall_material == "glass" else 0.68) / columns
    window_height = body_h * 0.55 / rows
    pane = glow if style == "futuristic" else solid
    pane_color = glow_c if style == "futuristic" else glass
    pane_role = "glow" if style == "futuristic" else "glass"
    for row in range(rows):
        centre_y = body_h * 0.22 + body_h * 0.62 * (row + 0.5) / rows
        y0 = centre_y - window_height / 2
        y1 = centre_y + window_height / 2
        for column in range(columns):
            centre_x = -w * 0.34 + w * 0.68 * (column + 0.5) / columns
            x0 = centre_x - window_width / 2
            x1 = centre_x + window_width / 2
            if has_door and row == 0 and abs(centre_x) < w * (0.16 if style == "industrial" else 0.1):
                continue
            pane.quad(
                (x0, y0, front_z), (x1, y0, front_z), (x1, y1, front_z), (x0, y1, front_z),
                pane_color, pane_role,
            )
            pane.quad(
                (x1, y0, back_z), (x0, y0, back_z), (x0, y1, back_z), (x1, y1, back_z),
                pane_color, pane_role,
            )
            side_width = d * (0.74 if wall_material == "glass" else 0.62) / columns
            centre_z = -d * 0.31 + d * 0.62 * (column + 0.5) / columns
            z0, z1 = centre_z - side_width / 2, centre_z + side_width / 2
            pane.quad(
                (side_x, y0, z1), (side_x, y0, z0), (side_x, y1, z0), (side_x, y1, z1),
                pane_color, pane_role,
            )
            pane.quad(
                (left_x, y0, z0), (left_x, y0, z1), (left_x, y1, z1), (left_x, y1, z0),
                pane_color, pane_role,
            )
            if style == "classic":
                _box(solid, centre_x, y1, d / 2 + 0.02, window_width * 1.14, 0.06, 0.035, trim, "trim")

    if wall_material == "brick":
        for column in range(max(1, min(columns * 2, 16))):
            x = -w * 0.46 + w * 0.92 * (column + 0.5) / max(1, min(columns * 2, 16))
            for row in range(max(1, min(floors * 2, 20))):
                y = body_h * (row + 0.5) / max(1, min(floors * 2, 20))
                if (row + column) % 2 == 0:
                    _box(solid, x, y, d / 2 + 0.016, w * 0.018, 0.025, 0.025, trim, "trim")

    if has_door:
        door_width = w * (0.42 if style == "industrial" else 0.2)
        door_height = min(body_h * 0.58, h * (0.52 if style == "industrial" else 0.28))
        _box(solid, 0, 0, d / 2 + 0.045, door_width, door_height, 0.08, trim, "trim")
        _box(solid, 0, 0.06, d / 2 + 0.09, door_width * 0.78, max(0.1, door_height - 0.06), 0.03, body, "body")
        if style == "futuristic":
            glow.quad(
                (-door_width * 0.39, 0.1, d / 2 + 0.11),
                (door_width * 0.39, 0.1, d / 2 + 0.11),
                (door_width * 0.39, door_height, d / 2 + 0.11),
                (-door_width * 0.39, door_height, d / 2 + 0.11),
                glow_c,
                "glow",
            )

    if roof == "gable":
        _gable(solid, 0, body_h, 0, w, d, roof_h, trim, "trim")
    elif roof == "hip":
        x0, x1 = -w / 2, w / 2
        z0, z1 = -d / 2, d / 2
        ridge = (0.0, body_h + roof_h, 0.0)
        corners = ((x0, body_h, z0), (x1, body_h, z0), (x1, body_h, z1), (x0, body_h, z1))
        for index in range(4):
            solid.tri(corners[index], corners[(index + 1) % 4], ridge, trim, "trim")
    elif roof == "shed":
        solid.quad(
            (-w / 2, body_h, -d / 2),
            (w / 2, body_h, -d / 2),
            (w / 2, body_h + roof_h, d / 2),
            (-w / 2, body_h + roof_h, d / 2),
            trim,
            "trim",
        )
    else:
        _box(solid, 0, body_h, 0, w, max(0.08, h * 0.035), d, trim, "trim")

    if style == "futuristic":
        fin_width = max(0.06, min(w * 0.025, 0.35))
        for x in (-w * 0.46, w * 0.46):
            _box(glow, x, 0, d / 2 + 0.018, fin_width, body_h, 0.035, glow_c, "glow")
