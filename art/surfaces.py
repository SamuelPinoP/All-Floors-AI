"""Materials for man-made things, drawn by Blender's own shader nodes and then baked into pictures.

Each one gives a colour, a roughness, a metalness and small bumps. Wear sits where a real thing wears: paint
chips along edges, dirt in corners and near the ground, rust under chips. "Painted" parts are baked in a light
neutral tone, so the studio can still give them any colour.
"""

from __future__ import annotations

import bpy


class Graph:
    """Shader nodes written like sums."""

    def __init__(self, name: str):
        self.material = bpy.data.materials.new(name)
        self.material.use_nodes = True
        self.nodes, self.links = self.material.node_tree.nodes, self.material.node_tree.links
        self.nodes.clear()
        self.place = self.attribute("grain")
        self.seed = self.attribute("part")
        # Both look around with rays, so each material asks only once.
        self.edge = self.free = None

    def node(self, kind: str, inputs: dict | None = None, **settings):
        node = self.nodes.new(kind)
        for key, value in settings.items():
            setattr(node, key, value)
        for key, value in (inputs or {}).items():
            self.put(value, node.inputs[key])
        return node

    def put(self, value, socket) -> None:
        if isinstance(value, bpy.types.NodeSocket):
            self.links.new(value, socket)
        elif isinstance(value, tuple) and socket.type == "RGBA":
            socket.default_value = (*value, 1)
        else:
            socket.default_value = value

    def attribute(self, name: str):
        return self.node("ShaderNodeAttribute", attribute_name=name).outputs["Vector"]

    def math(self, operation: str, a, b=0.0, c=0.0, clamp=False):
        return self.node("ShaderNodeMath", {0: a, 1: b, 2: c}, operation=operation, use_clamp=clamp).outputs[0]

    def add(self, a, b): return self.math("ADD", a, b)
    def times(self, a, b): return self.math("MULTIPLY", a, b)
    def less(self, a, b): return self.math("SUBTRACT", a, b)
    def most(self, a, b): return self.math("MAXIMUM", a, b)

    def ramp(self, value, low: float, high: float, out_low: float = 0.0, out_high: float = 1.0):
        return self.node("ShaderNodeMapRange", {"Value": value, "From Min": low, "From Max": high, "To Min": out_low, "To Max": out_high},
                         interpolation_type="SMOOTHSTEP", clamp=True).outputs[0]

    def mix(self, share, a, b, blend: str = "MIX"):
        node = self.nodes.new("ShaderNodeMix")
        node.data_type, node.blend_type, node.clamp_factor = "RGBA", blend, True
        for value, socket in ((share, node.inputs[0]), (a, node.inputs[6]), (b, node.inputs[7])):
            self.put(value, socket)
        return node.outputs[2]

    def grade(self, share, a, b):
        """A number between two numbers."""
        return self.node("ShaderNodeMapRange", {"Value": share, "To Min": a, "To Max": b}, clamp=True).outputs[0]

    def stretch(self, x: float, y: float, z: float, where=None):
        """The part's own place, squeezed along its length, and never the same on two parts."""
        moved = self.node("ShaderNodeVectorMath", {0: where or self.place, 1: self.node("ShaderNodeVectorMath", {0: self.seed, 1: (7.3, 11.9, 5.1)}, operation="MULTIPLY").outputs[0]}, operation="ADD")
        return self.node("ShaderNodeVectorMath", {0: moved.outputs[0], 1: (x, y, z)}, operation="MULTIPLY").outputs[0]

    def noise(self, scale: float, detail: float = 4, rough: float = 0.55, where=None, warp: float = 0.0):
        return self.node("ShaderNodeTexNoise", {"Vector": where or self.stretch(1, 1, 1), "Scale": scale, "Detail": detail, "Roughness": rough, "Distortion": warp}).outputs[0]

    def cells(self, scale: float, where=None, output: str = "Distance", feature: str = "F1"):
        return self.node("ShaderNodeTexVoronoi", {"Vector": where or self.stretch(1, 1, 1), "Scale": scale}, feature=feature).outputs[output]

    def world(self):
        return self.node("ShaderNodeNewGeometry").outputs["Position"]

    def height(self):
        return self.node("ShaderNodeSeparateXYZ", {0: self.world()}).outputs[2]

    def edges(self, radius: float):
        """1 on corners that stick out, 0 on flat sides and in inner corners."""
        if self.edge is None:
            self.edge = self._edges(radius)
        return self.edge

    def _edges(self, radius: float):
        soft = self.node("ShaderNodeBevel", {"Radius": radius}, samples=4).outputs[0]
        flat = self.node("ShaderNodeNewGeometry").outputs["Normal"]
        turn = self.node("ShaderNodeVectorMath", {0: soft, 1: flat}, operation="DOT_PRODUCT").outputs["Value"]
        return self.times(self.ramp(turn, 0.995, 0.86), self.ramp(self.open(0.10), 0.55, 0.85))

    def open(self, reach: float):
        """How free a spot is: 0 deep in a corner."""
        if self.free is None:
            self.free = self.node("ShaderNodeAmbientOcclusion", {"Distance": reach}, samples=4).outputs["AO"]
        return self.free

    def done(self, colour, rough, metal=0.0, bump=None, deep: float = 0.001, round_: float = 0.004):
        """Keeps every channel where baking can find it."""
        normal = self.node("ShaderNodeBevel", {"Radius": round_}, samples=4).outputs[0]
        if bump is not None:
            normal = self.node("ShaderNodeBump", {"Height": bump, "Normal": normal, "Strength": 1.0, "Distance": deep}).outputs["Normal"]
        shader = self.node("ShaderNodeBsdfPrincipled", {"Base Color": colour, "Roughness": rough, "Metallic": metal, "Normal": normal})
        out = self.node("ShaderNodeOutputMaterial")
        self.links.new(shader.outputs[0], out.inputs[0])
        finish = self.node("ShaderNodeCombineXYZ", {0: 1.0, 1: rough, 2: metal}).outputs[0]
        for name, value in (("colour", colour), ("finish", finish)):
            light = self.node("ShaderNodeEmission", {"Color": value}, name=name, label=name)
            light.name = name
        # Shade depends on the shape alone, and is much quicker to find without the material.
        plain = self.node("ShaderNodeBsdfDiffuse")
        plain.name = "plain"
        return self.material


def show(material: bpy.types.Material, channel: str | None) -> None:
    """Makes a material shine with one of its channels, or look like itself again."""
    nodes, links = material.node_tree.nodes, material.node_tree.links
    out = next(n for n in nodes if n.type == "OUTPUT_MATERIAL")
    source = nodes[channel] if channel else next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
    links.new(source.outputs[0], out.inputs[0])


def grime(g: Graph, colour, rough, amount: float = 1.0, soil=(0.11, 0.085, 0.06)):
    """Dirt in corners, splashes near the ground and dust on top."""
    patch = g.noise(5.0, 6, 0.65, g.world())
    corner = g.times(g.ramp(g.open(0.10), 0.80, 0.30), g.ramp(patch, 0.25, 0.65))
    splash = g.times(g.ramp(g.add(g.height(), g.times(g.noise(9, 5, 0.6, g.world()), -0.35)), 0.10, -0.14), 0.75)
    dirty = g.times(g.most(corner, splash), amount)
    return g.mix(dirty, colour, soil), g.grade(dirty, rough, 0.92)


def painted(name="paint", tone=(0.78, 0.78, 0.78), rough=0.38, wear=0.5, rust=0.5, dirt=0.8, metal_under=True, round_=0.004):
    """Paint on steel: chips on the edges down to primer and metal, scratches, and rust that runs down."""
    g = Graph(name)
    fine, broad = g.noise(38, 6, 0.7), g.noise(4.5, 5, 0.6)
    colour = g.mix(g.ramp(broad, 0.3, 0.7), tone, tuple(c * 0.90 for c in tone))
    worn = g.add(g.times(g.edges(0.012), 0.55 + wear * 0.5), g.times(g.less(fine, 0.5), 1.25))
    worn = g.add(worn, g.times(g.ramp(g.noise(9, 3, 0.5), 0.70 - wear * 0.08, 0.82), 0.45))
    primer, bare = g.ramp(worn, 0.50, 0.54), g.ramp(worn, 0.58, 0.63)
    scratch = g.times(g.ramp(g.noise(6, 2, 0.4, g.stretch(1.5, 26, 26), 1.4), 0.705, 0.72), g.ramp(g.noise(3, 2), 0.5, 0.65))
    colour = g.mix(g.times(scratch, 0.55), colour, (0.42, 0.42, 0.42))
    colour = g.mix(primer, colour, (0.17, 0.155, 0.145))
    rusty = g.ramp(g.noise(17, 5, 0.65), 0.62 - rust * 0.25, 0.70 - rust * 0.2)
    steel = g.mix(rusty, (0.44, 0.43, 0.42), g.mix(g.noise(60, 4), (0.115, 0.043, 0.018), (0.30, 0.125, 0.045)))
    colour = g.mix(bare, colour, steel)
    streak = g.times(g.ramp(g.noise(7, 4, 0.6, g.node("ShaderNodeVectorMath", {0: g.world(), 1: (1, 1, 0.07)}, operation="MULTIPLY").outputs[0]), 0.60, 0.78), 0.35 * rust)
    colour = g.mix(streak, colour, (0.20, 0.10, 0.05))
    finish = g.grade(primer, g.add(rough, g.times(g.less(g.noise(11, 5), 0.5), 0.22)), 0.7)
    finish = g.grade(bare, finish, g.grade(rusty, 0.36, 0.92))
    colour, finish = grime(g, colour, finish, dirt)
    metal = g.times(g.times(bare, g.less(1.0, rusty)), 1.0 if metal_under else 0.0)
    bump = g.add(g.times(primer, -0.7), g.add(g.times(g.noise(260, 2), 0.10), g.times(rusty, g.times(bare, g.times(fine, 0.8)))))
    return g.done(colour, finish, metal, bump, 0.0006, round_)


def iron(name="iron", tone=(0.030, 0.032, 0.035), rough=0.5, wear=0.35):
    """Dark powder-coated steel or cast iron."""
    g = Graph(name)
    worn = g.add(g.times(g.edges(0.010), 0.5 + wear * 0.5), g.times(g.less(g.noise(42, 6, 0.7), 0.5), 1.1))
    bare = g.ramp(worn, 0.55, 0.66)
    colour = g.mix(bare, g.mix(g.noise(7, 5), tone, tuple(c * 1.9 for c in tone)), (0.30, 0.285, 0.27))
    rusty = g.times(g.ramp(g.noise(9, 6, 0.65), 0.60, 0.72), 0.7)
    colour = g.mix(rusty, colour, (0.13, 0.055, 0.025))
    finish = g.grade(rusty, g.add(rough, g.times(g.less(g.noise(25, 4), 0.5), 0.25)), 0.88)
    colour, finish = grime(g, colour, finish, 0.8)
    return g.done(colour, finish, g.times(bare, 0.9), g.noise(140, 4, 0.7), 0.0006)


def steel(name="steel", tone=(0.55, 0.555, 0.56), rough=0.36, brushed=True):
    """Bare or galvanised steel."""
    g = Graph(name)
    lines = g.noise(5, 3, 0.6, g.stretch(1, 90, 90)) if brushed else g.cells(38, output="Color")
    smudge = g.noise(6, 6, 0.65)
    colour = g.mix(g.math("MULTIPLY", lines, 0.45), tone, tuple(c * 0.72 for c in tone))
    colour = g.mix(g.ramp(smudge, 0.55, 0.8, 0, 0.35), colour, (0.30, 0.27, 0.24))
    finish = g.add(rough, g.add(g.times(g.less(lines, 0.5), 0.18), g.times(g.less(smudge, 0.5), 0.35)))
    colour, finish = grime(g, colour, finish, 0.55)
    return g.done(colour, finish, 1.0, lines, 0.00015)


def wood(name="wood", light=(0.40, 0.235, 0.115), dark=(0.155, 0.075, 0.032), rough=0.62, old=0.5, varnish=0.0):
    """Sawn boards: long grain, rings, a knot here and there, grey where the weather gets at it."""
    g = Graph(name)
    along = g.stretch(1.3, 15, 15)
    bend = g.noise(2.2, 3, 0.5, g.stretch(0.9, 3.0, 3.0))
    rings = g.math("FRACT", g.add(g.times(bend, 9.0), g.times(g.noise(1.4, 2, 0.5, along), 1.6)))
    rings = g.times(g.ramp(rings, 0.0, 0.75), g.ramp(rings, 1.0, 0.86))
    fibre = g.noise(9, 5, 0.7, g.stretch(1.6, 42, 42))
    tone = g.mix(g.add(g.times(rings, 0.55), g.times(g.less(fibre, 0.35), 0.9)), light, dark)
    board = g.node("ShaderNodeSeparateXYZ", {0: g.seed}).outputs[0]
    tone = g.mix(g.grade(board, 0.0, 0.42), tone, tuple(c * 0.55 for c in dark))
    knot = g.cells(1.0, g.stretch(1.9, 7.5, 7.5))
    spot = g.times(g.ramp(knot, 0.20, 0.06), g.ramp(board, 0.35, 0.45))
    tone = g.mix(spot, tone, (0.060, 0.026, 0.012))
    grey = g.times(g.ramp(g.add(g.noise(3.2, 6, 0.65), g.times(g.edges(0.02), 0.25)), 0.62 - old * 0.3, 0.86 - old * 0.25), 0.25 + old * 0.6)
    tone = g.mix(grey, tone, g.mix(fibre, (0.17, 0.155, 0.135), (0.36, 0.335, 0.30)))
    split = g.times(g.ramp(g.noise(2.0, 2, 0.4, g.stretch(0.8, 34, 34)), 0.27, 0.22), old)
    tone = g.mix(split, tone, (0.030, 0.020, 0.014))
    tone = g.mix(g.times(g.edges(0.010), 0.4), tone, tuple(min(1.0, c * 1.35) for c in light))
    finish = g.add(g.grade(grey, rough - varnish * 0.3, 0.88), g.times(g.less(fibre, 0.5), 0.2))
    tone, finish = grime(g, tone, finish, 0.75, (0.085, 0.062, 0.042))
    bump = g.add(g.add(g.times(fibre, 0.55), g.times(rings, 0.25)), g.times(split, -2.2))
    return g.done(tone, finish, 0.0, bump, 0.0011, 0.005)


def rubber(name="rubber", tone=(0.022, 0.022, 0.023), rough=0.78):
    g = Graph(name)
    dust = g.times(g.ramp(g.noise(8, 6, 0.65), 0.45, 0.75), 0.5)
    colour, finish = grime(g, g.mix(dust, tone, (0.10, 0.09, 0.078)), g.grade(dust, rough, 0.95), 0.6)
    return g.done(colour, finish, 0.0, g.noise(120, 4, 0.7), 0.0004)


def plastic(name="plastic", tone=(0.78, 0.78, 0.78), rough=0.42, wear=0.4):
    """Moulded plastic: soft scuffs, faded where the sun reaches."""
    g = Graph(name)
    scuff = g.times(g.ramp(g.noise(8, 3, 0.6, g.stretch(2, 18, 18), 1.0), 0.62, 0.74), wear)
    pale = tuple(min(1.0, c * 1.12 + 0.03) for c in tone)
    colour = g.mix(g.most(g.times(scuff, 0.6), g.times(g.edges(0.010), 0.35 + wear * 0.4)), tone, pale)
    colour, finish = grime(g, colour, g.add(rough, g.add(g.times(scuff, 0.3), g.times(g.less(g.noise(30, 4), 0.5), 0.14))), 0.85)
    return g.done(colour, finish, 0.0, g.noise(420, 2), 0.00012)


def concrete(name="concrete", tone=(0.46, 0.445, 0.415), rough=0.88):
    g = Graph(name)
    broad, fine = g.noise(3.5, 8, 0.65, g.world()), g.noise(70, 5, 0.7)
    colour = g.mix(g.add(g.times(broad, 0.8), g.times(g.less(fine, 0.5), 0.6)), tuple(c * 0.62 for c in tone), tuple(min(1, c * 1.2) for c in tone))
    pores = g.times(g.ramp(g.cells(46), 0.13, 0.05), g.ramp(g.noise(13, 3), 0.48, 0.6))
    colour = g.mix(pores, colour, (0.10, 0.095, 0.088))
    streak = g.ramp(g.noise(6, 5, 0.6, g.node("ShaderNodeVectorMath", {0: g.world(), 1: (1, 1, 0.10)}, operation="MULTIPLY").outputs[0]), 0.52, 0.74, 0, 0.5)
    colour = g.mix(streak, colour, (0.13, 0.125, 0.11))
    chip = g.ramp(g.add(g.times(g.edges(0.02), 0.6), g.times(g.less(g.noise(24, 6, 0.7), 0.5), 1.3)), 0.52, 0.62)
    colour = g.mix(g.times(chip, 0.7), colour, (0.52, 0.50, 0.46))
    colour, finish = grime(g, colour, rough, 0.9)
    bump = g.add(g.add(g.times(fine, 0.4), g.times(pores, -1.6)), g.times(chip, -1.8))
    return g.done(colour, finish, 0.0, bump, 0.0016, 0.007)


def soil(name="soil"):
    g = Graph(name)
    lumps, fine = g.noise(26, 6, 0.7, g.world()), g.cells(75, g.world())
    colour = g.mix(lumps, (0.022, 0.015, 0.010), (0.095, 0.062, 0.038))
    return g.done(colour, 0.96, 0.0, g.add(lumps, g.times(fine, 0.5)), 0.012, 0.0)


def leaf(name="leaf", tone=(0.075, 0.150, 0.032), veins=0.6):
    """A leaf or a petal: paler along its veins, a little different on every plant."""
    g = Graph(name)
    patch, fine = g.noise(5.5, 4, 0.6, g.world()), g.noise(95, 3, 0.6, g.world())
    colour = g.mix(g.ramp(patch, 0.30, 0.72), tuple(c * 0.62 for c in tone), tuple(min(1.0, c * 1.28) for c in tone))
    colour = g.mix(g.times(g.ramp(fine, 0.52, 0.70), veins * 0.5), colour, tuple(min(1.0, c * 1.7 + 0.01) for c in tone))
    return g.done(colour, g.add(0.46, g.times(g.less(patch, 0.5), 0.25)), 0.0, fine, 0.0002, 0.0)


def flat(name: str, tone, rough=0.5, metal=0.0, dirt=0.4):
    """One plain colour with a little life in it, for small parts and print."""
    g = Graph(name)
    colour = g.mix(g.times(g.noise(12, 5), 0.5), tone, tuple(c * 0.75 for c in tone))
    colour, finish = grime(g, colour, g.add(rough, g.times(g.less(g.noise(18, 4), 0.5), 0.2)), dirt)
    return g.done(colour, finish, metal, g.noise(200, 2), 0.0001)
