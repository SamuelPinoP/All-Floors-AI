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
    long = 2.20
    seat = [(-0.255, 0.435), (-0.185, 0.448), (-0.11, 0.444), (-0.035, 0.436), (0.04, 0.430), (0.11, 0.430)]
    back = [(0.188, 0.520, 1.32), (0.213, 0.612, 1.30), (0.238, 0.704, 1.28), (0.262, 0.796, 1.27), (0.286, 0.880, 1.26)]
    tilt = [0.42, 0.06, -0.09, -0.11, -0.04, 0.05]
    for (y, z), lean in zip(seat, tilt):
        k.slab((long, 0.064, 0.030), "slat", (0, y, z), (lean, 0, 0), bevel=0.008, steps=2)
    for y, z, lean in back:
        k.slab((long, 0.076, 0.026), "slat", (0, y - 0.004, z), (lean, 0, 0), bevel=0.008, steps=2)
    from kit import smooth_path

    flat = [(-0.024, -0.009), (0.024, -0.009), (0.024, 0.009), (-0.024, 0.009)]
    thin = [(-0.020, -0.007), (0.020, -0.007), (0.020, 0.007), (-0.020, 0.007)]
    for x in (-0.94, 0, 0.94):
        side = lambda *points: smooth_path([(x, y, z) for y, z in points], 3)  # noqa: B023, E731
        # Front leg, up and under the seat, then the back leg and the back in one sweep.
        k.sweep(side((-0.33, 0.012), (-0.285, 0.06), (-0.245, 0.20), (-0.268, 0.36), (-0.262, 0.412), (-0.18, 0.424), (-0.03, 0.413), (0.10, 0.408), (0.150, 0.445)), flat, "cast", up=(1, 0, 0), bevel=0.004, steps=1)
        k.sweep(side((0.335, 0.012), (0.27, 0.07), (0.175, 0.24), (0.140, 0.40), (0.178, 0.50), (0.232, 0.64), (0.285, 0.80), (0.312, 0.915)), flat, "cast", up=(1, 0, 0), bevel=0.004, steps=1)
        k.sweep(side((-0.235, 0.175), (-0.10, 0.262), (0.05, 0.262), (0.185, 0.215)), thin, "cast", up=(1, 0, 0), bevel=0.003, steps=1)
        for y in (-0.335, 0.34):
            k.box((0.075, 0.105, 0.014), "cast", (x, y, 0), bevel=0.005)
            k.bolt((x, y + 0.028, 0.014))
            k.bolt((x, y - 0.028, 0.014))
        if x:  # arm rests curl at the front
            k.sweep(side((0.236, 0.655), (0.12, 0.672), (-0.06, 0.668), (-0.205, 0.655), (-0.268, 0.618), (-0.262, 0.572), (-0.222, 0.570), (-0.214, 0.602)), [(-0.026, -0.008), (0.026, -0.008), (0.026, 0.008), (-0.026, 0.008)], "cast", up=(1, 0, 0), bevel=0.004, steps=1)
            k.sweep(side((-0.262, 0.42), (-0.285, 0.50), (-0.255, 0.585), (-0.205, 0.640)), thin, "cast", up=(1, 0, 0), bevel=0.003, steps=1)
        for (y, z), lean in zip(seat, tilt):
            k.bolt((x, y - math.sin(lean) * 0.0155, z + math.cos(lean) * 0.0150), (lean, 0, 0), 0.0065)
        for y, z, lean in back:
            k.bolt((x, y - 0.004 - math.sin(lean) * 0.0135, z + math.cos(lean) * 0.0130), (lean, 0, 0), 0.0065)


def litter_bin(k):
    """A round park bin: oak staves on steel hoops around a zinc liner, under a domed lid."""
    k.surface("stave", k.s.wood, light=(0.38, 0.215, 0.105), dark=(0.165, 0.078, 0.034), old=0.35, varnish=0.4)
    k.surface("cast", k.s.painted, tone=(0.030, 0.036, 0.034), wear=0.35, rust=0.4, rough=0.42)
    k.surface("zinc", k.s.steel, tone=(0.42, 0.425, 0.43), brushed=False, rough=0.5)
    k.surface("steel", k.s.steel, rough=0.45)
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
    k.surface("paint", k.s.painted, wear=1.1, rust=1.0, rough=0.46, dirt=1.0)
    k.surface("lid", k.s.plastic, tone=(0.030, 0.031, 0.033), rough=0.55, wear=0.6)
    k.surface("steel", k.s.steel, rough=0.5, brushed=False)
    k.surface("tyre", k.s.rubber)
    k.surface("label", k.s.flat, tone=(0.72, 0.70, 0.62), rough=0.5, dirt=0.9)
    w, d, low, front, back = 1.86, 1.10, 0.155, 1.02, 1.28
    # Side walls are one sheet each, with a sloping top.
    side = [(-d / 2 + 0.013, low), (d / 2 - 0.013, low), (d / 2 - 0.013, back), (-d / 2 + 0.013, front)]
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


def vending_machine(k):
    """A cold drinks machine: a steel cabinet, a lit window with bottles and cans on wire shelves, and a panel to pay at."""
    k.surface("paint", k.s.painted, wear=0.35, rust=0.25, rough=0.30)
    k.surface("dark", k.s.plastic, tone=(0.022, 0.023, 0.026), rough=0.38, wear=0.35)
    k.surface("steel", k.s.steel, rough=0.32)
    k.surface("white", k.s.plastic, tone=(0.80, 0.81, 0.80), rough=0.40, wear=0.15)
    k.surface("screen", k.s.flat, tone=(0.012, 0.055, 0.060), rough=0.12, dirt=0.15)
    drinks = [(0.62, 0.030, 0.026), (0.030, 0.17, 0.52), (0.055, 0.36, 0.10), (0.78, 0.36, 0.018), (0.55, 0.52, 0.46), (0.17, 0.040, 0.24), (0.82, 0.62, 0.05)]
    for i, tone in enumerate(drinks):
        k.surface(f"drink{i}", k.s.flat, tone=tone, rough=0.26, metal=0.25, dirt=0.1)
    w, h, d, foot = 1.20, 2.0, 0.88, 0.09
    left, right, low, top = -0.535, 0.300, 0.62, 1.70
    face = -d / 2
    # The cabinet, open where the window is.
    for x in (-1, 1):
        k.box((0.030, d - 0.10, h - foot), "paint", (x * (w / 2 - 0.015), 0.05, foot), along="z", paint=True, bevel=0.006, steps=3)
    k.slab((w, d - 0.10, 0.030), "paint", (0, 0.05, h - 0.015), paint=True, bevel=0.006, steps=3)
    k.slab((w - 0.03, 0.02, h - foot - 0.02), "paint", (0, d / 2 - 0.012, (h + foot) / 2), paint=True, bevel=0.003)
    k.slab((w - 0.04, d - 0.12, 0.03), "dark", (0, 0.05, foot + 0.016), bevel=0.003)
    # The door is a frame around the window.
    y, thick = face + 0.055, 0.075
    k.slab((w - 0.004, thick, h - 0.014 - top), "paint", (0, y, (h + top) / 2 - 0.007), paint=True, bevel=0.012, steps=3)
    k.slab((w - 0.004, thick, low - foot - 0.02), "paint", (0, y, (low + foot + 0.02) / 2), paint=True, bevel=0.012, steps=3)
    k.slab((left + w / 2 + 0.004, thick, top - low + 0.02), "paint", ((left - w / 2 + 0.002) / 2, y, (top + low) / 2), along="z", paint=True, bevel=0.012, steps=3)
    k.slab((w / 2 - right, thick, top - low + 0.02), "paint", ((right + w / 2) / 2 - 0.001, y, (top + low) / 2), along="z", paint=True, bevel=0.012, steps=3)
    wide, middle = right - left, (left + right) / 2
    for z in (low, top):
        k.slab((wide + 0.03, 0.050, 0.022), "steel", (middle, face + 0.028, z), bevel=0.004)
    for x in (left, right):
        k.slab((0.022, 0.050, top - low + 0.02), "steel", (x, face + 0.028, (low + top) / 2), along="z", bevel=0.004)
    # Inside: a white room with four shelves.
    k.slab((wide + 0.06, 0.01, top - low + 0.06), "white", (middle, 0.17, (low + top) / 2), bevel=0)
    for x in (left - 0.012, right + 0.012):
        k.slab((0.01, 0.50, top - low + 0.06), "white", (x, -0.08, (low + top) / 2), bevel=0)
    for z in (low - 0.014, top + 0.014):
        k.slab((wide + 0.06, 0.50, 0.01), "white", (middle, -0.08, z), bevel=0)
    rows, columns = 4, 7
    for row in range(rows):
        z = low + 0.028 + row * (top - low - 0.01) / rows
        k.slab((wide, 0.42, 0.008), "steel", (middle, -0.08, z), bevel=0)
        k.slab((wide, 0.010, 0.036), "white", (middle, -0.296, z + 0.004), bevel=0.002)
        kinds = [k.luck.randrange(len(drinks)) for _ in range(columns)]
        for i in range(columns):
            x = left + wide * (i + 0.5) / columns
            look, tall = f"drink{kinds[i]}", (row + kinds[i]) % 3 != 0
            r = 0.031 if tall else 0.033
            k.slab((0.036, 0.004, 0.020), look, (x, -0.303, z + 0.004), bevel=0, small=True)
            for deep in (0, 1):
                at, sides = (x + k.luck.uniform(-0.003, 0.003), -0.245 + deep * 0.085, z + 0.004), 7 if deep else 12
                if tall:
                    k.lathe([(r * 0.86, 0), (r, 0.010), (r, 0.060), (r * 0.94, 0.068), (r * 0.94, 0.120), (r, 0.128), (r * 0.98, 0.145), (r * 0.42, 0.188), (r * 0.40, 0.200)], look, at, sides=sides, bevel=0)
                    k.lathe([(r * 0.47, 0.199), (r * 0.47, 0.219), (0, 0.220)], "white", at, sides=sides, bevel=0, small=bool(deep))
                else:
                    k.lathe([(r * 0.80, 0), (r, 0.009), (r, 0.108), (r * 0.82, 0.121)], look, at, sides=sides, bevel=0)
                    k.lathe([(r * 0.82, 0.120), (r * 0.84, 0.123), (r * 0.76, 0.119), (0, 0.118)], "steel", at, sides=sides, bevel=0, small=bool(deep))
    # The panel: a screen, a keypad, a card reader, a coin slot and the coin return.
    px, front = 0.452, face + 0.016
    k.slab((0.180, 0.016, 0.62), "dark", (px, front, 1.36), bevel=0.008, steps=3)
    k.slab((0.140, 0.006, 0.085), "screen", (px, front - 0.008, 1.595), bevel=0.002)
    for row in range(4):
        for i in range(3):
            k.slab((0.034, 0.010, 0.028), "steel", (px - 0.044 + i * 0.044, front - 0.010, 1.495 - row * 0.038), bevel=0.003)
    k.slab((0.110, 0.030, 0.095), "dark", (px, front - 0.016, 1.275), bevel=0.010, steps=3)
    k.slab((0.070, 0.006, 0.006), "screen", (px, front - 0.031, 1.285), bevel=0)
    k.slab((0.060, 0.012, 0.060), "steel", (px, front - 0.010, 1.160), bevel=0.004)
    k.slab((0.005, 0.006, 0.034), "screen", (px, front - 0.0145, 1.160), bevel=0)
    k.slab((0.094, 0.020, 0.080), "steel", (px, face + 0.012, 0.93), bevel=0.006)
    k.slab((0.070, 0.008, 0.054), "dark", (px, face + 0.000, 0.93), bevel=0.003)
    k.rod(0.016, 0.018, "steel", (px, face + 0.020, 0.80), (RIGHT, 0, 0), 14, bevel=0.002)
    # Where the drink falls out.
    k.slab((0.66, 0.030, 0.255), "steel", (middle, face + 0.010, 0.335), bevel=0.008)
    k.slab((0.60, 0.014, 0.195), "dark", (middle, face - 0.004, 0.335), (0.05, 0, 0), bevel=0.004)
    k.slab((0.56, 0.026, 0.022), "dark", (middle, face - 0.014, 0.268), bevel=0.006)
    # A grille at the foot, bolts and adjustable feet.
    for i in range(7):
        k.slab((0.9, 0.010, 0.006), "dark", (0, face + 0.016, 0.135 + i * 0.010), (0.5, 0, 0), bevel=0, small=True)
    k.write("COLD DRINKS", 0.115, "white", (0, face + 0.0165, 1.845), deep=0.006, small=False)
    for x in (-1, 1):
        for q in (-1, 1):
            k.lathe([(0.032, 0), (0.032, 0.012), (0.014, 0.016), (0.014, foot + 0.01)], "steel", (x * 0.52, q * 0.36 + 0.03, 0), sides=12, bevel=0)
        for z in (0.35, 1.05, 1.75):
            k.slab((0.010, 0.050, 0.070), "steel", (w / 2 * 1.0 * x, face + 0.080, z), bevel=0.002, small=True) if x < 0 else None


def planter(k):
    """A square precast planter: a tapered tub with a thick rim and a shadow gap at its foot. The plants are the studio's own."""
    k.surface("cast", k.s.concrete, tone=(0.47, 0.455, 0.425), rough=0.86)
    k.surface("earth", k.s.soil)
    w, h, rim = 1.6, 0.46, 0.095
    k.box((w - 0.26, w - 0.26, 0.05), "cast", (0, 0, 0), bevel=0.006)
    for side in range(4):  # four slabs, mitred, a little wider at the top
        k.frame = k.turned(side * RIGHT)
        a, b = w / 2 - 0.075, w / 2 - 0.045
        shape = [(-a, 0.045), (a, 0.045), (b, h - 0.11), (-b, h - 0.11)]
        k.plate(shape, 0.070, "cast", (0, -(a + b) / 2 + 0.036, 0), (0.0, 0, 0), bevel=0.010, steps=2)
        for x in (-0.36, 0.0, 0.36):
            k.box((0.030, 0.020, h - 0.22), "cast", (x, -b + 0.012, 0.08), along="z", bevel=0.007)
        k.slab((w - rim * 2 + 0.002, rim, 0.105), "cast", (0, -w / 2 + rim / 2, h - 0.0525), bevel=0.014, steps=3)
        k.slab((rim, rim, 0.1052), "cast", (-w / 2 + rim / 2, -w / 2 + rim / 2, h - 0.0525), bevel=0.014, steps=3)
    k.frame = k.turned(0)
    import bmesh

    ground, cells = bmesh.new(), 10
    inside = w - 2 * rim + 0.01
    bmesh.ops.create_grid(ground, x_segments=cells, y_segments=cells, size=inside / 2)
    for v in ground.verts:
        edge = max(abs(v.co.x), abs(v.co.y)) / (inside / 2)
        v.co.z = 0.035 * (1 - edge**2) + k.luck.uniform(-0.008, 0.008) * (1 - edge**6)
    bottom = bmesh.ops.extrude_face_region(ground, geom=list(ground.faces))
    for v in [g for g in bottom["geom"] if isinstance(g, bmesh.types.BMVert)]:
        v.co.z = -0.03
    k.part(ground, "earth", (0, 0, h - 0.075), bevel=0)
    _bed(k, inside / 2, h - 0.06, 0.52)


def _bed(k, half, low, tall):
    """A bed of low evergreen with flowers standing over it. Petals take the studio's colour."""
    import bmesh
    from mathutils import Euler, Matrix, Vector

    greens = [(0.055, 0.115, 0.022), (0.075, 0.150, 0.032), (0.100, 0.180, 0.045), (0.045, 0.092, 0.024)]
    for i, tone in enumerate(greens):
        k.surface(f"leaf{i}", k.s.leaf, tone=tone)
    k.surface("petal", k.s.leaf, tone=(0.80, 0.78, 0.76), veins=0.25)
    k.surface("heart", k.s.flat, tone=(0.62, 0.36, 0.030), rough=0.8)
    beds = [bmesh.new() for _ in greens]

    def place(shape, points, faces, at, turn, size):
        spin = Matrix.Translation(at) @ Euler(turn, "ZYX").to_matrix().to_4x4() @ Matrix.Scale(size, 4)
        verts = [shape.verts.new(spin @ Vector(p)) for p in points]
        for face in faces:
            shape.faces.new([verts[n] for n in face])

    # One leaf: a pointed oval folded along its middle and bent down at the tip.
    leaf = [(0, 0, 0), (-0.21, 0.30, 0.05), (0, 0.34, 0.0), (0.21, 0.30, 0.05), (-0.17, 0.66, 0.02), (0, 0.70, -0.04), (0.17, 0.66, 0.02), (0, 1.0, -0.16)]
    leaf_faces = [(0, 2, 1), (0, 3, 2), (1, 2, 5, 4), (2, 3, 6, 5), (4, 5, 7), (5, 6, 7)]
    dome = lambda x, y: tall * 0.62 * (1 - (abs(x) / half) ** 3.2) ** 0.5 * (1 - (abs(y) / half) ** 3.2) ** 0.5  # noqa: E731
    count = 28
    for i in range(count):
        for j in range(count):
            x = (-1 + 2 * (i + 0.5 + k.luck.uniform(-0.5, 0.5)) / count) * half * 0.97
            y = (-1 + 2 * (j + 0.5 + k.luck.uniform(-0.5, 0.5)) / count) * half * 0.97
            up = dome(x, y) * k.luck.uniform(0.66, 1.0)
            out = math.atan2(x, -y) + math.pi + k.luck.uniform(-1.1, 1.1)
            lift = 1.05 - 0.75 * max(abs(x), abs(y)) / half + k.luck.uniform(-0.35, 0.35)
            place(beds[k.luck.randrange(4)], leaf, leaf_faces, (x, y, low + up), (lift, k.luck.uniform(-0.4, 0.4), out), k.luck.uniform(0.080, 0.128))
    for shape, look in zip(beds, (f"leaf{i}" for i in range(4))):
        k.part(shape, look, bevel=0, sheet=True)
    petals, hearts, stems = bmesh.new(), bmesh.new(), bmesh.new()
    petal = [(0, 0.10, 0), (-0.20, 0.55, 0.12), (0.20, 0.55, 0.12), (-0.13, 0.92, 0.10), (0.13, 0.92, 0.10)]
    for i in range(46):
        x, y = k.luck.uniform(-0.88, 0.88) * half, k.luck.uniform(-0.88, 0.88) * half
        z, size = low + dome(x, y) + k.luck.uniform(0.05, 0.15), k.luck.uniform(0.040, 0.062)
        face = (k.luck.uniform(-0.5, 0.5) + 0.25, k.luck.uniform(-0.5, 0.5), 0)
        for n in range(6):
            place(petals, petal, [(0, 2, 1), (1, 2, 4, 3)], (x, y, z), (face[0], face[1], n / 6 * 2 * math.pi), size)
        place(hearts, [(math.cos(a) * 0.20, math.sin(a) * 0.20, 0.06) for a in (0, 1.257, 2.513, 3.770, 5.027)] + [(0, 0, 0.19)], [(n, (n + 1) % 5, 5) for n in range(5)], (x, y, z), face, size)
        place(stems, [(-0.0025, 0, 0), (0.0025, 0, 0), (0.0025, 0, 1), (-0.0025, 0, 1)], [(0, 1, 2, 3)], (x, y, low + dome(x, y) * 0.6), (0, 0, k.luck.uniform(0, 3)), z - low - dome(x, y) * 0.6)
    k.part(petals, "petal", bevel=0, paint=True, sheet=True)
    k.part(hearts, "heart", bevel=0, sheet=True)
    k.part(stems, "leaf1", bevel=0, sheet=True, small=True)


def _column(k, outline, look, flutes=0, z=(0.0, 0.0), sides=24):
    """A turned column, with flutes cut into it between two heights."""
    import bmesh

    shape, rings = bmesh.new(), []
    for radius, height in outline:
        ring = []
        for i in range(sides):
            a = i / sides * 2 * math.pi
            deep = 0.10 * radius if flutes and z[0] < height < z[1] and i % 2 else 0
            ring.append(shape.verts.new((math.cos(a) * (radius - deep), math.sin(a) * (radius - deep), height)))
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for i in range(sides):
            n = (i + 1) % sides
            shape.faces.new((a[i], a[n], b[n], b[i]))
    shape.faces.new(rings[0][::-1])
    shape.faces.new(rings[-1])
    return k.part(shape, look, along="z", bevel=0)


def streetlight_old(k):
    """A cast iron street lamp: a panelled base, a fluted column with collars, and a swan neck that holds a bell lantern."""
    from kit import smooth_path

    k.surface("cast", k.s.iron, tone=(0.022, 0.027, 0.026), rough=0.40, wear=0.25)
    k.surface("steel", k.s.steel, rough=0.5)
    k.surface("white", k.s.plastic, tone=(0.80, 0.80, 0.78), rough=0.35, wear=0.05)
    h = 8.0
    top, reach = h * 0.86, 1.35
    # Eight-sided plinth, then rings, flutes and collars.
    k.lathe([(0.265, 0), (0.265, 0.050), (0.235, 0.075), (0.215, 0.090), (0.205, 0.110), (0.205, 0.560), (0.215, 0.575), (0.215, 0.605), (0.185, 0.635), (0.150, 0.660)], "cast", sides=8, bevel=0.008, limit=20)
    for i in range(8):
        a = (i + 0.5) / 8 * 2 * math.pi
        k.slab((0.018, 0.100, 0.34), "cast", (math.cos(a) * 0.186, math.sin(a) * 0.186, 0.335), (0, 0, a), along="z", bevel=0.008)
        k.bolt((math.cos(a) * 0.236, math.sin(a) * 0.236, 0.056), size=0.012, round_head=False)
    rings = lambda z, r: [(r, z - 0.045), (r + 0.016, z - 0.035), (r + 0.030, z - 0.018), (r + 0.032, z), (r + 0.030, z + 0.018), (r + 0.016, z + 0.035), (r, z + 0.045)]  # noqa: E731
    k.lathe([(0.120, 0.640), *rings(0.72, 0.112), (0.108, 0.80), (0.118, 0.98), (0.104, 1.10), (0.092, 1.16), *rings(1.23, 0.086), (0.080, 1.30)], "cast", sides=24, bevel=0)
    _column(k, [(0.080, 1.28), (0.080, 1.34), (0.0795, 1.36), (0.066, 3.68), (0.066, 3.70), (0.066, 3.76)], "cast", 12, (1.35, 3.69))
    k.lathe([(0.064, 3.72), *rings(3.82, 0.066), (0.062, 3.90)], "cast", sides=24, bevel=0)
    _column(k, [(0.061, 3.88), (0.061, 3.96), (0.061, 3.98), (0.050, top - 0.42), (0.050, top - 0.40), (0.050, top - 0.34)], "cast", 12, (3.97, top - 0.41))
    k.lathe([(0.048, top - 0.36), *rings(top - 0.27, 0.050), (0.046, top - 0.19), (0.044, top)], "cast", sides=20, bevel=0)
    bends = 14
    neck = [(0, -(reach / 2 - math.cos(i / bends * math.pi) * reach / 2), top + math.sin(i / bends * math.pi) * reach * 0.62) for i in range(bends + 1)]
    k.tube([(0, 0, top - 0.05), *neck, (0, -reach, top - 0.06)], 0.034, "cast", sides=14, up=(1, 0, 0))
    # A scroll in the crook of the neck.
    curl = [(0, -0.05 - 0.36 * t - 0.17 * math.sin(t * math.pi * 1.9) * t, top + 0.02 + 0.62 * t - 0.24 * t * t) for t in [i / 16 for i in range(17)]]
    k.tube(curl, 0.014, "cast", sides=8, up=(1, 0, 0), scale=lambda t: 1.15 - 0.45 * t)
    ball = lambda at, r: k.lathe([(0, -r), (r * 0.62, -r * 0.78), (r, 0), (r * 0.62, r * 0.78), (0, r)], "cast", at, sides=12, bevel=0)  # noqa: E731
    ball(curl[-1], 0.030)
    ball((0, 0, top + 0.02), 0.058)
    # The lantern: a vented cap, a bell and a ring that holds the glass.
    z = top - 0.02
    k.lathe([(0.040, z - 0.045), (0.056, z - 0.055), (0.060, z - 0.075), (0.052, z - 0.095), (0.075, z - 0.105), (0.080, z - 0.130), (0.090, z - 0.140), (0.150, z - 0.160), (0.215, z - 0.190), (0.262, z - 0.225), (0.278, z - 0.245), (0.276, z - 0.258), (0.262, z - 0.258), (0.205, z - 0.205), (0.10, z - 0.165), (0.0, z - 0.160)], "cast", (0, -reach, 0), sides=32, bevel=0)
    k.lathe([(0.255, z - 0.250), (0.200, z - 0.210), (0.0, z - 0.200)], "white", (0, -reach, 0), sides=24, bevel=0)
    k.lathe([(0.194, z - 0.236), (0.204, z - 0.240), (0.204, z - 0.262), (0.192, z - 0.264), (0.190, z - 0.238)], "cast", (0, -reach, 0), sides=28, bevel=0)
    k.lathe([(0.137, z - 0.545), (0.142, z - 0.553), (0.128, z - 0.572), (0.070, z - 0.592), (0.030, z - 0.600), (0.026, z - 0.620), (0, z - 0.628)][::-1], "cast", (0, -reach, 0), sides=24, bevel=0)
    for i in range(4):
        a = i * RIGHT + 0.785
        k.tube([(math.cos(a) * 0.197, -reach + math.sin(a) * 0.197, z - 0.255), (math.cos(a) * 0.139, -reach + math.sin(a) * 0.139, z - 0.552)], 0.0055, "cast", sides=6)
    k.slab((0.110, 0.010, 0.26), "cast", (0, -0.2, 0.33), bevel=0.004)


def streetlight_modern(k):
    """A slim road lamp: a tapered steel mast on a bolted plate, with a bowed arm and a flat LED head."""
    from kit import smooth_path

    k.surface("mast", k.s.painted, tone=(0.115, 0.122, 0.130), wear=0.30, rust=0.35, rough=0.42)
    k.surface("steel", k.s.steel, rough=0.45)
    k.surface("dark", k.s.plastic, tone=(0.020, 0.021, 0.022), rough=0.5)
    h = 8.0
    top, reach, bend = h * 0.97, 1.9, h * 0.80
    k.slab((0.36, 0.36, 0.028), "mast", (0, 0, 0.014), bevel=0.006)
    for i in range(4):
        a = i * RIGHT + math.pi / 4
        at = (math.cos(a) * 0.200, math.sin(a) * 0.200)
        k.rod(0.013, 0.085, "steel", (*at, 0.02), sides=8, bevel=0)
        k.rod(0.027, 0.022, "steel", (*at, 0.028), sides=6, bevel=0.002)
        k.plate([(0, 0), (0.075, 0), (0.0, 0.14)], 0.010, "mast", (math.cos(i * RIGHT) * 0.085, math.sin(i * RIGHT) * 0.085, 0.027), (0, 0, i * RIGHT), bevel=0.002)
    k.lathe([(0.100, 0.02), (0.100, 1.28), (0.096, 1.31), (0.086, 1.34), (0.052, bend - 0.02), (0.052, bend + 0.02)], "mast", sides=24, bevel=0)
    k.slab((0.110, 0.014, 0.34), "mast", (0, -0.096, 0.72), along="z", bevel=0.006, steps=3)
    for z in (0.58, 0.86):
        k.bolt((0, -0.103, z), (RIGHT, 0, 0), 0.007)
    k.slab((0.070, 0.004, 0.090), "steel", (0, -0.103, 1.55), bevel=0.002)
    arm = [(0, -reach * 0.62 * (1 - math.cos(i / 12 * RIGHT)), bend + math.sin(i / 12 * RIGHT) * (top - bend)) for i in range(13)]
    k.tube([(0, 0, bend - 0.10), *arm, (0, -reach * 0.80, top + 0.022)], 0.043, "mast", sides=16, up=(1, 0, 0), scale=lambda t: 1.18 - 0.30 * t)
    k.lathe([(0.055, bend - 0.12), (0.062, bend - 0.11), (0.062, bend + 0.01), (0.054, bend + 0.02)], "mast", sides=24, bevel=0)
    # The head: a flat casting with cooling ribs on its back and a dark rim round the light.
    y0 = -reach * 0.70
    outline = [(-0.10, 0.02), (-0.155, -0.10), (-0.170, -0.30), (-0.160, -0.55), (-0.125, -0.645), (0.125, -0.645), (0.160, -0.55), (0.170, -0.30), (0.155, -0.10), (0.10, 0.02)]
    k.plate(outline, 0.060, "mast", (0, y0, top + 0.032), (-RIGHT, 0, 0), bevel=0.018, steps=3)
    for i in range(9):
        k.box((0.007, 0.34, 0.026), "mast", (-0.104 + i * 0.026, y0 - 0.32, top + 0.058), along="y", bevel=0.002, small=True)
    k.slab((0.085, 0.15, 0.085), "mast", (0, y0 + 0.03, top + 0.028), along="y", bevel=0.016, steps=3)
    k.slab((0.300, 0.560, 0.012), "dark", (0, y0 - 0.31, top - 0.008), bevel=0.004)
    k.lathe([(0.030, 0), (0.030, 0.022), (0.022, 0.032), (0, 0.034)], "dark", (0, y0 - 0.06, top + 0.062), sides=14, bevel=0)


PROPS = {
    "crate": (crate, 5200), "barrel": (barrel, 4200), "pallet": (pallet, 3600), "bench": (bench, 7000), "litter_bin": (litter_bin, 6000),
    "hydrant": (hydrant, 6500), "traffic_cone": (traffic_cone, 1800), "road_barrier": (road_barrier, 1500), "dumpster": (dumpster, 7500),
    "vending_machine": (vending_machine, 9000), "planter": (planter, 5200), "streetlight_old": (streetlight_old, 6000), "streetlight_modern": (streetlight_modern, 3200),
}


# Things people walk right up to get finer pictures.
LARGE = {"bench", "crate", "dumpster", "vending_machine"}

# Leaves are thin sheets seen from both sides.
LEAFY = {"planter"}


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
    side = 512 if draft else 2048 if name in LARGE else 1024
    maps = kit.bake_self(whole, side, 4 if draft else 6)
    shade = maps["shade"][..., 0]
    colour = studio.bytes_(studio.srgb(maps["colour"] * (0.72 + 0.28 * shade[..., None])))
    orm = studio.bytes_(studio.halved(np.stack([shade, maps["finish"][..., 1], maps["finish"][..., 2]], -1)))
    file = Glb({"title": name.replace("_", " "), "author": "All Floors AI", "license": "CC0-1.0"})
    material = file.material(name, colour, studio.bytes_(maps["normal"]), orm, **({"doubleSided": True} if name in LEAFY else {}))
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
