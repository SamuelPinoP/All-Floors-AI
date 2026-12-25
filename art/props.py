"""Things that stand in streets, yards and parks.

    python art/props.py [name ...] [--draft]

The front of a prop looks along -y, sizes are metres and it stands on z = 0.
"""

from __future__ import annotations

import math
import sys
import time
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))

OUT = Path(__file__).resolve().parent.parent / "frontend" / "public" / "models" / "props"
RIGHT = math.pi / 2


# ------------------------------------------------------------------ yard and harbour
def crate(k):
    """A shipping crate of rough boards: a frame, a brace on each side and nails that have worked loose."""
    k.surface("boards", k.s.wood, light=(0.46, 0.30, 0.165), dark=(0.20, 0.110, 0.052), old=0.42)
    k.surface("frame", k.s.wood, light=(0.40, 0.25, 0.135), dark=(0.165, 0.088, 0.042), old=0.55)
    k.surface("nail", k.s.flat, tone=(0.10, 0.075, 0.06), rough=0.7, metal=0.6)
    w, t, rail = 1.0, 0.020, 0.105
    inner = w / 2 - 0.026
    for side in range(4):
        k.frame = k.turned(side * RIGHT)
        count = 7
        for i in range(count):  # upright boards, none quite like the next
            wide = 2 * inner / count
            x = -inner + wide * (i + 0.5)
            k.slab((w - 0.05, t, wide - 0.005 - 0.003 * k.luck.random()), "boards", (x, -inner + t / 2 - 0.004 * k.luck.random(), w / 2), (0, RIGHT, k.luck.uniform(-0.012, 0.012)), bevel=0.003)
        y = -w / 2 + 0.014
        for z in (rail / 2 + 0.012, w - rail / 2 - 0.012):
            k.slab((w - 0.002, 0.028, rail), "frame", (0, y, z), bevel=0.005)
        for x in (-1, 1):
            k.slab((w - 2 * rail - 0.026, 0.028, rail * 0.92), "frame", (x * (w / 2 - rail / 2 - 0.028), y, w / 2), (0, RIGHT, 0), bevel=0.005)
        long = math.hypot(w - 2 * rail - 0.18, w - 2 * rail - 0.03)
        lean = math.atan2(w - 2 * rail - 0.03, w - 2 * rail - 0.18) * (1 if side % 2 else -1)
        k.slab((long - 0.075, 0.022, 0.088), "frame", (0, y + 0.002, w / 2), (0, -lean, 0), bevel=0.005)
        for x in (-1, 1):
            for z in (0.045, 0.092, w - 0.045, w - 0.092):
                k.lathe([(0.0052, 0), (0.0052, 0.002), (0, 0.0025)], "nail", (x * (w / 2 - 0.075 + k.luck.uniform(-0.01, 0.01)), y - 0.0138, z), (RIGHT, 0, 0), 6, bevel=0, small=True)
    k.frame = k.turned(0)
    for top in (0, 1):
        for i in range(8):
            wide = (w - 0.03) / 8
            k.slab((w - 0.028, wide - 0.005, 0.022), "boards", (0, -(w - 0.03) / 2 + wide * (i + 0.5), w - 0.004 if top else 0.016), (0, 0, k.luck.uniform(-0.006, 0.006)), bevel=0.004)
    for x in (-0.36, 0.36):
        k.slab((0.10, w - 0.004, 0.024), "frame", (x, 0, w + 0.017), along="y", bevel=0.005)


def barrel(k):
    """A steel drum with rolled hoops, a lid clamp and two bungs."""
    k.surface("paint", k.s.painted, wear=0.75, rust=0.8, rough=0.42)
    k.surface("steel", k.s.steel, rough=0.42)
    r, h = 0.288, 0.88
    hoop = lambda z: [(r, z - 0.030), (r + 0.004, z - 0.022), (r + 0.013, z - 0.008), (r + 0.014, z), (r + 0.013, z + 0.008), (r + 0.004, z + 0.022), (r, z + 0.030)]  # noqa: E731
    outline = [(r - 0.012, 0.016), (r - 0.010, 0.0), (r + 0.006, 0.0), (r + 0.007, 0.012), (r, 0.022), (r, 0.10), *hoop(0.30), (r, 0.44), *hoop(0.58), (r, 0.74),
               (r, h - 0.030), (r + 0.003, h - 0.026), (r + 0.008, h - 0.012), (r + 0.007, h - 0.001), (r, h), (r - 0.008, h - 0.004), (r - 0.012, h - 0.020), (r - 0.05, h - 0.022), (r - 0.06, h - 0.017), (0, h - 0.017)]
    k.lathe(outline, "paint", sides=44, bevel=0, paint=True)
    for x, y, size in ((0.17, 0.02, 0.030), (-0.16, -0.05, 0.017)):
        k.lathe([(size * 1.35, 0), (size * 1.3, 0.006), (size, 0.007), (size, 0.012), (size * 0.55, 0.013), (size * 0.5, 0.006), (0, 0.006)], "steel", (x, y, h - 0.018), sides=14, bevel=0.001)
    k.lathe([(r + 0.004, 0), (r + 0.013, 0.004), (r + 0.013, 0.018), (r + 0.004, 0.022)], "steel", (0, 0, h - 0.030), sides=44, bevel=0)
    k.box((0.055, 0.018, 0.020), "steel", (0, -(r + 0.018), h - 0.029), bevel=0.003)
    k.rod(0.005, 0.085, "steel", (-0.042, -(r + 0.020), h - 0.019), (0, RIGHT, 0), 8, bevel=0, small=True)


def pallet(k):
    k.surface("boards", k.s.wood, light=(0.44, 0.30, 0.175), dark=(0.21, 0.125, 0.065), old=0.7)
    k.surface("nail", k.s.flat, tone=(0.12, 0.09, 0.07), rough=0.7, metal=0.6)
    for y in (-0.37, 0, 0.37):
        k.slab((1.2, 0.10, 0.018), "boards", (0, y, 0.010), bevel=0.003)
        for x in (-0.53, 0, 0.53):
            k.slab((0.14, 0.10, 0.082), "boards", (x + k.luck.uniform(-0.01, 0.01), y, 0.060), (0, 0, k.luck.uniform(-0.05, 0.05)), bevel=0.004)
    for x in (-0.53, 0, 0.53):
        k.slab((0.14, 0.80, 0.018), "boards", (x, 0, 0.111), along="y", bevel=0.003)
    for i in range(7):
        wide = 0.098 if i % 2 else 0.115
        y = -0.4 + wide / 2 + i * (0.8 - 0.115) / 6 - (0.0 if i % 2 else 0.0)
        k.slab((1.2, wide, 0.019), "boards", (k.luck.uniform(-0.008, 0.008), y, 0.130), (k.luck.uniform(-0.01, 0.01), 0, k.luck.uniform(-0.008, 0.008)), bevel=0.003)
        for x in (-0.55, -0.51, -0.02, 0.02, 0.51, 0.55):
            k.lathe([(0.005, 0), (0.005, 0.0015), (0, 0.002)], "nail", (x, y + k.luck.uniform(-0.02, 0.02), 0.1395), (0, 0, 0), 6, bevel=0, small=True)


# ------------------------------------------------------------------ parks and pavements
def bench(k):
    """A park bench: two cast iron ends, a middle leg and oiled hardwood slats bolted on."""
    k.surface("slat", k.s.wood, light=(0.40, 0.205, 0.090), dark=(0.170, 0.070, 0.028), old=0.28, varnish=0.7, rough=0.55)
    k.surface("cast", k.s.iron, tone=(0.020, 0.023, 0.022), rough=0.42)
    k.surface("steel", k.s.steel, rough=0.4)
    long = 1.80
    seat = [(-0.255, 0.435), (-0.185, 0.448), (-0.11, 0.444), (-0.035, 0.436), (0.04, 0.430), (0.11, 0.430)]
    back = [(0.188, 0.520, 1.32), (0.213, 0.612, 1.30), (0.238, 0.704, 1.28), (0.262, 0.796, 1.27), (0.286, 0.880, 1.26)]
    tilt = [0.42, 0.06, -0.09, -0.11, -0.04, 0.05]
    for (y, z), lean in zip(seat, tilt):
        k.slab((long, 0.064, 0.030), "slat", (0, y, z), (lean, 0, 0), bevel=0.008, steps=3)
    for y, z, lean in back:
        k.slab((long, 0.076, 0.026), "slat", (0, y - 0.004, z), (lean, 0, 0), bevel=0.008, steps=3)
    from kit import smooth_path

    flat = [(-0.024, -0.009), (0.024, -0.009), (0.024, 0.009), (-0.024, 0.009)]
    thin = [(-0.020, -0.007), (0.020, -0.007), (0.020, 0.007), (-0.020, 0.007)]
    for x in (-0.78, 0, 0.78):
        side = lambda *points: smooth_path([(x, y, z) for y, z in points], 6)  # noqa: B023, E731
        # Front leg, up and under the seat, then the back leg and the back in one sweep.
        k.sweep(side((-0.33, 0.012), (-0.285, 0.06), (-0.245, 0.20), (-0.268, 0.36), (-0.262, 0.412), (-0.18, 0.424), (-0.03, 0.413), (0.10, 0.408), (0.150, 0.445)), flat, "cast", up=(1, 0, 0), bevel=0.004)
        k.sweep(side((0.335, 0.012), (0.27, 0.07), (0.175, 0.24), (0.140, 0.40), (0.178, 0.50), (0.232, 0.64), (0.285, 0.80), (0.312, 0.915)), flat, "cast", up=(1, 0, 0), bevel=0.004)
        k.sweep(side((-0.235, 0.175), (-0.10, 0.262), (0.05, 0.262), (0.185, 0.215)), thin, "cast", up=(1, 0, 0), bevel=0.003)
        for y in (-0.335, 0.34):
            k.box((0.075, 0.105, 0.014), "cast", (x, y, 0), bevel=0.005)
            k.bolt((x, y + 0.028, 0.014))
            k.bolt((x, y - 0.028, 0.014))
        if x:  # arm rests curl at the front
            k.sweep(side((0.236, 0.655), (0.12, 0.672), (-0.06, 0.668), (-0.205, 0.655), (-0.268, 0.618), (-0.262, 0.572), (-0.222, 0.570), (-0.214, 0.602)), [(-0.026, -0.008), (0.026, -0.008), (0.026, 0.008), (-0.026, 0.008)], "cast", up=(1, 0, 0), bevel=0.004)
            k.sweep(side((-0.262, 0.42), (-0.285, 0.50), (-0.255, 0.585), (-0.205, 0.640)), thin, "cast", up=(1, 0, 0), bevel=0.003)
        for (y, z), lean in zip(seat, tilt):
            k.bolt((x, y - math.sin(lean) * 0.0155, z + math.cos(lean) * 0.0150), (lean, 0, 0), 0.0065)
        for y, z, lean in back:
            k.bolt((x, y - 0.004 - math.sin(lean) * 0.0135, z + math.cos(lean) * 0.0130), (lean, 0, 0), 0.0065)


def litter_bin(k):
    """A round park bin: oak staves on steel hoops around a zinc liner, under a domed lid."""
    k.surface("stave", k.s.wood, light=(0.38, 0.215, 0.105), dark=(0.165, 0.078, 0.034), old=0.35, varnish=0.4)
    k.surface("cast", k.s.painted, tone=(0.030, 0.036, 0.034), wear=0.35, rust=0.4, rough=0.42)
    k.surface("zinc", k.s.steel, tone=(0.42, 0.425, 0.43), brushed=False, rough=0.5)
    r, count = 0.262, 22
    k.lathe([(0.20, 0), (0.215, 0.004), (0.215, 0.022), (0.10, 0.034), (0.07, 0.05), (0.07, 0.075), (0, 0.075)], "cast", sides=28, bevel=0.003)
    k.lathe([(r - 0.030, 0.07), (r - 0.030, 0.80), (r - 0.036, 0.80), (r - 0.040, 0.12), (0, 0.12)], "zinc", sides=32, bevel=0)
    for i in range(count):
        a = i / count * 2 * math.pi
        k.slab((0.700, 0.060, 0.019), "stave", (math.cos(a) * r, math.sin(a) * r, 0.435), (0, -RIGHT, a), bevel=0.005)
    for z in (0.155, 0.700):
        k.lathe([(r + 0.0095, z), (r + 0.0165, z), (r + 0.0165, z + 0.038), (r + 0.0095, z + 0.038), (r + 0.0095, z)], "cast", sides=44, bevel=0.002)
        for i in range(0, count, 2):
            a = i / count * 2 * math.pi
            k.bolt((math.cos(a) * (r + 0.016), math.sin(a) * (r + 0.016), z + 0.019), (0, RIGHT, a), 0.006)
    for i in range(4):
        a = i * RIGHT + math.pi / 4
        k.tube([(math.cos(a) * (r - 0.012), math.sin(a) * (r - 0.012), 0.72), (math.cos(a) * (r - 0.004), math.sin(a) * (r - 0.004), 0.96)], 0.011, "cast", sides=10)
    k.lathe([(r + 0.016, 0.782), (r + 0.024, 0.790), (r + 0.024, 0.806), (r - 0.034, 0.812), (r - 0.036, 0.782)], "cast", sides=40, bevel=0.002)
    dome = [(r + 0.030, 0.945), (r + 0.036, 0.952), (r + 0.034, 0.966), (r - 0.010, 0.992), (r - 0.080, 1.022), (r - 0.170, 1.044), (0.035, 1.052), (0.030, 1.058), (0.030, 1.070), (0.018, 1.082), (0, 1.086)]
    k.lathe([(0, 0.948), *dome], "cast", sides=40, bevel=0)


def hydrant(k):
    """A cast iron fire hydrant with two hose outlets, a pumper outlet, chains and a flange of bolts."""
    k.surface("paint", k.s.painted, wear=0.7, rust=0.75, rough=0.36, round_=0.006)
    k.surface("cap", k.s.painted, tone=(0.62, 0.62, 0.60), wear=0.6, rust=0.6, rough=0.4)
    k.surface("steel", k.s.steel, rough=0.5)
    k.lathe([(0.165, 0), (0.165, 0.022), (0.158, 0.028), (0.112, 0.030), (0.106, 0.045), (0.104, 0.075), (0.104, 0.078), (0.150, 0.080), (0.154, 0.084), (0.154, 0.104), (0.148, 0.110), (0.112, 0.114), (0.105, 0.130), (0.103, 0.36), (0.108, 0.385), (0.122, 0.405), (0.128, 0.425),
             (0.128, 0.545), (0.122, 0.560), (0.140, 0.566), (0.146, 0.572), (0.146, 0.590), (0.140, 0.596), (0.126, 0.600), (0.122, 0.625), (0.108, 0.668), (0.082, 0.700), (0.050, 0.718), (0.044, 0.722), (0.044, 0.736), (0.030, 0.740), (0, 0.740)], "paint", sides=36, bevel=0, paint=True)
    k.lathe([(0.020, 0), (0.018, 0.040), (0, 0.042)], "paint", (0, 0, 0.738), sides=5, bevel=0.003, paint=True)
    for ring, z, turn in ((0.135, 0.028, 0), (0.132, 0.104, 0.2), (0.134, 0.596, 0)):
        for i in range(8):
            a = i / 8 * 2 * math.pi + turn
            k.bolt((math.cos(a) * ring, math.sin(a) * ring, z), size=0.0095, round_head=False)
    for i in range(6):  # ribs down the barrel
        a = i / 6 * 2 * math.pi + 0.26
        k.slab((0.014, 0.010, 0.22), "paint", (math.cos(a) * 0.105, math.sin(a) * 0.105, 0.245), (0, 0, a), bevel=0.004, paint=True)
    for a, size in ((0, 1.0), (math.pi, 1.0), (-RIGHT, 1.42)):
        s = size
        turn = (0, RIGHT, a)
        at = (math.cos(a) * 0.105, math.sin(a) * 0.105, 0.485)
        k.lathe([(0.060 * s, 0), (0.054 * s, 0.022), (0.050 * s, 0.030), (0.050 * s, 0.040)], "paint", at, turn, 24, bevel=0.002, paint=True)
        k.lathe([(0.058 * s, 0.038), (0.063 * s, 0.041), (0.063 * s, 0.064), (0.058 * s, 0.069), (0.036 * s, 0.074), (0, 0.076)], "cap", at, turn, 24, bevel=0.002)
        for i in range(8):
            b = i / 8 * 2 * math.pi
            along = 0.052
            y, z = math.cos(b) * 0.0635 * s, math.sin(b) * 0.0635 * s
            k.slab((0.022, 0.010, 0.010), "cap", (at[0] + math.cos(a) * along - math.sin(a) * y, at[1] + math.sin(a) * along + math.cos(a) * y, at[2] + z), (b, 0, a), bevel=0.003, small=True)
        k.lathe([(0.017, 0.074), (0.015, 0.108), (0, 0.110)], "cap", at, turn, 5, bevel=0.002)
        if size == 1:
            tip, foot = (math.cos(a) * 0.185, 0.045, 0.445), (math.cos(a) * 0.098, -0.075, 0.400)
            for i in range(11):
                t = i / 10
                sag = -0.075 * math.sin(t * math.pi)
                p = [tip[j] + (foot[j] - tip[j]) * t for j in range(3)]
                ring = [(math.cos(q / 7 * 2 * math.pi) * 0.0075, 0, math.sin(q / 7 * 2 * math.pi) * 0.0045) for q in range(7)]
                k.tube(ring, 0.0016, "steel", (p[0], p[1], p[2] + sag), sides=4, closed=True, small=True, up=(0, 1, 0))


def traffic_cone(k):
    k.surface("orange", k.s.plastic, tone=(0.80, 0.135, 0.020), rough=0.48, wear=0.6)
    k.surface("band", k.s.plastic, tone=(0.72, 0.73, 0.74), rough=0.32, wear=0.7)
    k.surface("base", k.s.rubber, tone=(0.030, 0.029, 0.028))
    k.box((0.40, 0.40, 0.034), "base", (0, 0, 0.006), taper=0.94, bevel=0.012, steps=3)
    for x in (-1, 1):
        for y in (-1, 1):
            k.box((0.075, 0.075, 0.010), "base", (x * 0.145, y * 0.145, 0), bevel=0.003)
    slope = lambda z: 0.142 - (z - 0.04) * 0.162  # noqa: E731
    outline = [(slope(0.034) + 0.014, 0.034), (slope(0.044) + 0.006, 0.050), (slope(0.06), 0.066)]
    k.lathe([*outline, (slope(0.30), 0.30)], "orange", sides=36, bevel=0)
    k.lathe([(slope(0.30), 0.30), (slope(0.30) + 0.0018, 0.302), (slope(0.42) + 0.0018, 0.418), (slope(0.42), 0.42)], "band", sides=36, bevel=0)
    k.lathe([(slope(0.42), 0.42), (slope(0.50), 0.50)], "orange", sides=36, bevel=0)
    k.lathe([(slope(0.50), 0.50), (slope(0.50) + 0.0018, 0.502), (slope(0.57) + 0.0018, 0.568), (slope(0.57), 0.57)], "band", sides=36, bevel=0)
    top = slope(0.72)
    k.lathe([(slope(0.57), 0.57), (top, 0.72), (top + 0.004, 0.726), (top + 0.004, 0.740), (top - 0.003, 0.746), (top - 0.010, 0.742), (top - 0.012, 0.60)], "orange", sides=36, bevel=0)


def road_barrier(k):
    """A concrete barrier, chipped by lorries, with lifting loops and forklift pockets."""
    k.surface("cast", k.s.concrete)
    k.surface("loop", k.s.iron, tone=(0.09, 0.055, 0.035), rough=0.75, wear=0.2)
    k.surface("stripe", k.s.painted, tone=(0.70, 0.50, 0.035), wear=0.95, rust=0.0, rough=0.6, metal_under=False, round_=0.002)
    outline = [(-0.30, 0.0), (-0.10, 0.0), (-0.10, 0.0)]
    half = [(0.300, 0.0), (0.300, 0.075), (0.172, 0.330), (0.108, 0.790), (0.096, 0.810)]
    outline = [*[(x, z) for x, z in half], *[(-x, z) for x, z in reversed(half)]]
    pieces = [(-1.5, -0.86, 0.0), (-0.86, -0.50, 0.095), (-0.50, 0.50, 0.0), (0.50, 0.86, 0.095), (0.86, 1.5, 0.0)]
    for x0, x1, low in pieces:
        cut = [(x, max(z, low)) if z < low else (x, z) for x, z in outline] if low else outline
        if low:
            wide = 0.300 - (low - 0.075) * (0.128 / 0.255)
            cut = [(wide, low), (0.172, 0.330), (0.108, 0.790), (0.096, 0.810), (-0.096, 0.810), (-0.108, 0.790), (-0.172, 0.330), (-wide, low)]
        k.plate(cut, x1 - x0, "cast", ((x0 + x1) / 2, 0, 0), (0, 0, RIGHT), along="x", bevel=0.010 if not low else 0.0)
    from kit import smooth_path

    for x in (-0.95, 0.95):
        k.tube(smooth_path([(x - 0.06, 0, 0.79), (x - 0.055, 0, 0.845), (x, 0, 0.875), (x + 0.055, 0, 0.845), (x + 0.06, 0, 0.79)], 5), 0.009, "loop", sides=8, up=(0, 1, 0))


# ------------------------------------------------------------------ behind the shops
def dumpster(k):
    """A front-loading waste container: folded steel with ribs, pockets for the lorry's forks, plastic lids and castors."""
    k.surface("paint", k.s.painted, wear=0.8, rust=0.85, rough=0.44, dirt=1.0)
    k.surface("lid", k.s.plastic, tone=(0.030, 0.031, 0.033), rough=0.55, wear=0.6)
    k.surface("steel", k.s.steel, rough=0.5, brushed=False)
    k.surface("tyre", k.s.rubber)
    k.surface("label", k.s.flat, tone=(0.72, 0.70, 0.62), rough=0.5, dirt=0.9)
    w, d, low, front, back = 1.86, 1.10, 0.155, 1.02, 1.28
    # Side walls are one sheet each, with a sloping top.
    side = [(-d / 2, low), (d / 2, low), (d / 2, back), (-d / 2, front)]
    for x in (-1, 1):
        k.plate(side, 0.012, "paint", (x * (w / 2 - 0.006), 0, 0), (0, 0, RIGHT), paint=True, bevel=0.002)
    k.slab((w, 0.012, front - low), "paint", (0, -d / 2 + 0.006, (front + low) / 2), paint=True, bevel=0.002)
    k.slab((w, 0.012, back - low), "paint", (0, d / 2 - 0.006, (back + low) / 2), paint=True, bevel=0.002)
    k.slab((w - 0.02, d - 0.02, 0.014), "paint", (0, 0, low + 0.007), paint=True, bevel=0.002)
    slope = math.atan2(back - front, d)
    long = math.hypot(back - front, d)
    # A square rim all round the opening.
    k.slab((w + 0.05, 0.05, 0.055), "paint", (0, -d / 2 - 0.004, front - 0.012), paint=True, bevel=0.007)
    k.slab((w + 0.05, 0.05, 0.055), "paint", (0, d / 2 + 0.004, back - 0.012), paint=True, bevel=0.007)
    for x in (-1, 1):
        k.slab((0.05, long, 0.055), "paint", (x * w / 2, 0, (front + back) / 2 - 0.012), (slope, 0, 0), along="y", paint=True, bevel=0.007)
    for i in range(6):  # pressed ribs
        x = -w / 2 + 0.17 + i * (w - 0.34) / 5
        k.box((0.075, 0.030, front - low - 0.10), "paint", (x, -d / 2 - 0.012, low + 0.03), along="z", paint=True, bevel=0.012, steps=2)
        k.box((0.075, 0.030, back - low - 0.10), "paint", (x, d / 2 + 0.012, low + 0.03), along="z", paint=True, bevel=0.012, steps=2)
    k.slab((w + 0.012, 0.020, 0.075), "paint", (0, -d / 2 - 0.006, low + 0.035), paint=True, bevel=0.005)
    for x in (-1, 1):  # fork pockets
        at = (x * (w / 2 + 0.045), 0.02, 0.66)
        for dz in (-0.062, 0.062):
            k.slab((0.090, d * 0.80, 0.010), "paint", (at[0], at[1], at[2] + dz), along="y", paint=True, bevel=0.002)
        k.slab((0.010, d * 0.80, 0.134), "paint", (at[0] + x * 0.042, at[1], at[2]), along="y", paint=True, bevel=0.002)
        for y in (-0.30, 0.34):
            k.slab((0.014, 0.075, 0.34), "paint", (x * (w / 2 + 0.006), y, 0.40), paint=True, bevel=0.004)
    # Two lids on one hinge rod, bowed by the sun.
    for s in (-1, 1):
        x, wide = s * (w / 4 + 0.004), w / 2 - 0.012
        for j in range(5):
            k.slab((wide * 0.985, 0.034, 0.020), "lid", (x, -d / 2 + 0.10 + j * (d - 0.2) / 4, front + 0.034 + (j * (d - 0.2) / 4 + 0.10) * (back - front) / d), (slope, 0, 0), bevel=0.006)
        k.slab((wide, long + 0.045, 0.012), "lid", (x, -0.022, (front + back) / 2 + 0.020), (slope, 0.0, 0), along="y", bevel=0.004)
        k.slab((wide, 0.014, 0.052), "lid", (x, -d / 2 - 0.044, front - 0.012), bevel=0.004)
        k.slab((0.20, 0.030, 0.026), "lid", (x, -d / 2 - 0.058, front - 0.024), bevel=0.008)
    k.rod(0.011, w + 0.03, "steel", (-(w + 0.03) / 2, d / 2 + 0.026, back + 0.030), (0, RIGHT, 0), 10, bevel=0)
    for x in (-0.86, -0.48, -0.08, 0.08, 0.48, 0.86):
        k.rod(0.018, 0.055, "lid", (x - 0.0275, d / 2 + 0.026, back + 0.030), (0, RIGHT, 0), 12, bevel=0.002)
    for x in (-1, 1):
        for y in (-1, 1):
            cx, cy = x * (w / 2 - 0.16), y * (d / 2 - 0.15)
            k.box((0.115, 0.115, 0.010), "steel", (cx, cy, low - 0.012), bevel=0.002)
            for s in (-1, 1):
                k.slab((0.006, 0.060, 0.105), "steel", (cx + s * 0.030, cy + 0.012, 0.098), (0.18, 0, 0), bevel=0.001)
            k.lathe([(0.030, -0.024), (0.062, -0.024), (0.070, -0.016), (0.070, 0.016), (0.062, 0.024), (0.030, 0.024)], "tyre", (cx, cy + 0.022, 0.070), (0, RIGHT, 0), 24, bevel=0)
            k.rod(0.012, 0.076, "steel", (cx - 0.038, cy + 0.022, 0.070), (0, RIGHT, 0), 8, bevel=0)
    k.slab((0.30, 0.003, 0.15), "label", (0.62, -d / 2 - 0.0015, 0.70), bevel=0)


PROPS = {
    "crate": (crate, 5200), "barrel": (barrel, 4200), "pallet": (pallet, 3600), "bench": (bench, 7000), "litter_bin": (litter_bin, 6000),
    "hydrant": (hydrant, 6500), "traffic_cone": (traffic_cone, 1800), "road_barrier": (road_barrier, 1500), "dumpster": (dumpster, 7500),
}


def make(name: str, draft: bool = False) -> None:
    import bpy
    import kit
    import studio
    import surfaces
    from glb import Glb
    from mathutils import Matrix

    start = time.time()
    k = kit.Kit(sum(map(ord, name)))
    k.s, k.turned = surfaces, lambda a: Matrix.Rotation(a, 4, "Z")
    build, most = PROPS[name]
    build(k)
    whole = k.whole("main", f"SM_{name}_LOD0")
    studio.unwrap(whole, 60, 0.004)
    side = 512 if draft else 1024
    maps = kit.bake_self(whole, side, 8 if draft else 32)
    shade = maps["shade"][..., 0]
    colour = studio.bytes_(studio.srgb(maps["colour"] * (0.72 + 0.28 * shade[..., None])))
    orm = studio.bytes_(studio.halved(np.stack([shade, maps["finish"][..., 1], maps["finish"][..., 2]], -1)))
    file = Glb({"title": name.replace("_", " "), "author": "All Floors AI", "license": "CC0-1.0"})
    material = file.material(name, colour, studio.bytes_(maps["normal"]), orm)
    whole.data.materials.clear()
    whole.data.calc_loop_triangles()
    full = len(whole.data.loop_triangles)
    levels = [whole, studio.lighter(studio.without_small(whole), f"SM_{name}_LOD1", min(most // 3, full // 3)), None]
    levels[2] = studio.lighter(levels[1], f"SM_{name}_LOD2", max(60, most // 14))
    top, counts = file.node(f"SM_{name}"), []
    for item in levels:
        lists = studio.parts(item, more=("paint",))
        counts.append(len(lists["faces"]))
        file.mesh(item.name, lists["position"], lists["faces"], lists["normal"], lists["uv"], material, top, {"_PAINT": lists["paint"]} if lists["paint"].any() else None)
    solid = studio.parts(studio.hull(levels[2], f"UCX_SM_{name}_01"))
    file.mesh(f"UCX_SM_{name}_01", solid["position"], solid["faces"], parent=top)
    size = file.save((OUT if not draft else Path("/tmp/art/props")) / f"{name}.glb")
    del bpy
    print(f"{name}: {counts} triangles, {size / 1024:.0f} KB, {time.time() - start:.0f} s", flush=True)


if __name__ == "__main__":
    for each in [a for a in sys.argv[1:] if not a.startswith("--")] or list(PROPS):
        make(each, "--draft" in sys.argv)
