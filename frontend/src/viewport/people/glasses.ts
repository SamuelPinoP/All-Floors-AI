import type { Built, Portion } from "./build";
import type { Figure } from "./figure";
import type { BodyMeta, Parts } from "./library";
import type { Tone } from "./recipe";

type V3 = [number, number, number];
interface Head { joints: Built["joints"]; bones: string[]; places: Float32Array; ground: number; size: number; body: Parts<BodyMeta> }

/** A round bar along a line, with a colour for each part of it. */
class Wire {
  position: number[] = [];
  normals: number[] = [];
  index: number[] = [];
  color: number[] = [];

  bar(line: V3[], thick: number, tone: Tone, closed = false, flat = 1) {
    const start = this.position.length / 3, sides = 8, count = line.length;
    for (let i = 0; i < count; i++) {
      const before = line[closed ? (i + count - 1) % count : Math.max(0, i - 1)], after = line[closed ? (i + 1) % count : Math.min(count - 1, i + 1)];
      const way = unit([0, 1, 2].map((k) => after[k] - before[k]) as V3), up: V3 = Math.abs(way[2]) > 0.8 ? [0, 1, 0] : [0, 0, 1], a = unit(cross(way, up)), b = cross(way, a);
      for (let s = 0; s < sides; s++) {
        const turn = (s / sides) * Math.PI * 2, x = Math.cos(turn), y = Math.sin(turn) * flat;
        for (let k = 0; k < 3; k++) { this.position.push(line[i][k] + (a[k] * x + b[k] * y) * thick); this.normals.push(a[k] * x + b[k] * y); }
        this.color.push(...tone);
      }
    }
    for (let i = 0; i < (closed ? count : count - 1); i++) for (let s = 0; s < sides; s++) {
      const p = start + i * sides + s, q = start + i * sides + (s + 1) % sides, r = start + ((i + 1) % count) * sides + s, t = start + ((i + 1) % count) * sides + (s + 1) % sides;
      this.index.push(p, q, r, q, t, r);
    }
  }

  /** A slightly bulging pane inside a rim. */
  pane(rim: V3[], middle: V3, out: number, tone: Tone) {
    const start = this.position.length / 3;
    this.position.push(middle[0], middle[1], middle[2] + out); this.normals.push(0, 0, 1); this.color.push(...tone);
    for (const point of rim) { this.position.push(...point); this.normals.push(...unit([(point[0] - middle[0]) * 6, (point[1] - middle[1]) * 6, 1])); this.color.push(...tone); }
    for (let i = 0; i < rim.length; i++) this.index.push(start, start + 1 + i, start + 1 + (i + 1) % rim.length);
  }
}
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => { const length = Math.hypot(...a) || 1; return [a[0] / length, a[1] / length, a[2] / length]; };

/** Glasses that sit on this very nose and reach these very ears. */
export function glasses(kind: Figure["glasses"], { joints, bones, places, ground, size, body: { arrays } }: Head): Portion[] {
  if (!kind || kind === "none") return [];
  const [ex, ey] = joints.eyeL, unitOf = Math.abs(ex) / 0.0335, put = (v: number): V3 => [places[v * 3] * size, (places[v * 3 + 1] - ground) * size, places[v * 3 + 2] * size];
  // The nose, the furthest the brows and cheeks reach, and the sides of the head where the arms go.
  let bridge = -Infinity, front = -Infinity, side = 0, ear: V3 = [0, 0, 0];
  for (let i = 0; i < arrays.from.length; i++) {
    const [x, y, z] = put(arrays.from[i]), high = (y - ey) / unitOf;
    if (Math.abs(high) > 0.03) continue;
    if (Math.abs(x) < 0.004 && Math.abs(high - 0.001) < 0.006) bridge = Math.max(bridge, z);
    if (x > ex * 0.45 && x < ex * 1.75 && Math.abs(high) < 0.021) front = Math.max(front, z);
    if (Math.abs(high) < 0.012 && z > joints.eyeL[2] - 0.050 * unitOf && z < joints.eyeL[2] - 0.028 * unitOf) side = Math.max(side, x);
    if (high > 0.002 && high < 0.022 && x > ear[0]) ear = [x, y, z];
  }
  /** How wide the head is at eye height, this far back. */
  const wideAt = (z: number) => { let most = 0; for (let i = 0; i < arrays.from.length; i++) { const [x, y, at] = put(arrays.from[i]); if (Math.abs(at - z) < 0.007 * unitOf && Math.abs(y - ey - 0.006 * unitOf) < 0.012 * unitOf) most = Math.max(most, x); } return most; };
  const wire = new Wire(), panes = new Wire(), sun = kind === "sun", round = kind === "round", tone: Tone = round ? [0.34, 0.24, 0.09] : [0.012, 0.011, 0.012], thick = (round ? 0.0009 : 0.0017) * unitOf;
  const wide = (sun ? 0.0275 : round ? 0.0235 : 0.0255) * unitOf, tall = (sun ? 0.0215 : round ? 0.0225 : 0.0175) * unitOf, power = round ? 2 : sun ? 2.9 : 3.6, z = Math.max(front + 0.0035 * unitOf, bridge + 0.001), y = ey - 0.002 * unitOf, hinge: V3[] = [];
  for (const sign of [1, -1]) {
    const x = ex * sign * (round ? 1 : 1.02), rim = Array.from({ length: 40 }, (_, i): V3 => {
      const turn = (i / 40) * Math.PI * 2, c = Math.cos(turn), s = Math.sin(turn), out = (Math.abs(c) ** power + Math.abs(s) ** power) ** (-1 / power), dx = c * out * wide;
      // Lenses follow the face round a little.
      return [x + dx, y + s * out * tall - (sun && s < 0 ? Math.abs(s) * 0.002 * unitOf : 0), z - ((x + dx) / unitOf) ** 2 * 2.4 * unitOf];
    });
    wire.bar(rim, thick, tone, true);
    const middle: V3 = [x, y, z - (x / unitOf) ** 2 * 2.4 * unitOf];
    if (sun) panes.pane(rim, middle, 0.0025 * unitOf, [0.010, 0.010, 0.012]);
    const outer: V3 = [x + sign * wide, y + tall * 0.42, z - ((x + sign * wide) / unitOf) ** 2 * 2.4 * unitOf], reach = Math.max(side + 0.0025 * unitOf, Math.abs(outer[0]) * 0.94);
    hinge.push([x - sign * wide, y + tall * 0.28, z - ((x - sign * wide) / unitOf) ** 2 * 2.4 * unitOf]);
    const back: V3 = [Math.min(ear[0] - 0.006 * unitOf, reach) * sign, Math.max(ear[1], y + tall * 0.42), ear[2] + 0.004 * unitOf];
    // The arms lie along the head on their way to the ears.
    const arm = [0.12, 0.3, 0.5, 0.75].map((t): V3 => { const at = outer[2] + (back[2] - outer[2]) * t; return [sign * Math.max(Math.abs(outer[0]) + (Math.abs(back[0]) - Math.abs(outer[0])) * t, wideAt(at) + 0.002 * unitOf), outer[1] + (back[1] - outer[1]) * t, at]; });
    wire.bar([outer, ...arm, back, [back[0] * 0.985, back[1] - 0.010 * unitOf, back[2] - 0.012 * unitOf], [back[0] * 0.95, back[1] - 0.028 * unitOf, back[2] - 0.017 * unitOf]], thick * (round ? 0.9 : 1.15), tone, false, 1);
  }
  const [a, b] = hinge;
  wire.bar([a, [a[0] * 0.5, a[1] + 0.0035 * unitOf, Math.max(a[2], bridge) + 0.0015 * unitOf], [0, a[1] + 0.0045 * unitOf, Math.max(a[2], bridge) + 0.0022 * unitOf], [b[0] * 0.5, b[1] + 0.0035 * unitOf, Math.max(b[2], bridge) + 0.0015 * unitOf], b], thick, tone);
  const head = bones.indexOf("head"), portion = (from: Wire, picture: string): Portion => {
    const count = from.position.length / 3, skinIndex = new Uint8Array(count * 4), skinWeight = new Uint8Array(count * 4);
    for (let v = 0; v < count; v++) { skinIndex[v * 4] = head; skinWeight[v * 4] = 255; }
    return { picture, normal: false, cut: false, twoSided: true, position: Float32Array.from(from.position), normals: Float32Array.from(from.normals), uv: new Float32Array(0), color: Float32Array.from(from.color), skinIndex, skinWeight, index: Uint32Array.from(from.index) };
  };
  return [portion(wire, "glasses"), ...sun ? [portion(panes, "lenses")] : []];
}
