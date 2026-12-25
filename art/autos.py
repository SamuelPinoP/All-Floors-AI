"""Cars: bodywork from smooth curves, cut into panels, with lamps, wheels and an inside.

    python art/autos.py [name ...] [--draft]

x runs towards the nose, y to the car's left, z up, in metres. The ground is at z = 0 and the middle of the car at x = 0.
"""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
from implicit import F, cut, gradient, settle, smax, smin, soft, step, surface  # noqa: E402
from shells import DETAIL, Part, away, borders, lathe, lip, moved, solid, sweep, thin, walls  # noqa: E402


class Car:
    """The outside of a car as one function, from a few curves a designer would draw."""

    def __init__(self, **spec):
        self.hinged = 4
        self.__dict__.update(spec)
        self.top_, self.roof_ = soft(*self.top), soft(*self.roof)
        self.nose_, self.tail_, self.section_ = soft(*self.nose), soft(*self.tail), soft(*self.section)

    def side(self, x, z):
        """How far out the flank is at each length and height."""
        plan = self.half - self.pinch[0] * np.clip(x - self.axles[0], 0, None) ** 2 - self.pinch[1] * np.clip(self.axles[1] - x, 0, None) ** 2
        out = plan - self.section_(z)
        # A crease along the flank with a hollow under it.
        crease = self.crease[0] + self.crease[1] * (x - self.axles[1])
        under = crease - z
        fade = step(self.axles[1] - 0.75, self.axles[1] - 0.3, x) * (1 - step(self.axles[0] - 0.25, self.axles[0] + 0.45, x))
        out = out - self.crease[2] * fade * step(-0.004, 0.012, under) * np.exp(-np.clip(under, 0, None) / 0.11)
        # Hollows for fingers behind the door handles.
        for at in self.handles:
            out = out - 0.020 * np.exp(-(((x - at[0]) / 0.075) ** 4) - ((z - at[1]) / 0.030) ** 4)
        # Wheel arches swell a little.
        for axle in self.axles:
            r = np.hypot(x - axle, z - self.wheel)
            out = out + self.flare * np.exp(-((r - self.arch) / 0.055) ** 2) * step(0.0, 0.25, z - self.wheel + 0.18)
        return out

    def lower(self, p):
        x, y, z = p[:, 0], np.abs(p[:, 1]), p[:, 2]
        t = y / self.half
        flank = y - self.side(x, z)
        slope = self.top_(x, 1)
        dome = self.power * step(self.half * 0.66, self.half * 0.52, y + 0.10 * (x - 1.2)) * step(0.8, 1.4, x) * step(2.34, 1.9, x)
        lid = (z - (self.top_(x) + dome - self.crown * t**2 - self.edge * t**6)) / np.sqrt(1 + slope**2)
        nose = x - (self.nose_(z) - self.bow[0] * t**2 - self.bow[1] * t**5)
        tail = (self.tail_(z) + self.bow[2] * t**2 + self.bow[3] * t**6) - x
        d = smax(flank, lid, self.round[0])
        d = smax(d, smax(nose, tail, 0.01) * 0.86, self.round[1])
        return smax(d, self.clear - z, 0.05)

    def cabin(self, p):
        x, y, z = p[:, 0], np.abs(p[:, 1]), p[:, 2]
        front = step(self.middle - 0.5, self.middle + 0.5, x)
        bent = x + y**2 * (self.wrap[0] * front - self.wrap[1] * (1 - front))
        slope = self.roof_(bent, 1)
        roof = (z - (self.roof_(bent) - self.dome * y**2)) / np.sqrt(1 + slope**2)
        up = z - self.belt
        wide = self.glass[0] - self.glass[1] * up - self.glass[2] * up**2
        wide = wide - self.taper * np.clip(self.middle - x, 0, None) ** 2 - self.taper * 0.5 * np.clip(x - self.middle, 0, None) ** 2
        # It ends with the tail, never behind it.
        end = self.tail_(np.minimum(z, self.tail[-1][0])) + 0.02 + self.bow[2] * (y / self.half) ** 2 + self.bow[3] * (y / self.half) ** 6 - x
        return smax(smax(smax((y - wide) * 0.9, roof, self.round[2]), end, self.round[2]), self.belt - 0.16 - z, 0.04)

    def __call__(self, p):
        return smin(self.lower(p), self.cabin(p), self.round[3])


    # The outlines that cut the shell into panels. Each is below 0 inside; x and z are seen from the side, y from the front.

    def wide(self, x, z):
        up = z - self.belt
        wide = self.glass[0] - self.glass[1] * up - self.glass[2] * up**2
        return wide - self.taper * np.clip(self.middle - x, 0, None) ** 2 - self.taper * 0.5 * np.clip(x - self.middle, 0, None) ** 2

    def windows(self, p, grow=0.0):
        """The glass along the side, from the front pillar to the back one."""
        x, y, z = p[:, 0], p[:, 1], p[:, 2]
        d = smax(z - (self.roof_(x) - self.rail - 0.045 * step(self.middle + 0.2, self.middle + 1.0, x)), self.sill[0] + self.sill[1] * (x - self.axles[1]) - z, 0.03)
        d = smax(d, (self.back[0] + self.back[1] * (z - 1.0)) - x, 0.05)
        return np.maximum(d, (self.wide(x, z) - 0.13 - y)) - grow

    def screen(self, p, grow=0.0):
        x, y, z = p[:, 0], p[:, 1], p[:, 2]
        d = smax(y - (self.wide(x, z) - self.post), z - (self.header[0] - 0.05 * y**2), 0.05)
        d = smax(d, self.cowl[1] - self.cowl[2] * y**2 - z, 0.04)
        return np.maximum(d, self.middle + 0.25 - x) - grow

    def hatch(self, p, grow=0.0):
        """The rear window."""
        x, y, z = p[:, 0], p[:, 1], p[:, 2]
        d = smax(y - (self.wide(x, z) - self.post - 0.03), z - (self.header[1] - 0.05 * y**2), 0.05)
        d = smax(d, self.deck[1] - z, 0.04)
        return np.maximum(d, x - self.middle + 0.25) - grow

    def around(self, p, end):
        """How far a spot is from the middle of the nose (1) or the tail (-1), measured along the skin round the corner."""
        tip = self.nose[3][1] if end > 0 else self.tail[3][1]
        return p[:, 1] + 0.9 * np.clip((tip - p[:, 0]) * end, 0, None)

    def lamp(self, p, end, grow=0.0):
        t, z = self.around(p, end), p[:, 2]
        low, high, (start, stop) = (self.head if end > 0 else self.rear)
        d = smax(z - line_(high)(t), line_(low)(t) - z, 0.012)
        d = smax(d, smax(start - t, t - stop, 0.01), 0.02)
        return np.maximum(d, -end * p[:, 0]) - grow

    def spot(self, t, z, end):
        """The place on the skin that is `t` round from the middle of the nose or the tail, at a height."""
        t, z = np.broadcast_arrays(np.asarray(t, F), np.asarray(z, F))
        tip = self.nose[3][1] if end > 0 else self.tail[3][1]
        low, high = np.zeros(t.size, F), t.ravel().copy()
        put = lambda y: np.stack([tip - end * (t.ravel() - y) / 0.9, y, z.ravel()], 1).astype(F)  # noqa: E731
        for _ in range(24):
            y = (low + high) / 2
            inside = self.lower(put(y)) < 0
            low, high = np.where(inside, y, low), np.where(inside, high, y)
        return put((low + high) / 2)

    def vent(self, p, grow=0.0):
        """A slot in each corner of the front bumper."""
        t, z = self.around(p, 1), p[:, 2]
        low, high, start, wide, lean = self.slot
        middle = start + lean * (z - low)
        d = smax(smax(z - high, low - z, 0.02), np.abs(t - middle) - wide, 0.025)
        return np.maximum(d, -p[:, 0]) - grow

    def grille(self, p, which, grow=0.0):
        t, z = p[:, 1], p[:, 2]
        low, high, wide, lean = self.grilles[which]
        d = smax(smax(z - high, low - z, 0.01), t - (wide + lean * (z - low)), 0.03)
        return np.maximum(d, -p[:, 0]) - grow

    def doors(self, p):
        x, y, z = p[:, 0], p[:, 1], p[:, 2]
        front = self.door[0] - 0.10 * np.clip(z - 0.78, 0, None) - 0.16 * np.clip(0.55 - z, 0, None) ** 1.5
        r = self.arch + 0.045
        behind = self.axles[1] + np.sqrt(np.clip(r**2 - np.clip(z - self.wheel, 0, r) ** 2, 0.0, None))
        behind = np.maximum(behind, self.door[2] + self.door[3] * (z - 1.0))
        d = smax(smax(x - front, behind - x, 0.04), smax(self.door[4] - z, z - (self.roof_(x) - self.rail - 0.045 * step(self.middle + 0.2, self.middle + 1.0, x) + 0.036), 0.02), 0.05)
        return np.maximum(d, self.wide(x, np.maximum(z, self.belt)) - 0.15 - y)

    def between(self, p):
        """The line where the front door ends and the rear one starts."""
        return p[:, 0] - (self.door[1] + 0.03 * np.clip(p[:, 2] - 0.95, 0, None))

    def bonnet(self, p):
        x, y, z = p[:, 0], p[:, 1], p[:, 2]
        side = self.lid[0] + self.lid[1] * (2.1 - x)
        d = smax(y - side, (self.cowl[0] + 0.02 - 0.30 * y**2) - x, 0.05)
        return smax(d, line_(self.head[1])(self.around(p, 1)) * 0 + self.lid[2] + self.lid[3] * y**2 - z, 0.03)

    def boot(self, p):
        x, y, z = p[:, 0], p[:, 1], p[:, 2]
        d = smax(y - self.deck[2], x - (self.deck[0] + 0.16 * y**2), 0.06)
        return smax(d, self.deck[3] - z, 0.05)

    def bumper(self, p, end):
        """Below 0 on the bumper: under a line from the wheel arch to the lamp and on across the nose or the tail."""
        t, z = self.around(p, end), p[:, 2]
        return np.maximum(z - line_(self.joint[0 if end > 0 else 1])(t), (self.axles[0 if end > 0 else 1] - p[:, 0]) * end)


    def out_at(self, x, z):
        """How far to the side the skin is at a length and a height, for things that sit on it."""
        x, z = np.broadcast_arrays(np.asarray(x, F), np.asarray(z, F))
        low, high = np.zeros(x.size, F), np.full(x.size, 1.2, F)
        for _ in range(24):
            y = (low + high) / 2
            inside = self(np.stack([x.ravel(), y, z.ravel()], 1)) < 0
            low, high = np.where(inside, y, low), np.where(inside, high, y)
        return ((low + high) / 2).reshape(x.shape)

    def end_at(self, y, z, end):
        """Where the nose (1) or the tail (-1) is at a width and a height."""
        y, z = np.broadcast_arrays(np.asarray(y, F), np.asarray(z, F))
        low, high = np.zeros(y.size, F), np.full(y.size, self.long / 2 + 0.3, F)
        for _ in range(24):
            x = (low + high) / 2
            inside = self.lower(np.stack([x * end, y.ravel(), z.ravel()], 1)) < 0
            low, high = np.where(inside, x, low), np.where(inside, high, x)
        return ((low + high) / 2).reshape(y.shape) * end


def line_(points, made={}):  # noqa: B006
    from implicit import line

    key = tuple(points)
    if key not in made:
        made[key] = line(*points)
    return made[key]


SEDAN = dict(
    long=4.74, half=0.925, wheel=0.338, arch=0.392, axles=(1.46, -1.38), clear=0.165,
    top=[(2.42, 0.60), (2.30, 0.700), (2.05, 0.780), (1.60, 0.868), (1.15, 0.940), (0.7, 0.985), (-0.4, 1.02), (-1.4, 1.055), (-1.9, 1.075), (-2.25, 1.080), (-2.42, 1.05)],
    crown=0.035, edge=0.05,
    roof=[(1.35, 0.79), (1.10, 0.945), (0.70, 1.165), (0.30, 1.345), (-0.10, 1.432), (-0.50, 1.447), (-0.95, 1.405), (-1.40, 1.285), (-1.80, 1.135), (-2.10, 1.0)],
    dome=0.075, middle=-0.35, wrap=(0.42, 0.34), belt=0.96, glass=(0.830, 0.40, 0.22), taper=0.035,
    nose=[(0.15, 2.22), (0.28, 2.315), (0.42, 2.355), (0.56, 2.370), (0.66, 2.355), (0.76, 2.29), (0.9, 2.15)],
    tail=[(0.15, -2.20), (0.30, -2.315), (0.50, -2.355), (0.72, -2.365), (0.90, -2.345), (1.02, -2.33), (1.15, -2.26)],
    section=[(0.12, 0.115), (0.22, 0.058), (0.34, 0.036), (0.50, 0.026), (0.66, 0.010), (0.80, 0.000), (0.90, 0.020), (1.00, 0.070), (1.10, 0.16)],
    pinch=(0.075, 0.075), bow=(0.13, 0.36, 0.06, 0.26), crease=(0.835, 0.018, 0.013), flare=0.016, power=0.014, diffuser=0.105, slot=(0.262, 0.430, 0.86, 0.030, 0.35), round=(0.075, 0.16, 0.10, 0.06),
    handles=((0.0, 0.868), (-1.05, 0.878)), bright=False, mirror=(0.80, 1.01), plates=(0.402, 0.765), exhaust=(0.56, 0.66),
    rim=0.735, tyre=0.225, spokes=(5, 0.21, 0.066, 0.12), places=(0.03, -0.86, 0.37),
    rail=0.115, sill=(0.992, -0.008), back=(-1.50, 0.75), post=0.100, header=(1.352, 1.350), cowl=(1.02, 0.985, 0.03), deck=(-1.92, 1.112, 0.67, 0.665),
    head=([(0.50, 0.668), (0.80, 0.640), (1.10, 0.640), (1.45, 0.745)], [(0.50, 0.695), (0.80, 0.712), (1.10, 0.752), (1.45, 0.790)], (0.50, 1.42)),
    rear=([(0.0, 0.870), (0.55, 0.862), (0.85, 0.815), (1.25, 0.850)], [(0.0, 0.898), (0.55, 0.905), (0.85, 0.935), (1.25, 0.950)], (-1.0, 1.24)),
    grilles=[(0.468, 0.622, 0.42, 0.42), (0.225, 0.345, 0.66, -0.35)],
    rails=None, cladding=0.0, twin=False, pillar=(-0.145, 0.03, 0.036), quarter=((-1.18, 0.55, 0.020),), eyes=(0.74, 0.92, 1.09), bars=(7, 3),
    door=(1.00, -0.14, -1.33, 0.62, 0.245), lid=(0.70, 0.06, 0.722, -0.02),
    joint=([(0.0, 0.716), (0.50, 0.708), (0.80, 0.655), (1.10, 0.632), (1.45, 0.600), (1.7, 0.585)], [(0.0, 0.655), (0.6, 0.660), (0.9, 0.72), (1.25, 0.735), (1.7, 0.72)]),
)


GAP, ROUND = 0.0022, 0.0030


def shell_of(car: Car, cell: float, level: int = 0) -> list[Part]:
    """The left half of the outside, cut into panels with rounded edges, and what sits in its openings."""
    points, faces = surface(car, (-car.long / 2 - 0.12, -1.5 * cell, 0.08), (car.long / 2 + 0.12, car.half + 0.12, max(h for _, h in car.roof) + 0.12), cell)
    _, (points, faces, _) = cut(points, faces, points[:, 1].copy())
    parts: list[Part] = []
    shell = (points, faces)

    def take(outline, room=0.0):
        """Cut a region out of the shell, a little larger than what will fill it."""
        nonlocal shell
        inside, outside = cut(*shell, outline(shell[0]) - room)
        shell = outside[:2]
        return inside[:2]

    def even(outline):
        """The outline measured along the skin, so a gap is as wide on a slope as on a flat."""
        def value(p):
            g, size = gradient(outline, p, 0.002)
            n, _ = gradient(car, p)
            return outline(p) / np.maximum(size * np.sqrt(np.clip(1 - (g * n).sum(1) ** 2, 0.02, 1)), 0.15)
        return value

    def split(outline, half=GAP + ROUND):
        """Cut a panel out along a gap."""
        nonlocal shell
        inside, outside = cut(*shell, even(outline)(shell[0]) - half)
        shell = outside[:2]
        return cut(*inside[:2], even(outline)(inside[0]) + half)[0][:2]

    def skin(mesh, name, look="paint", node="Body", per=850, inward=0.0, edge=True, deep=0.016):
        if len(mesh[1]) == 0:
            return None
        p, f = thin(*mesh, per=per)
        n, _ = gradient(car, p)
        n[np.abs(p[:, 1]) < 1e-3, 1] = 0
        n /= np.linalg.norm(n, axis=1, keepdims=True)
        p = (p - n * inward).astype(F)
        parts.append(Part(name, look, p, f, n, node))
        if edge and level == 1:
            parts.append(Part(name + "Fold", "dark", *lip(p, f, n, ROUND, deep, lambda q: np.abs(q[:, 1]) > 1e-3)[1], node))
        elif edge and level == 0:
            strip, wall = lip(p, f, n, ROUND, deep, lambda q: np.abs(q[:, 1]) > 1e-3)
            parts.append(Part(name + "Edge", look, *strip, node))
            parts.append(Part(name + "Fold", "dark", *wall, node))
        return p, f, n

    arch = lambda p: np.maximum(np.minimum(np.hypot(p[:, 0] - car.axles[0], p[:, 2] - car.wheel), np.hypot(p[:, 0] - car.axles[1], p[:, 2] - car.wheel)) - car.arch, 0.45 - p[:, 1])  # noqa: E731
    take(arch, ROUND)
    if car.cladding:
        # Black plastic round the arches of a car that goes off the road.
        skin(take(arch, car.cladding), "Cladding", "plastic", per=500, inward=-0.004, edge=level == 0, deep=0.02)
    # Glass along the side in pieces, with rubber round each.
    side = take(car.windows, 0.016 + ROUND)
    posts = [car.pillar, *car.quarter]
    pane = lambda p: np.maximum(car.windows(p), 0.028 - np.min([np.abs(p[:, 0] - at - lean * (p[:, 2] - 1.0)) - wide for at, lean, wide in posts], 0))  # noqa: E731
    if level > 1:
        skin(side, "Windows", "gloss", per=500, inward=0.004, edge=False)
        for outline in (car.screen, car.hatch):
            skin(take(outline, 0.008), "Windows", "gloss", per=500, inward=0.004, edge=False)
        for end, look in ((1, "lamp"), (-1, "tail")):
            skin(take(lambda p: car.lamp(p, end)), "Lamps", look, per=900, edge=False)  # noqa: B023
        for which in range(len(car.grilles)):
            skin(take(lambda p: car.grille(p, which)), "Grille", "dark", per=600, edge=False)  # noqa: B023
        skin(take(lambda p: p[:, 2] - car.clear - 0.06), "Skirt", "plastic", per=500, edge=False)
        skin(shell, "Shell", per=1100, edge=False)
        under(car, parts)
        return parts
    glass, seal = cut(*side, pane(side[0]))
    front, rear = cut(*glass[:2], posts[0][0] - glass[0][:, 0])
    skin(front[:2], "WindowFront", "glass", "Door_F", 260, 0.005, False)
    skin(rear[:2], "WindowRear", "glass", "Door_R", 260, 0.005, False)
    front, rear = cut(*seal[:2], posts[0][0] - seal[0][:, 0])
    skin(front[:2], "SealFront", "gloss", "Door_F", 500, 0.002, False)
    skin(rear[:2], "SealRear", "gloss", "Door_R", 500, 0.002, False)
    for outline, name in ((car.screen, "Windscreen"), (car.hatch, "RearWindow")):
        region = take(outline, 0.008 + ROUND)
        clear, dark = cut(*region, outline(region[0]) + 0.035)
        skin(clear[:2], name, "glass", "Body" if name == "Windscreen" else "Boot_", 260, 0.004, False)
        skin(dark[:2], name + "Frame", "gloss", "Body", 420, 0.004, False)
    lamps_of(car, take, parts, skin)
    grilles_of(car, take, parts, skin)
    # Black along the bottom.
    behind = lambda p: step(0.80, 0.66, car.around(p, -1)) * (p[:, 0] < -1.6)  # noqa: E731
    low = take(lambda p: p[:, 2] - (car.clear + 0.060 + 0.012 * step(1.6, 2.3, np.abs(p[:, 0])) + car.diffuser * behind(p)))
    skin(low, "Skirt", "plastic", per=420, inward=0.004, edge=False)
    door = split(car.doors)
    front, rear = cut(*door, -(car.between(door[0]) - GAP - ROUND))
    skin(front[:2], "DoorFront", node="Door_F")
    rear = cut(*rear[:2], car.between(rear[0]) + GAP + ROUND)[0]
    skin(rear[:2], "DoorRear", node="Door_R")
    skin(split(car.bonnet), "Bonnet", node="Bonnet")
    gate = split(car.boot)
    if car.twin:
        gate = cut(*gate, -(gate[0][:, 1] - GAP - ROUND))[0][:2]
    skin(gate, "BootLid", node="Boot")
    skin(split(lambda p: car.bumper(p, 1)), "BumperFront")
    skin(split(lambda p: car.bumper(p, -1)), "BumperRear")
    skin(shell, "Shell", per=850, deep=0.03)
    under(car, parts)
    fittings(car, parts)
    return parts


def under(car, parts):
    """Wheel wells, a flat floor below, and what closes the car off inside."""
    inner, turn = 0.50, np.linspace(-0.35, np.pi + 0.35, 26)
    for axle in car.axles:
        r = car.arch + 0.004
        x, z = axle + np.cos(turn) * r, np.maximum(car.wheel + np.sin(turn) * r, car.clear - 0.01)
        out = car.out_at(x, np.maximum(z, car.clear + 0.03)) - 0.012
        a, b = np.stack([x, np.full_like(x, inner), z], 1), np.stack([x, out, z], 1)
        i = np.arange(len(turn) - 1)
        n = np.stack([-np.cos(turn), np.zeros_like(turn), -np.sin(turn)], 1)
        faces = np.concatenate([np.stack([i, i + len(turn), i + len(turn) + 1], 1), np.stack([i, i + len(turn) + 1, i + 1], 1)])
        parts.append(Part("WheelWell", "dark", np.concatenate([a, b]).astype(F), faces[:, ::-1], np.concatenate([n, n]).astype(F)))
        middle = np.array([[axle, inner, car.wheel]])
        fan = np.stack([np.full(len(i), len(turn)), i, i + 1], 1)
        parts.append(Part("WheelWell", "dark", np.concatenate([a, middle]).astype(F), fan[:, ::-1], np.tile([0, 1, 0], (len(turn) + 1, 1)).astype(F)))
    x = np.linspace(car.tail[0][1] + 0.02, car.nose[0][1] - 0.02, 40)
    y = np.minimum(car.out_at(x, np.full_like(x, car.clear + 0.06)), 0.95) - 0.02
    for axle in car.axles:
        y = np.where(np.abs(x - axle) < car.arch + 0.03, inner, y)
    z = np.full_like(x, car.clear + 0.012)
    p = np.concatenate([np.stack([x, 0 * x, z], 1), np.stack([x, y, z], 1)]).astype(F)
    i = np.arange(len(x) - 1)
    f = np.concatenate([np.stack([i, i + len(x) + 1, i + len(x)], 1), np.stack([i, i + 1, i + len(x) + 1], 1)])
    parts.append(Part("Floor", "dark", p, f, np.tile([0, 0, -1], (len(p), 1)).astype(F)))


def fittings(car, parts):
    """Door handles, mirrors, wipers, plates, a fin on the roof and exhausts."""
    for (x, z), node in zip(car.handles, ("Door_F", "Door_R")):
        reach = np.linspace(-1, 1, 11)
        px = x + reach * 0.105
        base = car.out_at(px, np.full_like(px, z)) + 0.020 * np.exp(-((px - x) / 0.075) ** 4)
        path = np.stack([px, base + 0.020 * (1 - np.abs(reach) ** 6) - 0.012, np.full_like(px, z)], 1)
        ring = [(np.cos(a) * 0.0085, np.sin(a) * 0.0125) for a in np.linspace(0, 2 * np.pi, 10, endpoint=False)]
        parts.append(Part("Handle", "chrome" if car.bright else "paint", *sweep(path, ring, (0, 0, 1)), node))
    if car.rails:
        for start, stop in (car.rails,):
            x = np.linspace(start, stop, 14)
            y = np.array([min(float(car.wide(np.array([a]), np.array([float(car.roof_(a)) - 0.10]))[0]) - 0.045, 0.62) for a in x])
            low, high = np.full(14, car.belt), np.full(14, 2.4)
            for _ in range(24):
                z = (low + high) / 2
                inside = car(np.stack([x, y, z], 1).astype(F)) < 0
                low, high = np.where(inside, z, low), np.where(inside, high, z)
            z = z + 0.004 + 0.026 * (1 - np.abs(np.linspace(-1, 1, 14)) ** 8)
            parts.append(Part("RoofRail", "alloy", *sweep(np.stack([x, y, z], 1), [(0.014, -0.012), (0.014, 0.012), (-0.014, 0.012), (-0.014, -0.012)], (0, 0, 1))))
    # A mirror on a short arm, its glass looking back.
    mx, mz = car.mirror
    side = float(car.out_at(mx, mz - 0.05))
    c = np.array([mx - 0.03, side + 0.105, mz + 0.035], F)
    def housing(p):  # noqa: E306
        q = p - c
        q = np.stack([q[:, 0] + 0.10 * np.abs(q[:, 1]) ** 1.5, q[:, 1], q[:, 2] - 0.10 * q[:, 1]], 1)
        body = (np.abs(q[:, 0] / 0.085) ** 2.6 + np.abs(q[:, 1] / 0.122) ** 3.0 + np.abs(q[:, 2] / 0.076) ** 2.8) ** (1 / 2.8) - 1
        return smax(body * 0.075, -(q[:, 0] + 0.034), 0.010)
    p, f, n = solid(housing, c - 0.16, c + 0.16, 0.006, 900)
    low = p[f].mean(1)[:, 2] < c[2] - 0.040
    parts.append(Part("Mirror", "paint", p, f[~low], n, "Door_F"))
    parts.append(Part("MirrorFoot", "gloss", p, f[low], n, "Door_F"))
    arm = np.array([[mx + 0.005, side - 0.02, mz - 0.035], [mx + 0.0, side + 0.03, mz - 0.015], [mx - 0.012, side + 0.075, mz + 0.0]])
    parts.append(Part("MirrorArm", "gloss", *sweep(arm, [(0.032, 0), (0.024, 0.014), (-0.024, 0.014), (-0.032, 0), (-0.024, -0.014), (0.024, -0.014)], (0, 0, 1)), "Door_F"))
    ring = np.linspace(0, 2 * np.pi, 28, endpoint=False)
    shape = lambda k: np.stack([np.zeros(28), np.sign(np.cos(ring)) * np.abs(np.cos(ring)) ** 0.7 * 0.106 * k, np.sign(np.sin(ring)) * np.abs(np.sin(ring)) ** 0.75 * 0.062 * k], 1)  # noqa: E731
    disc = np.concatenate([shape(1.0), np.zeros((1, 3))]) + c + (-0.0355, 0, 0)
    disc[:, 0] -= 0.10 * np.abs(disc[:, 1] - c[1]) ** 1.5 * 0
    disc[:, 2] += 0.10 * (disc[:, 1] - c[1])
    i = np.arange(28)
    parts.append(Part("MirrorGlass", "mirror", disc.astype(F), np.stack([np.full(28, 28), (i + 1) % 28, i], 1), np.tile([-1, 0, 0], (29, 1)).astype(F), "Door_F"))
    # Plates, front and back.
    for end, z in ((1, car.plates[0]), (-1, car.plates[1])):
        x = float(car.end_at(0.0, z, end)) + 0.012 * end
        if end > 0:
            x += 0.004
        w, h = 0.26, 0.056
        y = np.array([0, w - 0.012, w, w, w - 0.012, 0])
        zz = np.array([-h, -h, -h + 0.012, h - 0.012, h, h]) + z
        front = np.stack([np.full(6, x), y, zz], 1)
        fan = np.array([[0, 1, 2], [0, 2, 3], [0, 3, 4], [0, 4, 5]])
        parts.append(Part("Plate", "plate", front.astype(F), fan if end > 0 else fan[:, ::-1], np.tile([end, 0, 0], (6, 1)).astype(F), "Body" if end > 0 else "Boot"))
        rim = np.array([[0, 1], [1, 2], [2, 3], [3, 4], [4, 5]])
        back = front - (0.02 * end, 0, 0)
        for a, b in rim:
            q = np.array([front[a], front[b], back[b], back[a]])
            m = np.cross(q[1] - q[0], q[2] - q[0]) * -end
            m /= np.linalg.norm(m)
            m = -m if m[1] * (front[a][1] + front[b][1]) + m[2] * (front[a][2] + front[b][2] - 2 * z) < 0 else m
            face = np.array([[0, 1, 2], [0, 2, 3]])
            if np.cross(q[1] - q[0], q[2] - q[0]) @ m < 0:
                face = face[:, ::-1]
            parts.append(Part("PlateRim", "plastic", q.astype(F), face, np.tile(m, (4, 1)).astype(F), "Body" if end > 0 else "Boot"))
    # Wipers rest along the foot of the windscreen.
    for start, stop, node in ((0.05, 0.62, "Body"),):
        y = np.linspace(start, stop, 12)
        z = car.cowl[1] + 0.020 - 0.02 * y
        x = np.empty_like(y)
        lo, hi = np.full(12, 0.2), np.full(12, 1.6)
        for _ in range(24):
            mid = (lo + hi) / 2
            inside = car(np.stack([mid, y, z], 1).astype(F)) < 0
            lo, hi = np.where(inside, mid, lo), np.where(inside, hi, mid)
        path = np.stack([(lo + hi) / 2 + 0.012, y, z + 0.010], 1)
        parts.append(Part("Wiper", "plastic", *sweep(path, [(0.006, -0.008), (0.006, 0.006), (-0.006, 0.006), (-0.006, -0.008)], (0, 0, 1)), node))
    if car.exhaust:
        for y in car.exhaust:
            x = float(car.end_at(y, car.clear + 0.075, -1))
            parts.append(Part("Exhaust", "chrome", *lathe([(0.0, -0.08), (0.033, -0.08), (0.034, 0.014), (0.038, 0.016), (0.040, 0.010), (0.040, -0.06)], (x - 0.012, y, car.clear + 0.066), (-1, 0, 0), 20)))


def wheel_of(car, level: int = 0) -> list[Part]:
    """One wheel around its own hub, its outside facing y."""
    r, rim, half = car.wheel, car.wheel * car.rim, car.tyre / 2
    parts = []
    if level > 1:
        parts.append(Part("Tyre", "rubber", *lathe([(rim, -half), (r, -half * 0.8), (r, half * 0.8), (rim, half * 0.95)], (0, 0, 0), (0, 1, 0), 40, 0.5)))
        parts.append(Part("Rim", "rimflat", *lathe([(rim, half * 0.80), (rim * 0.55, half * 0.55), (0.0, half * 0.62)], (0, 0, 0), (0, 1, 0), 40, 0.2)))
        return parts
    groove = [(half * k, d) for k, d in ((-0.62, 0), (-0.60, 0.007), (-0.52, 0.007), (-0.50, 0), (-0.10, 0), (-0.08, 0.007), (0.08, 0.007), (0.10, 0), (0.50, 0), (0.52, 0.007), (0.60, 0.007), (0.62, 0))]
    wall = [(rim * 0.985, -half * 0.80), (rim * 1.03, -half * 0.93), ((rim + r) / 2, -half * 1.03), (r * 0.955, -half * 0.97), (r * 0.988, -half * 0.84)]
    tread = [(r - d, h) for h, d in groove]
    profile = wall + tread + [(a, -b) for a, b in reversed(wall)]
    parts.append(Part("Tyre", "rubber", *lathe(profile, (0, 0, 0), (0, 1, 0), 56, 0.55)))
    lipped = [(rim * 0.90, -half * 0.70), (rim * 0.90, half * 0.30), (rim * 0.93, half * 0.62), (rim * 0.965, half * 0.74)]
    parts.append(Part("Barrel", "metal", *_inside(lathe(lipped, (0, 0, 0), (0, 1, 0), 48, 0.5))))
    parts.append(Part("RimLip", "alloy", *lathe([(rim * 1.0, half * 0.70), (rim * 1.005, half * 0.84), (rim * 0.985, half * 0.88), (rim * 0.955, half * 0.80), (rim * 0.93, half * 0.62)], (0, 0, 0), (0, 1, 0), 56, 0.6)))
    n, twin, slim, dish = car.spokes

    def face(p):
        x, y, z = p[:, 0], p[:, 1], p[:, 2]
        d = np.hypot(x, z)
        turn = np.arctan2(z, x)
        a = (turn / (2 * np.pi / n) + 0.5) % 1.0 - 0.5
        off = np.abs(a * 2 * np.pi / n)
        # Each spoke splits in two on its way out.
        t = np.clip((d - rim * 0.18) / (rim * 0.78), 0, 1)
        line = twin * t**0.8
        across = np.abs(off - line) * d
        wide = slim * (0.85 + 0.35 * t) * rim
        surface_ = half * (0.60 + dish * t**2)
        deep = 0.030 - 0.010 * t
        spoke = smax(across - wide, np.abs(y - surface_ + deep / 2 + 0.25 * across) - deep / 2, 0.008)
        spoke = np.maximum(spoke, d - rim * 0.955)
        hub = smax(d - rim * 0.235, np.abs(y - half * 0.60 + 0.016) - 0.020, 0.008)
        whole = smin(spoke, hub, 0.016)
        five = (turn / (2 * np.pi / 5) + 0.5) % 1.0 - 0.5
        nut = np.hypot(d - rim * 0.155, five * 2 * np.pi / 5 * d) - rim * 0.030
        whole = smax(whole, -np.maximum(nut, half * 0.60 - 0.012 - y), 0.002)
        return smax(whole, -np.maximum(d - rim * 0.082, half * 0.60 - 0.003 - y), 0.002)

    parts.append(Part("Spokes", "alloy", *solid(face, (-rim, half * 0.2, -rim), (rim, half * 1.15, rim), rim / 75, 2200)))
    parts.append(Part("Cap", "gloss", *lathe([(rim * 0.080, half * 0.60 - 0.008), (rim * 0.078, half * 0.60 + 0.001), (rim * 0.05, half * 0.60 + 0.003), (0, half * 0.60 + 0.0035)], (0, 0, 0), (0, 1, 0), 24)))
    disc = rim * 0.74
    parts.append(Part("Disc", "disc", *lathe([(disc, -half * 0.12), (disc, half * 0.10), (disc * 0.52, half * 0.10), (disc * 0.50, half * 0.24), (0.0, half * 0.24)], (0, 0, 0), (0, 1, 0), 40, 0.8)))
    parts.append(Part("BackPlate", "dark", *lathe([(rim * 0.9, -half * 0.35), (0.0, -half * 0.35)], (0, 0, 0), (0, 1, 0), 32)))
    return parts


def caliper_of(car) -> Part:
    """The brake's clamp, which stays still while the wheel turns."""
    rim, half = car.wheel * car.rim, car.tyre / 2

    def shape(p):
        d, turn = np.hypot(p[:, 0], p[:, 2]), np.arctan2(p[:, 2], p[:, 0])
        away_ = np.abs((turn - 2.75 + np.pi) % (2 * np.pi) - np.pi) * d
        return smax(smax(away_ - 0.062, np.abs(d - rim * 0.70) - 0.030, 0.012), np.abs(p[:, 1] - half * 0.06) - 0.030, 0.010)

    return Part("Caliper", "caliper", *solid(shape, (-rim, -half * 0.5, -rim), (rim, half * 0.6, rim), 0.007, 260))


def _inside(mesh):
    p, f, n = mesh
    return p, f[:, ::-1], -n


def cabin_of(car) -> list[Part]:
    """The inside, both sides at once: floor, dashboard, wheel, seats and linings."""
    parts: list[Part] = []
    floor, y0 = car.clear + 0.10, 0.0
    lean = np.radians(23)

    def box(q, half, k):
        d = np.abs(q) - np.asarray(half, F)
        return smax(smax(d[:, 0], d[:, 1], k), d[:, 2], k)

    def seat(p, wide, bucket=True):
        x, y, z = p[:, 0], p[:, 1], p[:, 2]
        edge = np.clip(np.abs(y) / wide, 0, 1.2)
        raise_ = 0.045 * step(0.62, 0.95, edge) if bucket else 0.02 * step(0.8, 1.0, edge)
        seam = 0.007 * np.exp(-((np.abs(y) - wide * 0.62) / 0.006) ** 2)
        # The cushion dips in the middle and rises to the knees.
        top = 0.130 + raise_ + 0.05 * step(-0.05, 0.26, x) - seam - 0.004 * np.cos(x * 42) ** 8 * (edge < 0.6)
        cushion = smax(box(np.stack([x, y, z - top / 2], 1), (0.255, wide, 0.2), 0.045), smax(z - top, 0.0 - z, 0.03), 0.035)
        # The back leans, narrows towards the shoulders and holds the sides.
        qx, qz = x + 0.21, z - 0.10
        u, v = qx * np.cos(lean) + qz * np.sin(lean), -qx * np.sin(lean) + qz * np.cos(lean)
        width = wide * (0.98 - 0.16 * step(0.35, 0.62, v)) if bucket else np.full_like(v, wide)
        front = 0.045 + (0.055 * step(0.62, 0.95, np.abs(y) / width) * step(0.62, 0.30, v) if bucket else 0) + 0.018 * np.exp(-((v - 0.16) / 0.12) ** 2) - seam - 0.004 * np.cos(v * 40) ** 8 * (np.abs(y) / width < 0.6)
        back = smax(smax(np.abs(y) - width, u - front, 0.035), smax(-0.055 - u, np.maximum(v - 0.62, -0.05 - v), 0.03), 0.035)
        d = smin(cushion, back, 0.02)
        for middle in ((0.0,) if bucket else (-wide * 0.6, 0.0, wide * 0.6)):
            d = smin(d, box(np.stack([u + 0.005, y - middle, v - 0.735], 1), (0.045, 0.125, 0.085), 0.04), 0.006)
        return d

    fx, rx, sy = car.places
    for y in (sy, -sy):
        at = np.array([fx, y, floor + 0.10], F)
        p, f, n = solid(lambda q: seat(q, 0.255), (-0.62, -0.30, -0.04), (0.34, 0.30, 0.98), 0.0135, 2600)
        parts.append(Part("Seat", "seat", p + at, f, n, "Cabin"))
    if rx is not None:
        p, f, n = solid(lambda q: seat(q, 0.62, False), (-0.62, -0.68, -0.04), (0.34, 0.68, 0.98), 0.016, 2600)
        parts.append(Part("Bench", "seat", p + np.array([rx, 0, floor + 0.13], F), f, n, "Cabin"))
    # A dashboard that bends round to the doors, with a screen and a hood over the dials.
    dx, dz = car.cowl[0] - 0.05, car.cowl[1] - 0.012
    wide = float(car.out_at(dx - 0.2, dz - 0.05)) - 0.05

    def dash(p):
        x, y, z = p[:, 0], p[:, 1], p[:, 2]
        back = dx - 0.42 + 0.07 * (np.abs(y) / wide) ** 3 + 0.05 * step(dz - 0.06, dz - 0.30, z) - 0.012 * np.exp(-((z - dz + 0.10) / 0.012) ** 2)
        d = smax(smax(z - (dz - 0.03 * (dx - x)), back - x, 0.05), smax(np.abs(y) - wide, dz - 0.34 - z, 0.03), 0.03)
        hood = smax(np.abs(y - sy) - 0.19, smax(np.abs(x - dx + 0.33) - 0.10, np.abs(z - dz - 0.005) - 0.035, 0.03), 0.04)
        console = smax(smax(np.abs(y) - 0.115, z - (floor + 0.30 + 0.12 * step(dx - 0.9, dx - 0.45, x)), 0.03), smax(x - dx, dx - 1.25 - x, 0.05), 0.03)
        return smax(np.maximum(smin(smin(d, hood, 0.04), console, 0.03), x - dx - 0.05), car(p) + 0.045, 0.01)

    parts.append(Part("Dashboard", "trimsoft", *solid(dash, (dx - 1.32, -wide - 0.04, floor - 0.02), (dx + 0.08, wide + 0.04, dz + 0.07), 0.017, 3600), "Cabin"))
    # The screens stand proud of it.
    for y, w, h, z, name in ((0.0, 0.155, 0.075, dz - 0.012, "Screen"), (sy, 0.125, 0.036, dz - 0.026, "Dials")):
        x = dx - (0.447 if name == "Screen" else 0.436)
        q = np.array([[x, y - w, z - h], [x, y + w, z - h], [x + 0.03, y + w, z + h], [x + 0.03, y - w, z + h]], F)
        m = np.cross(q[1] - q[0], q[2] - q[0])
        m /= np.linalg.norm(m)
        face = np.array([[0, 1, 2], [0, 2, 3]])
        if m[0] > 0:
            face, m = face[:, ::-1], -m
        parts.append(Part(name, "screen", q, face, np.tile(m, (4, 1)).astype(F), "Cabin"))
    # The steering wheel, around its own middle so it can turn.
    middle, tilt = np.array([dx - 0.55, sy, dz - 0.075]), np.array([-np.cos(0.42), 0, np.sin(0.42)])

    def ring(p):
        q = p - middle
        along = q @ tilt
        side, high = q[:, 1], q @ np.array([np.sin(0.42), 0, np.cos(0.42)])
        r = np.hypot(side, high)
        d = np.hypot(r - 0.178, along) - 0.0155
        turn = np.arctan2(high, side)
        for a in (0.12, np.pi - 0.12, -np.pi / 2):
            off = np.abs((turn - a + np.pi) % (2 * np.pi) - np.pi)
            d = smin(d, smax(smax(off * r - 0.020, r - 0.178, 0.01), np.abs(along + 0.012) - 0.008, 0.006), 0.012)
        return smin(d, smax(r - 0.062, np.abs(along + 0.012) - 0.026, 0.02), 0.02)

    parts.append(Part("SteeringWheel", "trimsoft", *solid(ring, middle - 0.22, middle + 0.22, 0.0065, 2200), "SteeringWheel"))
    return parts


def lamps_of(car, take, parts, skin):
    """Head and tail lamps: a clear cover, a deep housing, and the lights themselves inside."""
    for end, name, look in ((1, "Headlamp", "clear"), (-1, "TailLamp", "red")):
        region = take(lambda p: car.lamp(p, end), 0.0025 + ROUND)  # noqa: B023
        cover = cut(*region, car.lamp(region[0], end) - 0.001)[0][:2]
        p, f, n = skin(cover, name + "Cover", look, "Body" if end > 0 else "Body", 700, 0.0, False)
        back = np.array([-0.075 * end, -0.020, 0.0], F) if end > 0 else np.array([0.045, -0.014, 0.0], F)
        # The housing: the cover's own shape pushed in, with walls up to its edge.
        inner = (p + back - n * 0.022).astype(F)
        parts.append(Part(name + "Back", "liner" if end > 0 else "deepred", inner, f, n))
        parts.append(Part(name + "Wall", "liner" if end > 0 else "deepred", *walls(p - n * 0.002, inner, f, lambda q: np.abs(q[:, 1]) > 1e-3)))
        spec = car.head if end > 0 else car.rear
        low, high = line_(spec[0]), line_(spec[1])
        if end > 0:
            # A light line along the lower edge that turns up at the outside.
            t_ = np.linspace(spec[2][0] + 0.03, spec[2][1] - 0.045, 46)
            ribbon(car, parts, "LightLine", "white", t_, low(t_) + 0.012, low(t_) + 0.021, 1, 0.012)
            for at in car.eyes:
                middle = 0.5 * (low(np.array([at])) + high(np.array([at])))[0] + 0.004
                spot = car.spot(at, middle, 1)[0]
                tall = float((high(np.array([at])) - low(np.array([at])))[0])
                r = min(0.030, tall * 0.33)
                centre = spot + back * 0.62
                facing = np.array([1.0, 0.16, 0.0])
                parts.append(Part("EyeRing", "chrome", *lathe([(r * 1.18, -0.030), (r * 1.22, 0.004), (r * 1.10, 0.010), (r * 1.0, 0.004)], centre, facing, 28)))
                parts.append(Part("EyeLens", "eye", *lathe([(r * 1.0, 0.004), (r * 0.86, 0.013), (r * 0.6, 0.020), (r * 0.3, 0.0235), (0.0, 0.0245)], centre, facing, 28)))
        else:
            for start, stop, share in ((0.0, spec[2][1] - 0.05, 0.30), (0.52, spec[2][1] - 0.07, 0.70)):
                t_ = np.linspace(start, stop, 40)
                tall = high(t_) - low(t_)
                ribbon(car, parts, "TailLine", "redlight", t_, low(t_) + tall * (share - 0.10), low(t_) + tall * (share + 0.10), -1, 0.010)


def ribbon(car, parts, name, look, t, low, high, end, inward):
    """A thin line of light that follows the skin, a little behind it."""
    a, b = car.spot(t, low, end), car.spot(t, high, end)
    n, _ = gradient(car, np.concatenate([a, b]))
    p = np.concatenate([a, b]) - n * inward
    i = np.arange(len(t) - 1)
    f = np.concatenate([np.stack([i, i + 1, i + 1 + len(t)], 1), np.stack([i, i + 1 + len(t), i + len(t)], 1)])
    if (np.cross(p[f[0, 1]] - p[f[0, 0]], p[f[0, 2]] - p[f[0, 0]]) * n[f[0, 0]]).sum() < 0:
        f = f[:, ::-1]
    parts.append(Part(name, look, p.astype(F), f, n))


def grilles_of(car, take, parts, skin):
    """Openings in the nose: a gloss frame, bars that follow its curve, and darkness behind."""
    if car.slot:
        region = take(car.vent, ROUND)
        skin(region, "Vent", "dark", per=500, inward=0.030, edge=False)
    for which in range(len(car.grilles)):
        region = take(lambda p: car.grille(p, which), ROUND)  # noqa: B023
        inside, frame = cut(*region, car.grille(region[0], which) + 0.014)
        skin(frame[:2], "GrilleFrame", "gloss" if which else "chrome", per=700, inward=0.002, edge=True, deep=0.03)
        p, f, n = skin(inside[:2], "GrilleBack", "dark", per=300, inward=0.055, edge=False)
        low, high, wide, lean = car.grilles[which]
        rows = car.bars[which]
        for k in range(rows):
            z = low + (k + 0.5) / rows * (high - low)
            y = np.linspace(0, wide + lean * (z - low) - 0.006, 14)
            x = car.end_at(y, np.full_like(y, z), 1) - 0.014
            tall = (high - low) / rows * (0.30 if which else 0.24)
            parts.append(Part("GrilleBar", "gloss", *sweep(np.stack([x, y, np.full_like(y, z)], 1), [(-0.022, -tall * 0.6), (0.0, -tall * 0.5), (0.004, 0.0), (0.0, tall * 0.5), (-0.022, tall * 0.6)], (0, 0, 1))))


#: What each part is made of: its material slot, its colour (linear), roughness, metal, and how much of it is there or shines.
LOOKS: dict[str, tuple] = {
    "dark": ("Trim", (0.010, 0.010, 0.011), 0.92, 0.0), "gloss": ("Trim", (0.008, 0.008, 0.009), 0.10, 0.0), "plastic": ("Trim", (0.020, 0.020, 0.021), 0.62, 0.0),
    "liner": ("Trim", (0.012, 0.013, 0.015), 0.22, 0.0), "deepred": ("Trim", (0.090, 0.004, 0.004), 0.30, 0.0), "chrome": ("Trim", (0.74, 0.75, 0.77), 0.12, 1.0),
    "rubber": ("Trim", (0.018, 0.018, 0.018), 0.80, 0.0), "metal": ("Trim", (0.30, 0.31, 0.32), 0.38, 1.0), "alloy": ("Trim", (0.50, 0.51, 0.53), 0.26, 1.0),
    "disc": ("Trim", (0.34, 0.33, 0.32), 0.36, 1.0), "caliper": ("Trim", (0.42, 0.018, 0.014), 0.32, 0.0), "seat": ("Trim", (0.050, 0.046, 0.043), 0.58, 0.0),
    "trimsoft": ("Trim", (0.028, 0.028, 0.030), 0.66, 0.0), "cloth": ("Trim", (0.26, 0.25, 0.235), 0.95, 0.0), "eye": ("Trim", (0.62, 0.68, 0.75), 0.05, 0.5),
    "mirror": ("Trim", (0.86, 0.87, 0.88), 0.03, 1.0), "white": ("Trim", (0.9, 0.93, 1.0), 0.2, 0.0, (0.86, 0.93, 1.0)), "redlight": ("Trim", (0.55, 0.010, 0.008), 0.25, 0.0, (1.0, 0.022, 0.012)),
    "lamp": ("Trim", (0.16, 0.17, 0.18), 0.08, 0.2, (0.20, 0.21, 0.23)), "tail": ("Trim", (0.26, 0.004, 0.004), 0.10, 0.0, (0.30, 0.007, 0.004)), "rimflat": ("Trim", (0.16, 0.165, 0.17), 0.35, 0.8),
    "glass": ("Glass", (0.018, 0.024, 0.024), 0.02, 0.0, 0.34), "clear": ("Glass", (0.10, 0.105, 0.11), 0.02, 0.0, 0.13), "red": ("Glass", (0.36, 0.003, 0.003), 0.04, 0.0, 0.70),
}
SWATCHES = [name for name in LOOKS]
SIDE, ROOM = 512, 32


def pictures():
    """The small pictures that every car shares: a swatch for each look, then number plates and screens."""
    from PIL import Image, ImageDraw, ImageFont
    from studio import bytes_, srgb

    base, orm, glow = np.zeros((SIDE, SIDE, 4), np.uint8), np.zeros((SIDE, SIDE, 3), np.uint8), np.zeros((SIDE, SIDE, 3), np.uint8)
    base[..., 3], orm[..., 0], orm[..., 1] = 255, 255, 150
    for i, name in enumerate(SWATCHES):
        slot, colour, rough, metal, *more = LOOKS[name]
        y, x = (i // 8) * ROOM, (i % 8) * ROOM
        spot = (slice(y, y + ROOM), slice(x, x + ROOM))
        base[spot] = [*bytes_(srgb(np.array(colour))), round(255 * (more[0] if slot == "Glass" else 1))]
        orm[spot] = [255, round(rough * 255), round(metal * 255)]
        if more and slot == "Trim":
            glow[spot] = bytes_(srgb(np.array(more[0])))
    plate = Image.new("RGB", (240, 52), (214, 216, 211))
    draw = ImageDraw.Draw(plate)
    draw.rounded_rectangle((2, 2, 237, 49), 6, outline=(26, 34, 52), width=2)
    draw.text((120, 26), "AF 2048", (24, 30, 46), font=ImageFont.load_default(40), anchor="mm")
    base[256:308, 0:240, :3] = np.array(plate)
    orm[256:308, 0:240] = (255, 120, 0)
    screen = Image.new("RGB", (240, 116), (6, 9, 14))
    draw = ImageDraw.Draw(screen)
    draw.rectangle((0, 0, 150, 116), fill=(12, 26, 34))
    for k in range(7):
        draw.line((0, 18 * k - 20, 150, 18 * k + 24), fill=(24, 50, 60), width=2)
    draw.line((20, 116, 52, 70, 92, 58, 128, 0), fill=(70, 170, 255), width=4)
    draw.text((196, 26), "72", (235, 240, 245), font=ImageFont.load_default(26), anchor="mm")
    for k in range(3):
        draw.rounded_rectangle((162, 48 + k * 22, 230, 64 + k * 22), 4, fill=(26, 34, 46))
    base[320:436, 0:240, :3] = np.array(screen)
    dials = Image.new("RGB", (240, 68), (4, 5, 7))
    draw = ImageDraw.Draw(dials)
    for x in (52, 188):
        draw.arc((x - 28, 6, x + 28, 62), 130, 410, fill=(150, 170, 190), width=3)
        draw.line((x, 34, x - 14, 48), fill=(255, 96, 60), width=3)
    draw.text((120, 34), "0", (230, 236, 242), font=ImageFont.load_default(24), anchor="mm")
    base[440:508, 0:240, :3] = np.array(dials)
    for rows in (slice(320, 436), slice(440, 508)):
        orm[rows, 0:240] = (255, 28, 0)
        glow[rows, 0:240] = base[rows, 0:240, :3] // 2
    return base, orm, glow


#: Parts with a picture of their own: its box in the shared picture, and which way across and up it runs.
PICTURED = {"Plate": (0, 256, 240, 308), "Screen": (0, 320, 240, 436), "Dials": (0, 440, 240, 508)}


def slot_of(part: Part) -> str:
    return "Trim" if part.name in PICTURED else LOOKS.get(part.look, ("Paint",))[0]


def spots(part: Part) -> np.ndarray:
    """Where on the shared picture each point of a part is."""
    if part.name in PICTURED:
        x0, y0, x1, y1 = PICTURED[part.name]
        y, z = part.points[:, 1], part.points[:, 2]
        across = (y - y.min()) / np.ptp(y)
        # Seen from the front, the car's left is on the right of the picture.
        facing = part.normals[0, 0] > 0
        if part.name == "Plate":
            w = max(abs(y.min()), abs(y.max()))
            across = (y + w) / (2 * w)
        across = across if facing else 1 - across
        up = (z - z.min()) / np.ptp(z)
        return np.stack([(x0 + across * (x1 - x0)) / SIDE, (y1 - up * (y1 - y0)) / SIDE], 1).astype(F)
    if part.look == "paint":
        return np.stack([part.points[:, 0] / 5 + 0.5, 1 - part.points[:, 2] / 5], 1).astype(F)
    i = SWATCHES.index(part.look)
    return np.tile(np.array([(i % 8 + 0.5) * ROOM / SIDE, (i // 8 + 0.5) * ROOM / SIDE], F), (len(part.points), 1))


def mirrored(part: Part) -> Part:
    k = np.array([1, -1, 1], F)
    node = part.node[:-1] + "R" if part.node.endswith("L") else part.node
    return Part(part.name, part.look, part.points * k, part.faces[:, ::-1], part.normals * k, node)


def assembled(car: Car, level: int) -> tuple[list[Part], list[Part], dict[str, np.ndarray]]:
    """Everything of a car at one level of detail: its parts in place, one wheel by itself, and where the moving pieces turn."""
    DETAIL[0] = (0.80, 0.24, 0.10, 0.030)[level]
    names = {"Door_F": "Door_FL", "Door_R": "Door_RL" if car.hinged == 4 else "Body", "Boot_": "Boot"}
    half = shell_of(car, (0.0115, 0.020, 0.030, 0.045)[level], level)
    for part in half:
        part.node = names.get(part.node, part.node)
    parts = [q for part in half if len(part.faces) for q in (part, mirrored(part))]
    if level < 2:
        parts += cabin_of(car)
        if level == 0:
            parts += [q for a in car.axles for part in (moved(caliper_of(car), hub(car, a)),) for q in (part, mirrored(part))]
    wheel = wheel_of(car, level)
    pivots = {f"Wheel_{end}{side}": hub(car, a) * (1, 1 if side == "L" else -1, 1) for end, a in zip("FR", car.axles) for side in "LR"}
    z = car.wheel + 0.28
    for side, k in (("L", 1), ("R", -1)):
        pivots[f"Door_F{side}"] = np.array([car.door[0], k * (float(car.out_at(car.door[0], z)) - 0.03), z])
        pivots[f"Door_R{side}"] = np.array([car.door[1], k * (float(car.out_at(car.door[1], z)) - 0.03), z])
    pivots["Bonnet"] = np.array([car.cowl[0] + 0.02, 0, car.cowl[1] - 0.03])
    pivots["Boot"] = np.array([car.deck[0], 0, car.deck[1] - 0.05])
    pivots["SteeringWheel"] = np.array([car.cowl[0] - 0.60, car.places[2], car.cowl[1] - 0.087])
    DETAIL[0] = 1.0
    return parts, wheel, pivots


def hub(car: Car, axle: float) -> np.ndarray:
    out = float(car.out_at(axle, car.wheel + car.arch + 0.02))
    return np.array([axle, out - car.tyre / 2 - 0.012, car.wheel])


def shades(parts: list[Part], blockers: list[Part], rays: int = 40) -> list[np.ndarray]:
    """How much sky each point sees, from 0 to 1. Glass lets light through."""
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree

    points, faces, count = [], [], 0
    for part in blockers:
        if slot_of(part) != "Glass":
            points.append(part.points)
            faces.append(part.faces + count)
            count += len(part.points)
    tree = BVHTree.FromPolygons(np.concatenate(points).astype(float).tolist(), np.concatenate(faces).tolist())
    i = np.arange(rays) + 0.5
    r, turn = np.sqrt(i / rays), np.pi * (1 + 5**0.5) * i
    fan = np.stack([r * np.cos(turn), r * np.sin(turn), np.sqrt(1 - r * r)], 1)
    known: dict[bytes, float] = {}
    out = []
    for part in parts:
        n = part.normals
        side = np.cross(n, np.where(np.abs(n[:, 2:]) < 0.9, (0, 0, 1), (1, 0, 0)))
        side /= np.linalg.norm(side, axis=1, keepdims=True)
        other = np.cross(n, side)
        values = np.empty(len(n), F)
        for k in range(len(n)):
            key = np.concatenate([part.points[k], n[k]]).round(3).tobytes()
            if key not in known:
                start = Vector((part.points[k] + n[k] * 0.003).tolist())
                seen = 0.0
                for x, y, z in (fan @ np.stack([side[k], other[k], n[k]])).tolist():
                    # The ground hides half of what lies below, further away.
                    hit = tree.ray_cast(start, Vector((x, y, z)), 1.6)[3]
                    seen += 0.0 if hit is not None else (1.0 if z > 0 else 0.35 + 0.35 * min(1.0, start.z / 1.2))
                known[key] = seen / rays
            values[k] = known[key]
        out.append(values)
    return out


def corners(parts: list[Part], light: list[np.ndarray], origin) -> dict[str, dict]:
    """The parts of one piece as lists for the file, one for each material. y is up there and the nose looks along z."""
    lists: dict[str, list] = {}
    for part, seen in zip(parts, light):
        slot = slot_of(part)
        dull = 0.25 + 0.75 * seen if slot == "Paint" else 1.0 if part.look in ("white", "redlight") or slot == "Glass" else 0.10 + 0.90 * seen
        table = np.concatenate([part.points - np.asarray(origin, F), part.normals, spots(part), np.broadcast_to(np.asarray(dull, F), len(seen))[:, None]], 1)
        lists.setdefault(slot, []).append(table[part.faces.reshape(-1)])
    out = {}
    for slot, tables in lists.items():
        table = np.concatenate(tables)
        _, first, index = np.unique(np.round(table, 4), axis=0, return_index=True, return_inverse=True)
        kept = table[first].astype(F)
        turned = lambda v: v[:, [1, 2, 0]]  # noqa: E731
        faces = index.reshape(-1, 3)
        faces = faces[(faces[:, 0] != faces[:, 1]) & (faces[:, 1] != faces[:, 2]) & (faces[:, 0] != faces[:, 2])]
        out[slot] = {"position": turned(kept[:, :3]), "normal": turned(kept[:, 3:6]), "uv": kept[:, 6:8], "shade": kept[:, 8], "faces": faces}
    return out


def lump(points: np.ndarray, sides: int = 40) -> tuple[np.ndarray, np.ndarray]:
    """A simple closed shape round some points, touching them from `sides` directions."""
    from scipy.spatial import ConvexHull

    i = np.arange(sides) + 0.5
    up, turn = 1 - 2 * i / sides, np.pi * (1 + 5**0.5) * i
    flat = np.sqrt(1 - up * up)
    out = np.stack([flat * np.cos(turn), flat * np.sin(turn), up], 1)
    kept = np.unique(points[(points @ out.T).argmax(0)].round(3), axis=0)
    faces = ConvexHull(kept).simplices
    a, b, c = (kept[faces[:, k]] for k in range(3))
    wrong = (np.cross(b - a, c - a) * (a - kept.mean(0))).sum(1) < 0
    faces[wrong] = faces[wrong][:, ::-1]
    return kept.astype(F), faces


def make(name: str, draft: bool = False) -> None:
    import time

    import studio
    from glb import Glb

    start, car = time.time(), CARS[name]
    studio.fresh()
    file = Glb({"title": name, "author": "All Floors AI", "license": "CC0-1.0"})
    slots = file.slots(*pictures())
    top = file.node(f"SM_{name}")
    counts = []
    for level in range(4):
        parts, wheel, pivots = assembled(car, level)
        placed = [moved(p, pivots[w]) for p in wheel for w in ("Wheel_FL", "Wheel_RL")]
        everything = parts + placed + [mirrored(p) for p in placed]
        rays = (12 if draft else 40) if level < 2 else 24
        light = shades(parts, everything, rays)
        turning = shades([moved(p, pivots["Wheel_FL"]) for p in wheel], everything, rays)
        root = file.node(f"SM_{name}_LOD{level}", top)
        total = 0
        pieces = ["Body"] if level > 1 else ["Body", "Cabin", "Door_FL", "Door_FR", "Door_RL", "Door_RR", "Bonnet", "Boot", "SteeringWheel"]
        for piece in pieces:
            mine = [i for i, p in enumerate(parts) if p.node == piece]
            if not mine:
                continue
            origin = pivots.get(piece, np.zeros(3))
            lists = corners([parts[i] for i in mine], [light[i] for i in mine], origin)
            file.pieces(f"{piece}_LOD{level}", lists, slots, root, [origin[1], origin[2], origin[0]])
            total += sum(len(v["faces"]) for v in lists.values())
        lists = corners(wheel, turning, np.zeros(3))
        mesh = None
        for which in ("Wheel_FL", "Wheel_FR", "Wheel_RL", "Wheel_RR"):
            at = pivots[which]
            mesh = file.pieces(f"{which}_LOD{level}", lists, slots, root, [at[1], at[2], at[0]], mesh, None if which.endswith("L") else [0, 1, 0, 0])
            total += sum(len(v["faces"]) for v in lists.values())
        counts.append(total)
    # Something simple to bump into: the body in one lump and the cabin in another.
    p = np.concatenate([q.points for q in parts])
    for k, some in enumerate((p[p[:, 2] < car.belt + 0.05], p[p[:, 2] > car.belt - 0.02])):
        where, faces = lump(some)
        file.mesh(f"UCX_SM_{name}_0{k + 1}", where[:, [1, 2, 0]], faces, parent=top)
    size = file.save((Path("/tmp/art") if draft else OUT) / f"{name}.glb")
    print(f"{name}: {counts} triangles, {size / 1024:.0f} KB, {time.time() - start:.0f} s", flush=True)



HATCH = SEDAN | dict(
    long=4.24, half=0.895, wheel=0.328, arch=0.380, axles=(1.33, -1.26),
    top=[(2.18, 0.62), (2.06, 0.735), (1.85, 0.820), (1.45, 0.905), (1.08, 0.965), (0.6, 1.0), (-0.4, 1.035), (-1.2, 1.065), (-1.8, 1.075), (-2.05, 1.06), (-2.2, 1.02)],
    roof=[(1.32, 0.80), (1.06, 0.965), (0.66, 1.195), (0.26, 1.385), (-0.15, 1.485), (-0.60, 1.505), (-1.05, 1.480), (-1.45, 1.425), (-1.70, 1.345), (-1.92, 1.175), (-2.12, 0.96)],
    nose=[(0.15, 1.97), (0.28, 2.065), (0.42, 2.105), (0.56, 2.120), (0.66, 2.112), (0.76, 2.06), (0.9, 1.93)],
    tail=[(0.15, -1.98), (0.30, -2.085), (0.50, -2.115), (0.72, -2.120), (0.90, -2.095), (1.04, -2.06), (1.15, -2.02)],
    crease=(0.845, 0.022, 0.014), dome=0.070, middle=-0.45, wrap=(0.42, 0.20), belt=0.98, glass=(0.812, 0.36, 0.20), taper=0.030,
    handles=((-0.02, 0.878), (-0.98, 0.892)), mirror=(0.76, 1.03), plates=(0.402, 0.760), exhaust=(0.60,), spokes=(5, 0.0, 0.105, 0.10),
    pillar=(-0.16, 0.03, 0.036), quarter=((-1.20, 0.35, 0.020),), back=(-1.60, 0.42), sill=(1.012, -0.012), header=(1.392, 1.385), cowl=(0.98, 1.003, 0.03), deck=(-1.66, 1.110, 0.64, 0.640),
    head=([(0.46, 0.715), (0.75, 0.690), (1.02, 0.680), (1.34, 0.790)], [(0.46, 0.742), (0.75, 0.770), (1.02, 0.806), (1.34, 0.838)], (0.46, 1.32)), eyes=(0.68, 0.86, 1.02),
    rear=([(0.48, 0.850), (0.70, 0.800), (0.95, 0.790), (1.15, 0.850)], [(0.48, 0.945), (0.70, 0.965), (0.95, 0.985), (1.15, 1.010)], (0.50, 1.12)),
    grilles=[(0.600, 0.665, 0.42, 0.30), (0.225, 0.480, 0.50, 0.40)], bars=(3, 5), slot=(0.270, 0.470, 0.80, 0.036, 0.25),
    door=(0.97, -0.16, -1.24, 0.40, 0.245), lid=(0.66, 0.07, 0.764, -0.02), places=(0.02, -0.80, 0.36),
    joint=([(0.0, 0.752), (0.46, 0.748), (0.75, 0.700), (1.02, 0.672), (1.34, 0.640), (1.6, 0.62)], [(0.0, 0.632), (0.55, 0.636), (0.85, 0.72), (1.15, 0.75), (1.6, 0.74)]),
)
SUV = SEDAN | dict(
    long=4.58, half=0.945, wheel=0.368, arch=0.428, axles=(1.42, -1.30), clear=0.215,
    top=[(2.36, 0.74), (2.24, 0.885), (2.02, 0.975), (1.60, 1.050), (1.18, 1.105), (0.7, 1.13), (-0.4, 1.155), (-1.3, 1.18), (-1.9, 1.185), (-2.2, 1.17), (-2.4, 1.13)],
    crown=0.028, edge=0.05,
    roof=[(1.42, 0.94), (1.16, 1.105), (0.78, 1.335), (0.40, 1.545), (0.0, 1.665), (-0.50, 1.695), (-1.05, 1.680), (-1.55, 1.635), (-1.84, 1.555), (-2.06, 1.370), (-2.28, 1.09)],
    nose=[(0.18, 2.10), (0.34, 2.215), (0.50, 2.265), (0.68, 2.285), (0.82, 2.280), (0.94, 2.225), (1.08, 2.09)],
    tail=[(0.18, -2.12), (0.36, -2.245), (0.58, -2.285), (0.82, -2.290), (1.02, -2.265), (1.16, -2.23), (1.28, -2.18)],
    section=[(0.16, 0.110), (0.28, 0.054), (0.42, 0.034), (0.58, 0.025), (0.76, 0.010), (0.92, 0.000), (1.03, 0.018), (1.14, 0.068), (1.25, 0.16)],
    crease=(0.965, 0.018, 0.014), flare=0.022, dome=0.055, middle=-0.45, wrap=(0.38, 0.18), belt=1.09, glass=(0.862, 0.32, 0.18), taper=0.028, round=(0.070, 0.15, 0.09, 0.05),
    handles=((-0.02, 0.998), (-1.02, 1.010)), mirror=(0.86, 1.155), plates=(0.500, 0.800), exhaust=(0.62,), rim=0.72, tyre=0.245, spokes=(6, 0.16, 0.075, 0.08), power=0.018,
    rails=(0.05, -1.62), cladding=0.045, pillar=(-0.16, 0.03, 0.038), quarter=((-1.30, 0.30, 0.022),), back=(-1.78, 0.42), rail=0.112, sill=(1.128, -0.010), post=0.10, header=(1.560, 1.560), cowl=(1.08, 1.140, 0.03), deck=(-1.80, 1.255, 0.68, 0.690),
    head=([(0.50, 0.838), (0.80, 0.815), (1.08, 0.815), (1.40, 0.900)], [(0.50, 0.868), (0.80, 0.890), (1.08, 0.928), (1.40, 0.958)], (0.50, 1.38)), eyes=(0.73, 0.91, 1.07),
    rear=([(0.0, 0.985), (0.55, 0.975), (0.85, 0.900), (1.22, 0.930)], [(0.0, 1.012), (0.55, 1.025), (0.85, 1.080), (1.22, 1.095)], (-1.0, 1.20)),
    grilles=[(0.575, 0.790, 0.46, 0.35), (0.290, 0.420, 0.62, -0.30)], bars=(5, 3), slot=(0.340, 0.540, 0.88, 0.036, 0.25), diffuser=0.13,
    door=(1.02, -0.16, -1.33, 0.40, 0.310), lid=(0.72, 0.06, 0.893, -0.02), places=(0.05, -0.86, 0.38),
    joint=([(0.0, 0.884), (0.50, 0.878), (0.80, 0.830), (1.08, 0.800), (1.40, 0.770), (1.7, 0.75)], [(0.0, 0.682), (0.55, 0.686), (0.9, 0.80), (1.2, 0.86), (1.7, 0.84)]),
)
VAN = SEDAN | dict(
    long=5.10, half=0.985, wheel=0.345, arch=0.402, axles=(1.62, -1.42), clear=0.190,
    top=[(2.62, 0.72), (2.50, 0.865), (2.32, 0.960), (2.05, 1.040), (1.75, 1.110), (1.2, 1.16), (0.0, 1.19), (-1.2, 1.20), (-2.2, 1.20), (-2.5, 1.19), (-2.7, 1.17)],
    crown=0.028, edge=0.05,
    roof=[(2.05, 0.92), (1.80, 1.105), (1.42, 1.410), (1.08, 1.700), (0.74, 1.885), (0.30, 1.960), (-0.5, 1.985), (-1.5, 1.990), (-2.30, 1.980), (-2.90, 1.950)],
    nose=[(0.16, 2.36), (0.30, 2.470), (0.46, 2.520), (0.64, 2.540), (0.80, 2.530), (0.92, 2.470), (1.06, 2.33)],
    tail=[(0.16, -2.40), (0.32, -2.520), (0.55, -2.548), (0.85, -2.552), (1.10, -2.545), (1.30, -2.535), (1.45, -2.52)],
    section=[(0.15, 0.100), (0.26, 0.050), (0.40, 0.030), (0.58, 0.020), (0.78, 0.006), (0.95, 0.000), (1.08, 0.004), (1.18, 0.012), (1.30, 0.035)],
    crease=(0.955, 0.0, 0.012), dome=0.050, middle=-0.1, wrap=(0.34, 0.05), belt=1.12, glass=(0.966, 0.13, 0.13), taper=0.004, round=(0.060, 0.12, 0.10, 0.05), bow=(0.12, 0.34, 0.03, 0.09),
    handles=((0.66, 1.010), (-0.36, 1.010)), mirror=(1.40, 1.230), plates=(0.450, 0.560), exhaust=None, rim=0.66, tyre=0.215, spokes=(8, 0.0, 0.070, 0.05), power=0.010,
    pillar=(0.505, 0.0, 0.030), quarter=(), back=(0.545, 0.0), rail=0.150, sill=(1.165, -0.004), post=0.10, header=(1.790, 1.720), cowl=(1.72, 1.150, 0.03), deck=(-2.36, 1.27, 0.86, 0.480),
    head=([(0.56, 0.800), (0.80, 0.780), (1.05, 0.790), (1.40, 0.930)], [(0.56, 0.850), (0.80, 0.885), (1.05, 0.935), (1.40, 1.010)], (0.56, 1.36)), eyes=(0.76, 0.93, 1.07),
    rear=([(0.98, 0.700), (1.06, 0.700), (1.12, 0.700)], [(0.98, 1.130), (1.06, 1.130), (1.12, 1.130)], (0.96, 1.115)),
    grilles=[(0.560, 0.760, 0.44, 0.35), (0.270, 0.390, 0.70, -0.20)], bars=(4, 3), slot=None, diffuser=0.0, twin=True,
    door=(1.60, 0.505, -0.52, 0.0, 0.280), lid=(0.74, 0.05, 0.880, -0.02), places=(0.62, None, 0.42),
    joint=([(0.0, 0.862), (0.56, 0.858), (0.80, 0.795), (1.05, 0.775), (1.40, 0.750), (1.8, 0.74)], [(0.0, 0.470), (0.90, 0.470), (1.05, 0.50), (1.3, 0.56), (1.8, 0.56)]),
)
COUPE = SEDAN | dict(
    hinged=2, long=4.46, half=0.945, wheel=0.340, arch=0.386, axles=(1.38, -1.28), clear=0.125,
    top=[(2.30, 0.50), (2.16, 0.612), (1.92, 0.722), (1.50, 0.828), (1.05, 0.870), (0.6, 0.885), (-0.4, 0.92), (-1.1, 0.965), (-1.6, 0.985), (-2.05, 0.985), (-2.3, 0.965)],
    crown=0.030, edge=0.03,
    roof=[(1.20, 0.72), (0.94, 0.855), (0.52, 1.055), (0.10, 1.215), (-0.30, 1.282), (-0.70, 1.272), (-1.15, 1.195), (-1.60, 1.075), (-2.00, 0.955), (-2.25, 0.86)],
    nose=[(0.12, 2.12), (0.24, 2.210), (0.36, 2.240), (0.48, 2.235), (0.58, 2.195), (0.68, 2.11), (0.8, 1.95)],
    tail=[(0.12, -2.04), (0.26, -2.170), (0.46, -2.215), (0.66, -2.228), (0.82, -2.225), (0.94, -2.222), (1.05, -2.18)],
    section=[(0.10, 0.120), (0.19, 0.062), (0.30, 0.040), (0.44, 0.030), (0.58, 0.012), (0.72, 0.000), (0.82, 0.018), (0.92, 0.075), (1.02, 0.18)],
    crease=(0.745, 0.030, 0.018), flare=0.030, dome=0.085, middle=-0.35, wrap=(0.46, 0.42), belt=0.86, glass=(0.800, 0.46, 0.30), taper=0.050, bow=(0.15, 0.40, 0.07, 0.28), pinch=(0.080, 0.050),
    handles=((-0.24, 0.775),), mirror=(0.70, 0.905), plates=(0.330, 0.640), exhaust=(0.50, 0.62), bright=False, rim=0.780, tyre=0.265, spokes=(5, 0.24, 0.058, 0.14), power=0.022,
    pillar=(-0.52, 0.20, 0.0), quarter=(), back=(-1.12, 1.05), rail=0.108, sill=(0.885, -0.012), post=0.095, header=(1.205, 1.205), cowl=(0.90, 0.908, 0.03), deck=(-1.72, 0.995, 0.70, 0.560),
    head=([(0.60, 0.530), (0.85, 0.515), (1.10, 0.545), (1.40, 0.665)], [(0.60, 0.552), (0.85, 0.590), (1.10, 0.645), (1.40, 0.705)], (0.60, 1.38)), eyes=(0.84, 0.99),
    rear=([(0.0, 0.795), (0.55, 0.790), (0.85, 0.765), (1.20, 0.800)], [(0.0, 0.818), (0.55, 0.825), (0.85, 0.850), (1.20, 0.862)], (-1.0, 1.18)),
    grilles=[(0.170, 0.400, 0.46, 0.45)], bars=(5,), slot=(0.180, 0.380, 0.80, 0.060, 0.30), diffuser=0.16,
    door=(0.86, -0.60, -0.60, 0.20, 0.200), lid=(0.72, 0.06, 0.590, -0.02), places=(-0.08, None, 0.37),
    joint=([(0.0, 0.575), (0.60, 0.572), (0.85, 0.530), (1.10, 0.520), (1.40, 0.520), (1.7, 0.52)], [(0.0, 0.550), (0.6, 0.555), (0.9, 0.62), (1.25, 0.65), (1.7, 0.64)]),
)
CARS = {name: Car(**spec) for name, spec in dict(sedan=SEDAN, hatch=HATCH, suv=SUV, van=VAN, coupe=COUPE).items()}
OUT = Path(__file__).resolve().parent.parent / "frontend" / "public" / "models" / "cars"

if __name__ == "__main__":
    for each in [a for a in sys.argv[1:] if not a.startswith("--")] or list(CARS):
        make(each, "--draft" in sys.argv)
