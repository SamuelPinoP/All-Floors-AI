import * as THREE from "three";

type V3 = [number, number, number];

/** Triangles with a colour and up to two more numbers at each corner. */
class Sheet {
  private at: number[] = [];
  private colour: number[] = [];
  private part: number[] = [];

  triangle(points: [V3, V3, V3], colours: [V3, V3, V3], parts: [[number, number], [number, number], [number, number]]) {
    for (let i = 0; i < 3; i++) { this.at.push(...points[i]); this.colour.push(...colours[i]); this.part.push(...parts[i]); }
  }

  done(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.at, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(this.colour, 3));
    geometry.setAttribute("part", new THREE.Float32BufferAttribute(this.part, 2));
    geometry.computeVertexNormals();
    return geometry;
  }
}

/** A fallen leaf, one metre long and scaled down later: a toothed outline, bent along its rib and curled at the tip. */
export function leafShape(): THREE.BufferGeometry {
  const sheet = new Sheet(), steps = 7;
  const rib = (t: number): V3 => [0, Math.sin(t * 2.6) * 0.07 + t * t * 0.1, t - 0.5];
  const wide = (t: number) => 0.36 * Math.sin(Math.PI * Math.min(1, t * 1.02) ** 0.8) ** 0.85;
  const edge = (t: number, side: number, tooth: number): V3 => { const [, y, z] = rib(t); return [side * wide(t) * (1 - tooth * 0.14), y + wide(t) * 0.34, z + tooth * 0.03]; };
  for (let i = 0; i < steps; i++) for (const side of [-1, 1]) {
    const a = i / steps, b = (i + 1) / steps, teeth = (k: number) => (k % 2 ? 1 : 0), inner: V3 = [0.78, 0.78, 0.74], outer: V3 = [1, 1, 1];
    const [r0, r1, e0, e1] = [rib(a), rib(b), edge(a, side, teeth(i)), edge(b, side, teeth(i + 1))];
    if (side > 0) { sheet.triangle([r0, r1, e0], [inner, inner, outer], [[0, a], [0, b], [1, a]]); sheet.triangle([e0, r1, e1], [outer, inner, outer], [[1, a], [0, b], [1, b]]); }
    else { sheet.triangle([r0, e0, r1], [inner, outer, inner], [[0, a], [1, a], [0, b]]); sheet.triangle([e0, e1, r1], [outer, outer, inner], [[1, a], [1, b], [0, b]]); }
  }
  // Its stem.
  sheet.triangle([[-0.012, 0.004, -0.5], [0.012, 0.004, -0.5], [0, 0.05, -0.78]], [[0.6, 0.5, 0.4], [0.6, 0.5, 0.4], [0.6, 0.5, 0.4]], [[0, 0], [0, 0], [0, 0]]);
  return sheet.done();
}

/** The outline of the front and the back wing on one side, from the body round and back: how far out, and how far forward. */
const FRONT: [number, number][] = [[0.02, 0.16], [0.34, 0.5], [0.72, 0.78], [0.97, 0.8], [1, 0.66], [0.9, 0.36], [0.78, 0.1], [0.5, 0.02], [0.02, 0.0]];
const BACK: [number, number][] = [[0.02, 0.02], [0.46, 0.06], [0.72, -0.02], [0.8, -0.22], [0.72, -0.46], [0.54, -0.6], [0.36, -0.62], [0.2, -0.48], [0.02, -0.12]];

/**
 * A butterfly whose wing is one long. `part` holds which side a corner is on, 0 for the body, and how near it is to the
 * rim of its wing, from 0 at the joint to 1. The colours and the pattern come later, from its kind.
 */
export function butterflyShape(): THREE.BufferGeometry {
  const sheet = new Sheet(), white: V3 = [1, 1, 1], dark: V3 = [0.05, 0.045, 0.04];
  for (const side of [-1, 1]) for (const [outline, lift] of [[BACK, 0], [FRONT, 0.012]] as const) {
    const root: V3 = [side * 0.02, lift, outline === FRONT ? 0.08 : 0];
    for (let i = 0; i + 1 < outline.length; i++) {
      const a: V3 = [side * outline[i][0], lift, outline[i][1]], b: V3 = [side * outline[i + 1][0], lift, outline[i + 1][1]];
      // Two rows, so that the pattern has room near the rim.
      const mid = (p: V3): V3 => [root[0] + (p[0] - root[0]) * 0.55, lift, root[2] + (p[2] - root[2]) * 0.55], c = mid(a), d = mid(b);
      const put = (points: [V3, V3, V3], rims: [number, number, number]) => {
        const turn = side > 0 ? [0, 1, 2] : [0, 2, 1];
        sheet.triangle(turn.map((k) => points[k]) as [V3, V3, V3], [white, white, white], turn.map((k) => [side, rims[k]]) as [[number, number], [number, number], [number, number]]);
      };
      put([root, c, d], [0, 0.55, 0.55]);
      put([c, a, b], [0.55, 1, 1]);
      put([c, b, d], [0.55, 1, 0.55]);
    }
  }
  const rings: [number, number][] = [[0.34, 0.0], [0.3, 0.05], [0.18, 0.065], [0.04, 0.055], [-0.25, 0.045], [-0.44, 0.0]], sides = 5;
  for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < sides; k++) {
    const at = (ring: number, turn: number): V3 => { const [z, r] = rings[ring], t = turn / sides * Math.PI * 2; return [Math.sin(t) * r, Math.cos(t) * r, z]; };
    const [a, b, c, d] = [at(i, k), at(i, k + 1), at(i + 1, k), at(i + 1, k + 1)], none: [number, number] = [0, 0];
    sheet.triangle([a, c, b], [dark, dark, dark], [none, none, none]);
    sheet.triangle([b, c, d], [dark, dark, dark], [none, none, none]);
  }
  // Two feelers with a knob at the end.
  for (const side of [-1, 1]) sheet.triangle([[side * 0.015, 0.03, 0.32], [side * 0.03, 0.03, 0.31], [side * 0.16, 0.13, 0.62]], [dark, dark, dark], [[0, 0], [0, 0], [0, 0]]);
  return sheet.done();
}

const INK: V3 = [0.045, 0.048, 0.056], SLATE: V3 = [0.085, 0.09, 0.1], NAPE: V3 = [0.24, 0.245, 0.26], BEAK: V3 = [0.03, 0.03, 0.032];

/**
 * A jackdaw, which most towns and woods have. Its body is a third of a metre long and its wings reach 0.35 m to each side.
 * `part` holds how far out on a wing a corner is, from -1 to 1 and 0 for the body, and how far back it lies on the wing.
 */
export function birdShape(): THREE.BufferGeometry {
  const sheet = new Sheet(), sides = 8, none: [number, number] = [0, 0];
  // Along its body: where, how thick, how high the middle lies, and its colour.
  const rings: [z: number, r: number, y: number, colour: V3][] = [
    [0.172, 0.006, 0.028, BEAK], [0.142, 0.014, 0.031, BEAK], [0.134, 0.026, 0.033, INK], [0.108, 0.034, 0.036, INK], [0.078, 0.033, 0.029, NAPE], [0.05, 0.042, 0.015, NAPE],
    [0.005, 0.052, 0.002, SLATE], [-0.05, 0.047, 0.0, SLATE], [-0.1, 0.028, 0.006, INK], [-0.135, 0.01, 0.01, INK],
  ];
  const at = (ring: number, turn: number): V3 => { const [z, r, y] = rings[ring], t = turn / sides * Math.PI * 2; return [Math.sin(t) * r, y + Math.cos(t) * r * 0.94, z]; };
  for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < sides; k++) {
    const [a, b, c, d] = [at(i, k), at(i, k + 1), at(i + 1, k), at(i + 1, k + 1)], [p, q] = [rings[i][3], rings[i + 1][3]];
    sheet.triangle([a, c, b], [p, q, p], [none, none, none]);
    sheet.triangle([b, c, d], [p, q, q], [none, none, none]);
  }
  // A tail that opens like a fan, with its feathers stepped at the end.
  const tail = 5;
  for (let i = 0; i < tail; i++) {
    const turn = (k: number) => (k / tail - 0.5) * 0.62, far = 0.155 - Math.abs(i - 2) * 0.008, end = (k: number): V3 => [Math.sin(turn(k)) * far, 0.008, -0.11 - Math.cos(turn(k)) * far];
    sheet.triangle([[0, 0.014, -0.1], end(i + 1), end(i)], [SLATE, INK, INK], [none, none, none]);
  }
  // Wings: an arm, a hand, and five feathers spread like fingers.
  const spans = [0, 0.14, 0.3, 0.46, 0.62, 0.76], front = (s: number) => 0.055 - Math.max(0, s - 0.35) * 0.1 + Math.sin(s * 4.4) * 0.018, back = (s: number) => -0.062 - Math.sin(Math.min(1, s * 1.6) * Math.PI) * 0.014 + Math.max(0, s - 0.5) * 0.05;
  for (const side of [-1, 1]) {
    const point = (s: number, z: number): V3 => [side * (0.025 + s * 0.325), 0.022, z];
    const put = (points: [V3, V3, V3], colours: [V3, V3, V3], parts: [[number, number], [number, number], [number, number]]) => {
      const turn = side > 0 ? [0, 1, 2] : [0, 2, 1];
      sheet.triangle(turn.map((k) => points[k]) as [V3, V3, V3], turn.map((k) => colours[k]) as [V3, V3, V3], turn.map((k) => [parts[k][0] * side, parts[k][1]]) as [[number, number], [number, number], [number, number]]);
    };
    for (let i = 0; i + 1 < spans.length; i++) {
      const [s, t] = [spans[i] + 0.0001, spans[i + 1]], [a, b, c, d] = [point(s, front(s)), point(t, front(t)), point(s, back(s)), point(t, back(t))];
      put([a, b, c], [SLATE, SLATE, INK], [[s, 0], [t, 0], [s, 1]]);
      put([b, d, c], [SLATE, INK, INK], [[t, 0], [t, 1], [s, 1]]);
    }
    for (let i = 0; i < 5; i++) {
      const from = front(0.76) + (back(0.76) - front(0.76)) * (i / 5), to = front(0.76) + (back(0.76) - front(0.76)) * ((i + 0.86) / 5), long = 1 - i * 0.045;
      put([point(0.76, from), point(long, from - 0.012 - i * 0.014), point(0.76, to)], [INK, INK, INK], [[0.76, i / 5], [long, i / 5], [0.76, (i + 1) / 5]]);
    }
  }
  return sheet.done();
}
