import * as THREE from "three";
import { dice } from "../dice";

type Colour = [number, number, number];
/** A place on a leaf or petal: `across` from -1 to 1 and `along` from 0 to 1. */
type Surface = (across: number, along: number) => THREE.Vector3;

const UP = new THREE.Vector3(0, 1, 0), TAU = Math.PI * 2, STEM: Colour = [0.20, 0.33, 0.09], LEAF: Colour = [0.17, 0.31, 0.08], DARK: Colour = [0.10, 0.19, 0.05];
const lerp = THREE.MathUtils.lerp, mix = (a: Colour, b: Colour, t: number) => a.map((value, i) => lerp(value, b[i], t)) as Colour;

/**
 * A plant drawn for its natural size, in metres, with its foot at (0, 0, 0).
 *
 * `dye` is a corner's own colour, and how much of it comes from the petals' colour instead. A head
 * moves as one piece when its stem bends: `core` is the place on the stem that carries a corner.
 */
class Bouquet {
  private position: number[] = [];
  private normal: number[] = [];
  private dye: number[] = [];
  private core: number[] = [];
  private cut: number[] = [];
  private index: number[] = [];
  /** What the corners that come next hang on, or null when they are part of the stem themselves. */
  head: THREE.Vector3 | null = null;

  point(at: THREE.Vector3, face: THREE.Vector3, colour: Colour, petal = 0, across = 0, shine = 0) {
    const core = this.head ?? at;
    this.position.push(at.x, at.y, at.z);
    this.normal.push(face.x, face.y, face.z);
    this.dye.push(...colour, petal);
    this.core.push(core.x, core.y, core.z);
    this.cut.push(across, shine);
    return this.position.length / 3 - 1;
  }

  /** A curved leaf or petal of `rows` by `columns` squares. Its face is the side where `over` points, or away from the line `round`. */
  sheet(surface: Surface, over: THREE.Vector3, columns: number, rows: number, colourAt: (across: number, along: number) => [Colour, number], shine = 0, round?: THREE.Line3) {
    const step = 0.02, first = this.position.length / 3;
    for (let row = 0; row <= rows; row++) for (let column = 0; column <= columns; column++) {
      const u = column / columns * 2 - 1, v = row / rows, at = surface(u, v);
      const face = surface(u + step, v).sub(surface(u - step, v)).cross(surface(u, Math.min(1, v + step)).sub(surface(u, Math.max(0, v - step))));
      if (face.lengthSq() < 1e-16) face.copy(over);
      if (face.dot(round ? at.clone().sub(round.closestPointToPoint(at, false, new THREE.Vector3())) : over) < 0) face.negate();
      this.point(at, face.normalize(), ...colourAt(u, v), u * 0.9, shine);
    }
    for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
      const a = first + row * (columns + 1) + column, b = a + columns + 1;
      this.index.push(a, a + 1, b + 1, a, b + 1, b);
    }
  }

  /** A thin round stem through some points. */
  stem(points: THREE.Vector3[], thick: number, colour: Colour, sides = 3) {
    const first = this.position.length / 3;
    points.forEach((point, i) => {
      for (let k = 0; k <= sides; k++) {
        const out = new THREE.Vector3(Math.cos(k / sides * TAU), 0, Math.sin(k / sides * TAU)), t = i / (points.length - 1);
        this.point(point.clone().addScaledVector(out, thick * (1 - t * 0.35)), out.setY(0.4).normalize(), mix(mix(colour, [0, 0, 0], 0.45), colour, Math.min(1, t * 2)));
      }
    });
    for (let i = 0; i < points.length - 1; i++) for (let k = 0; k < sides; k++) {
      const a = first + i * (sides + 1) + k, b = a + sides + 1;
      this.index.push(a, a + 1, b + 1, a, b + 1, b);
    }
  }

  /** The round middle of a flower, a bud or a seed head, stretched along `axis`. */
  dome(middle: THREE.Vector3, axis: THREE.Vector3, radius: number, tall: number, rings: number, sides: number, colourAt: (up: number) => [Colour, number]) {
    const east = axis.clone().cross(new THREE.Vector3(0.31, 0.12, 0.94)).normalize(), north = east.clone().cross(axis), first = this.position.length / 3;
    for (let ring = 0; ring <= rings; ring++) for (let k = 0; k <= sides; k++) {
      const lift = ring / rings * Math.PI / 2, turn = k / sides * TAU, out = east.clone().multiplyScalar(Math.cos(turn)).addScaledVector(north, Math.sin(turn));
      const face = out.clone().multiplyScalar(Math.cos(lift)).addScaledVector(axis, Math.sin(lift) + 0.05).normalize();
      this.point(middle.clone().addScaledVector(out, radius * Math.cos(lift)).addScaledVector(axis, tall * Math.sin(lift)), face, ...colourAt(ring / rings));
    }
    for (let ring = 0; ring < rings; ring++) for (let k = 0; k < sides; k++) {
      const a = first + ring * (sides + 1) + k, b = a + sides + 1;
      this.index.push(a, b + 1, a + 1, a, b, b + 1);
    }
  }

  finish(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    for (const [name, values, size] of [["position", this.position, 3], ["face", this.normal, 3], ["dye", this.dye, 4], ["core", this.core, 3], ["cut", this.cut, 2]] as const) geometry.setAttribute(name, new THREE.Float32BufferAttribute(values, size));
    geometry.setIndex(this.index);
    return geometry;
  }
}

/** Points along a stem from its foot to `top`, bowed to one side. */
const stalk = (top: THREE.Vector3, bow: number, turn: number, steps = 5, foot = new THREE.Vector3()) => Array.from({ length: steps + 1 }, (_, i) => {
  const t = i / steps, side = Math.sin(t * Math.PI) * bow;
  return foot.clone().lerp(top, t).add(new THREE.Vector3(Math.cos(turn) * side, 0, Math.sin(turn) * side));
});

/** One petal of a flower with its middle at `head` that looks along `axis`: `cup` is how far it stands up, `curl` how far its tip bends back. */
function petal(plant: Bouquet, head: THREE.Vector3, axis: THREE.Vector3, turn: number, { long, wide, from = 0, cup, curl, blunt = 0.6, wave = 0 }: { long: number; wide: number; from?: number; cup: number; curl: number; blunt?: number; wave?: number }, colourAt: (across: number, along: number) => [Colour, number], columns = 2, rows = 4, shine = 0.3) {
  const east = axis.clone().cross(new THREE.Vector3(0.31, 0.12, 0.94)).normalize(), north = east.clone().cross(axis);
  const out = east.clone().multiplyScalar(Math.cos(turn)).addScaledVector(north, Math.sin(turn)), side = axis.clone().cross(out);
  plant.sheet((u, v) => {
    const lean = cup - curl * v, half = wide / 2 * Math.sin(Math.PI * Math.min(1, 0.10 + v * lerp(0.90, 0.78, blunt))) ** 0.7;
    // Petals are hollow, and their edges a little wavy.
    const rise = Math.sin(lean) * long * v + Math.abs(u) ** 2 * half * 0.35 + Math.sin(u * 5 + turn * 9) * wave * v;
    return head.clone().addScaledVector(out, from + Math.cos(lean) * long * v).addScaledVector(axis, rise).addScaledVector(side, u * half);
  }, axis, columns, rows, colourAt, shine);
}

/** A leaf that grows from the ground or a stem outwards and bends down at its tip. */
function blade(plant: Bouquet, foot: THREE.Vector3, turn: number, long: number, wide: number, rise: number, teeth = 0, rows = 5) {
  const out = new THREE.Vector3(Math.cos(turn), 0, Math.sin(turn)), side = new THREE.Vector3(-out.z, 0, out.x);
  plant.sheet((u, v) => {
    const half = wide / 2 * Math.sin(Math.PI * Math.min(1, 0.08 + v * 0.92)) ** 0.8 * (teeth ? 0.55 + 0.45 * Math.abs(Math.sin(v * teeth * Math.PI)) : 1);
    return foot.clone().addScaledVector(out, long * v * Math.cos(rise * (1 - v))).addScaledVector(UP, long * (Math.sin(rise) * v - v * v * 0.35 * Math.sin(rise)) + Math.abs(u) * half * 0.45 + 0.004).addScaledVector(side, u * half);
  }, UP, 2, teeth ? teeth * 2 : rows, (u, v) => [mix(DARK, LEAF, 0.35 + v * 0.65 - Math.abs(u) * 0.1), 0], 0.5);
}

/** A petal's colour, darker and greener where it starts. */
const shaded = (low: number, green = 0) => (_: number, v: number): [Colour, number] => [mix([low * (1 - green * 0.4), low, low * (1 - green * 0.6)], [1, 1, 1], Math.min(1, v * 1.8)), 1];

function daisy(): THREE.BufferGeometry {
  const plant = new Bouquet(), random = dice(31);
  const flower = (top: THREE.Vector3, lean: number, turn: number, size: number) => {
    plant.head = null;
    plant.stem(stalk(top, 0.03, turn), 0.0021, STEM);
    plant.head = top;
    const axis = new THREE.Vector3(Math.cos(turn) * lean, 1, Math.sin(turn) * lean).normalize(), count = 19;
    // Green scales hold the petals from below.
    plant.dome(top.clone().addScaledVector(axis, -0.001), axis.clone().negate(), size * 0.30, size * 0.16, 2, 7, () => [LEAF, 0]);
    for (let i = 0; i < count; i++) petal(plant, top, axis, i / count * TAU + random() * 0.12, { long: size * (0.90 + random() * 0.2), wide: size * 0.30, from: size * 0.22, cup: 0.16 + random() * 0.22 - (i % 2) * 0.12, curl: 0.35 + random() * 0.3, blunt: 0.9 }, shaded(0.72), 2, 3);
    plant.dome(top.clone().addScaledVector(axis, size * 0.03), axis, size * 0.31, size * 0.17, 3, 9, (up) => [mix([0.62, 0.30, 0.02], [0.95, 0.62, 0.05], Math.abs(up - 0.45) * 1.6), 0]);
  };
  flower(new THREE.Vector3(0.03, 0.50, 0.01), 0.25, 0.4, 0.036);
  flower(new THREE.Vector3(-0.08, 0.41, 0.07), 0.45, 2.5, 0.031);
  // A bud that hasn't opened.
  plant.head = null;
  const bud = new THREE.Vector3(0.09, 0.33, -0.06);
  plant.stem(stalk(bud, 0.02, 5), 0.0017, STEM);
  plant.head = bud;
  plant.dome(bud, UP, 0.009, 0.013, 2, 6, (up) => up > 0.7 ? [[0.9, 0.9, 0.85], 0.6] : [LEAF, 0]);
  plant.head = null;
  for (let i = 0; i < 7; i++) blade(plant, new THREE.Vector3(), i * 2.4 + random(), 0.09 + random() * 0.05, 0.022, 0.5 + random() * 0.4, 4);
  const line = stalk(new THREE.Vector3(0.03, 0.50, 0.01), 0.03, 0.4);
  for (let i = 0; i < 3; i++) blade(plant, line[i + 1], i * 2.4, 0.06, 0.012, 0.9, 0, 3);
  return plant.finish();
}

function dandelion(): THREE.BufferGeometry {
  const plant = new Bouquet(), random = dice(47);
  const open = new THREE.Vector3(0.02, 0.30, 0.02), clock = new THREE.Vector3(-0.07, 0.37, 0.05);
  plant.stem(stalk(open, 0.02, 1), 0.0024, [0.30, 0.38, 0.14]);
  plant.head = open;
  plant.dome(open, UP.clone().negate(), 0.009, 0.013, 2, 7, () => [LEAF, 0]);
  // Many thin petals, ring over ring.
  for (const [count, long, cup] of [[19, 0.031, 0.08], [16, 0.026, 0.42], [12, 0.019, 0.80], [7, 0.012, 1.2]]) for (let i = 0; i < count; i++) {
    petal(plant, open, UP, (i + random() * 0.4) / count * TAU, { long, wide: 0.0072, from: 0.002, cup: cup + random() * 0.12, curl: 0.3, blunt: 1 }, shaded(0.80), 1, 2);
  }
  // A seed clock: a ball of tiny umbrellas.
  plant.head = null;
  plant.stem(stalk(clock, 0.02, 3), 0.0024, [0.33, 0.36, 0.18]);
  plant.head = clock;
  for (let i = 0; i < 54; i++) {
    const y = 1 - 2 * (i + 0.5) / 54, turn = i * 2.4, flat = Math.sqrt(1 - y * y), out = new THREE.Vector3(Math.cos(turn) * flat, y, Math.sin(turn) * flat), side = out.clone().cross(UP).normalize(), other = side.clone().cross(out);
    const far = clock.clone().addScaledVector(out, 0.026), white: Colour = [0.90, 0.90, 0.88];
    for (const way of [side, other]) plant.sheet((u, v) => far.clone().addScaledVector(way, (v - 0.5) * 0.013).addScaledVector(out, Math.abs(v - 0.5) * 0.005 + u * 0.0011), out, 1, 1, () => [white, 0]);
  }
  plant.dome(clock, UP, 0.005, 0.005, 1, 5, () => [[0.30, 0.22, 0.12], 0]);
  plant.head = null;
  for (let i = 0; i < 9; i++) blade(plant, new THREE.Vector3(), i * 2.4 + random(), 0.12 + random() * 0.06, 0.036, 0.25 + random() * 0.35, 5);
  return plant.finish();
}

function poppy(): THREE.BufferGeometry {
  const plant = new Bouquet(), random = dice(59), top = new THREE.Vector3(0.03, 0.54, 0), axis = new THREE.Vector3(0.24, 1, 0.12).normalize();
  plant.stem(stalk(top, 0.03, 2), 0.0021, STEM);
  plant.head = top;
  // Four broad petals like crumpled paper, two inside and two outside, with a dark spot where they start.
  for (let i = 0; i < 4; i++) petal(plant, top, axis, i * Math.PI / 2 + 0.3, { long: i % 2 ? 0.050 : 0.055, wide: 0.080, from: 0.002, cup: i % 2 ? 1.12 : 0.92, curl: 0.62, blunt: 1, wave: 0.0045 },
    (u, v) => v < 0.18 ? [[0.03, 0.02, 0.03], 0] : [mix([0.62, 0.55, 0.55], [1, 1, 1], Math.min(1, v * 1.2) * (0.86 + 0.14 * Math.sin(u * 14 + i))), 1], 6, 5, 0.6);
  plant.dome(top, axis, 0.0065, 0.011, 2, 7, (up) => [up > 0.8 ? [0.35, 0.36, 0.20] : [0.22, 0.30, 0.12], 0]);
  for (let i = 0; i < 16; i++) {
    // Dark stamens round the seed box.
    const turn = i / 16 * TAU, out = new THREE.Vector3(Math.cos(turn), 0, Math.sin(turn)), end = top.clone().addScaledVector(out, 0.0095).addScaledVector(axis, 0.010 + (i % 3) * 0.0015);
    plant.sheet((u, v) => top.clone().lerp(end, 0.4 + v * 0.6).addScaledVector(new THREE.Vector3(-out.z, 0, out.x), u * (0.0003 + v * 0.0009)), UP, 1, 1, () => [[0.045, 0.035, 0.05], 0]);
  }
  plant.head = null;
  // A bud that nods.
  const bend = [new THREE.Vector3(), new THREE.Vector3(-0.05, 0.20, 0.04), new THREE.Vector3(-0.08, 0.36, 0.06), new THREE.Vector3(-0.10, 0.415, 0.075), new THREE.Vector3(-0.118, 0.41, 0.085), new THREE.Vector3(-0.122, 0.39, 0.088)];
  plant.stem(bend, 0.0018, STEM);
  plant.head = bend[5];
  for (const way of [-1, 1]) plant.dome(bend[5].clone().setY(0.380), UP.clone().multiplyScalar(way), 0.0075, 0.013, 2, 6, () => [mix(STEM, LEAF, 0.5), 0]);
  plant.head = null;
  for (let i = 0; i < 8; i++) blade(plant, new THREE.Vector3(0, i > 4 ? 0.12 : 0, 0), i * 2.4 + random(), 0.11 + random() * 0.05, 0.040, 0.7 + random() * 0.3, 6);
  return plant.finish();
}

function bellflower(): THREE.BufferGeometry {
  const plant = new Bouquet(), random = dice(73), top = new THREE.Vector3(0.05, 0.58, 0.02), line = stalk(top, 0.025, 1, 8);
  plant.stem(line, 0.0021, STEM);
  const on = (t: number) => line[Math.floor(t * 8)].clone().lerp(line[Math.min(8, Math.floor(t * 8) + 1)], t * 8 % 1);
  for (let i = 0; i < 9; i++) {
    const t = 0.50 + i / 9 * 0.50, turn = i * 2.4, foot = on(Math.min(0.999, t)), size = lerp(1.35, 0.7, i / 8), out = new THREE.Vector3(Math.cos(turn), 0, Math.sin(turn));
    const hang = foot.clone().addScaledVector(out, 0.020 * size).add(new THREE.Vector3(0, 0.004, 0)), axis = out.clone().multiplyScalar(0.55).add(new THREE.Vector3(0, i > 6 ? 0.6 : -0.75, 0)).normalize();
    plant.head = foot;
    plant.stem([foot, foot.clone().lerp(hang, 0.6).add(new THREE.Vector3(0, 0.004, 0)), hang], 0.0010, STEM);
    plant.dome(hang, axis, 0.0042 * size, 0.004, 1, 5, () => [LEAF, 0]);
    // Five petals grown together into a bell, with their tips turned out.
    const east = axis.clone().cross(new THREE.Vector3(0.31, 0.12, 0.94)).normalize(), north = east.clone().cross(axis);
    plant.sheet((u, v) => {
      const round = u * Math.PI, wide = (0.0045 + 0.0085 * v ** 0.55 + 0.006 * v ** 6) * size, tip = v > 0.6 ? Math.max(0, Math.cos(round * 5)) * (v - 0.6) * 0.022 * size : 0;
      return hang.clone().addScaledVector(axis, 0.025 * size * v + tip).addScaledVector(east, Math.cos(round) * wide).addScaledVector(north, Math.sin(round) * wide);
    }, out, 20, 4, (_, v) => [mix([0.62, 0.60, 0.72], [1, 1, 1], v), 1], 0.3, new THREE.Line3(hang, hang.clone().add(axis)));
  }
  plant.head = null;
  for (let i = 0; i < 6; i++) blade(plant, new THREE.Vector3(), i * 2.4 + random(), 0.08 + random() * 0.03, 0.026, 0.6, 0);
  for (let i = 0; i < 6; i++) blade(plant, on(0.10 + i * 0.07), i * 2.4 + 1, 0.055, 0.009, 0.8, 0, 3);
  return plant.finish();
}

function lavender(): THREE.BufferGeometry {
  const plant = new Bouquet(), random = dice(89);
  for (let s = 0; s < 6; s++) {
    const turn = s * 2.4, wide = 0.03 + random() * 0.09, top = new THREE.Vector3(Math.cos(turn) * wide, 0.40 + random() * 0.15, Math.sin(turn) * wide), line = stalk(top, 0.015, turn, 5);
    plant.head = null;
    plant.stem(line, 0.0014, [0.26, 0.34, 0.20]);
    const way = line[5].clone().sub(line[4]).normalize(), long = 0.075 + random() * 0.04;
    // Rings of small flowers, with a gap below the lowest.
    for (let ring = 0; ring < 9; ring++) {
      const at = top.clone().addScaledVector(way, -long + ring / 8 * long - (ring ? 0 : 0.012)), size = lerp(0.0175, 0.0100, ring / 8);
      plant.head = at;
      for (let k = 0; k < 6; k++) {
        const angle = k / 6 * TAU + ring * 0.5, out = new THREE.Vector3(Math.cos(angle), 1.3, Math.sin(angle)).normalize(), side = new THREE.Vector3(-Math.sin(angle), 0, Math.cos(angle)), tone = 0.62 + random() * 0.38;
        plant.sheet((u, v) => at.clone().addScaledVector(out, size * (0.2 + v * 0.95)).addScaledVector(side, u * size * 0.50 * Math.sin(Math.PI * Math.min(1, 0.2 + v * 0.75))), new THREE.Vector3(Math.cos(angle), 0.15, Math.sin(angle)), 1, 2, (_, v) => v < 0.3 ? [[0.22, 0.20, 0.24], 0] : [[tone, tone, tone], 1]);
      }
    }
  }
  plant.head = null;
  for (let i = 0; i < 26; i++) blade(plant, new THREE.Vector3((random() - 0.5) * 0.06, 0, (random() - 0.5) * 0.06), i * 2.4, 0.09 + random() * 0.09, 0.006, 0.9 + random() * 0.5, 0, 3);
  return plant.finish();
}

const spike = dice(89);
/** Where on each plant a butterfly finds the open flower, in metres from its foot. Of lavender's stems, it's the first one's tip. */
export const HEADS: readonly (readonly [number, number, number])[] = [[0.03, 0.508, 0.01], [0.02, 0.312, 0.02], [0.03, 0.56, 0], [0.05, 0.59, 0.02], [0.03 + spike() * 0.09, 0.40 + spike() * 0.15, 0]];

/** The flowers of a meadow, in the order of `kind` in places.ts, and which of a theme's colours each has. */
export const BLOOMS = { daisy, dandelion, poppy, bellflower, lavender } as const;
export const BLOOM_COLOUR = { daisy: 0, dandelion: 1, poppy: 2, bellflower: 3, lavender: 3 } as const;

export const BLOOM = /* glsl */ `
  attribute vec3 face, core;
  attribute vec4 dye;
  attribute vec2 cut;
  uniform vec3 coverPetal;
  void coverVertex(out vec3 point, out vec3 facing) {
    coverSpot();
    float grow = coverGrow();
    point = coverRoot; facing = coverUp; vCover = vec3(0.0);
    if (grow <= 0.0) return;
    vec4 dice = coverRandom(coverId * 2.3 + coverSalt * 1.9);
    float turn = dice.x * 6.2831, size = mix(0.78, 1.22, dice.y) * grow, c = cos(turn), s = sin(turn);
    mat2 spin = mat2(c, s, -s, c);
    vec3 stem = core * size, off = (position - core) * size;
    stem.xz = spin * stem.xz; off.xz = spin * off.xz;
    facing = face; facing.xz = spin * facing.xz;
    // A stem bends more the higher up, and carries its flower along.
    float high = clamp(stem.y / (0.5 * size + 0.001), 0.0, 1.2), pressed;
    vec2 bend = coverSway(stem.y) * high * 0.9 + coverPush(coverRoot.xz, stem.y, pressed);
    float down = dot(bend, bend) / max(stem.y, 0.02) * 0.5 + pressed * stem.y * 0.5;
    point = coverRoot + stem + off + vec3(bend.x, -min(down, stem.y * 0.8) - dot(coverUp.xz, stem.xz + off.xz) / coverUp.y * (1.0 - min(1.0, stem.y * 8.0)), bend.y);
    // The flower nods the way its stem bends.
    point.y -= dot(off.xz, bend) / max(stem.y, 0.05) * 0.8;
    facing = normalize(facing + vec3(bend.x, 0.0, bend.y) * 0.8 + coverSun * 0.12);
    // Every plant has a shade of its own.
    vec3 petal = coverPetals3(coverPetal) * (0.86 + dice.w * 0.22) * mix(vec3(1.0), vec3(1.05, 0.96, 1.08), dice.z);
    vCover = mix(dye.rgb * mix(vec3(1.0), coverTint, 0.6), dye.rgb * petal, dye.a);
    vBlade = vec4(cut.x, position.y, 0.55, cut.y);
  }
`;
