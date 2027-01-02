import * as THREE from "three";
import { opens, SIZES, type FieldShape, type Spot } from "../../engine/fields";

/** Where a field stands while it's set up: the middle of its near end, or of the whole of a wall, a ring and a dome, and which way it runs. */
export interface FieldSpot { x: number; z: number; ahead: Spot }
type Height = (x: number, z: number) => number;
export type Side = "long" | "wide" | "high";
/** A place where a field can be pulled larger and smaller: from `foot` along `way`, and how much larger it gets for each metre. */
export interface Knob { side: Side; at: THREE.Vector3; foot: THREE.Vector3; way: THREE.Vector3; each: number }

const of = ({ x, z, ahead }: FieldSpot, along: number, across: number): Spot => ({ x: x + ahead.x * along - ahead.z * across, z: z + ahead.z * along + ahead.x * across });
/** The way somebody might walk, to show a path by while it's set up: a little to the left and to the right. */
export function trailOf({ long }: Pick<FieldShape, "long">, spot: FieldSpot): Spot[] {
  const many = Math.max(6, Math.min(80, Math.round(long / 1.2))), sway = Math.min(long * 0.07, 2.6), turns = Math.max(1, Math.round(long / 26));
  const line = (far: number) => Array.from({ length: many + 1 }, (_, i) => ({ along: far * i / many, across: Math.sin(i / many * Math.PI * 2 * turns) * sway }));
  const plain = line(long), walked = plain.reduce((sum, at, i) => sum + (i ? Math.hypot(at.along - plain[i - 1].along, at.across - plain[i - 1].across) : 0), 0);
  return line(long * long / walked).map(({ along, across }) => of(spot, along, across));
}

const ROUND = 48;
const circle = (spot: FieldSpot, r: number) => Array.from({ length: ROUND + 1 }, (_, i) => of(spot, Math.cos(i / ROUND * Math.PI * 2) * r, Math.sin(i / ROUND * Math.PI * 2) * r));
/** A straight line in steps, so that it can follow the ground. */
const steps = (spot: FieldSpot, from: [number, number], to: [number, number]) => { const parts = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / 3)); return Array.from({ length: parts + 1 }, (_, i) => of(spot, from[0] + (to[0] - from[0]) * i / parts, from[1] + (to[1] - from[1]) * i / parts)); };
/** The edges of a field from above, and the places where an upright joins its ground and its top. */
function edges({ long, wide, outline = "line" }: FieldShape, spot: FieldSpot): { lines: Spot[][]; posts: Spot[] } {
  if (outline === "ring") { const out = circle(spot, long / 2), in_ = circle(spot, Math.max(0, long / 2 - wide)); return { lines: [out, in_], posts: [0, 1, 2, 3].map((i) => out[i * ROUND / 4]) }; }
  if (outline === "cone") {
    const half = opens({ long, wide }), round = Array.from({ length: 25 }, (_, i) => { const turn = (i / 12 - 1) * half; return of(spot, Math.cos(turn) * long, Math.sin(turn) * long); });
    const side = (way: number) => steps(spot, [0, 0], [Math.cos(half) * long, way * Math.sin(half) * long]);
    return { lines: [side(-1), side(1), round], posts: [of(spot, 0, 0), round[0], round[24]] };
  }
  if (outline === "path") {
    const trail = trailOf({ long }, spot), beside = (way: number) => trail.map(({ x, z }, i) => { const a = trail[Math.max(0, i - 1)], b = trail[Math.min(trail.length - 1, i + 1)], far = Math.hypot(b.x - a.x, b.z - a.z) || 1; return { x: x - (b.z - a.z) / far * way * wide / 2, z: z + (b.x - a.x) / far * way * wide / 2 }; });
    const [a, b] = [beside(-1), beside(1)], last = trail.length - 1;
    return { lines: [a, b, [a[0], b[0]], [a[last], b[last]]], posts: [a[0], b[0], a[last], b[last]] };
  }
  const [near, far, half] = outline === "wall" ? [-wide / 2, wide / 2, long / 2] : [0, long, wide / 2];
  return { lines: [steps(spot, [near, -half], [far, -half]), steps(spot, [near, half], [far, half]), steps(spot, [near, -half], [near, half]), steps(spot, [far, -half], [far, half])], posts: [of(spot, near, -half), of(spot, near, half), of(spot, far, -half), of(spot, far, half)] };
}

/** The outer edges of a field, from point to point: along the ground, along its top, and up where it has corners. */
export function frameLines(shape: FieldShape, spot: FieldSpot, height: Height): number[] {
  const lines: number[] = [], put = (a: Spot, up: number, b: Spot, over: number) => lines.push(a.x, height(a.x, a.z) + up, a.z, b.x, height(b.x, b.z) + over, b.z);
  if (shape.outline === "dome") {
    const foot = circle(spot, shape.long / 2);
    for (let i = 0; i < ROUND; i++) put(foot[i], 0.06, foot[i + 1], 0.06);
    // Four ribs that meet at the top.
    for (const turn of [0, Math.PI / 2]) for (let i = 0; i < 32; i++) {
      const at = (k: number) => { const up = k / 32 * Math.PI, r = Math.cos(up) * shape.long / 2; return [of(spot, Math.cos(turn) * r, Math.sin(turn) * r), Math.sin(up) * shape.high + 0.06] as const; };
      put(...at(i), ...at(i + 1));
    }
    return lines;
  }
  const { lines: around, posts } = edges(shape, spot);
  for (const up of [0.06, shape.high]) for (const line of around) for (let i = 1; i < line.length; i++) put(line[i - 1], up, line[i], up);
  for (const post of posts) put(post, 0.06, post, shape.high);
  return lines;
}

/** Where a field can be pulled: at its far end for its length, at its side for its width, and on top for its height. */
export function knobsOf(shape: FieldShape, spot: FieldSpot, height: Height): Knob[] {
  const { long, wide, high, outline = "line" } = shape, { ahead } = spot, up = Math.min(high * 0.5, 1.6), on = new THREE.Vector3(ahead.x, 0, ahead.z), right = new THREE.Vector3(-ahead.z, 0, ahead.x);
  const flat = (side: Side, along: number, across: number, way: THREE.Vector3, each: number, size: number): Knob => {
    const at = of(spot, along, across), place = new THREE.Vector3(at.x, height(at.x, at.z) + up, at.z);
    return { side, at: place, foot: place.clone().addScaledVector(way, -size / each), way, each };
  };
  const top = (along: number, across: number): Knob => { const at = of(spot, along, across), low = height(at.x, at.z); return { side: "high", at: new THREE.Vector3(at.x, low + high, at.z), foot: new THREE.Vector3(at.x, low, at.z), way: new THREE.Vector3(0, 1, 0), each: 1 }; };
  if (outline === "wall") return [flat("long", 0, long / 2, right, 2, long), flat("wide", -wide / 2, -long / 4, on.clone().negate(), 2, wide), top(0, 0)];
  // Its inner side is pulled towards the middle.
  if (outline === "ring") return [flat("long", long / 2, 0, on, 2, long), flat("wide", 0, long / 2 - wide, right.clone().negate(), 1, wide), top(0, -(long - wide) / 2)];
  if (outline === "dome") return [flat("long", long / 2, 0, on, 2, long), top(0, 0)];
  if (outline === "cone") return [flat("long", long, 0, on, 1, long), flat("wide", long * 0.6, wide * 0.3, right, 1 / 0.3, wide), top(long * 0.5, 0)];
  if (outline === "path") {
    const trail = trailOf(shape, spot), end = trail[trail.length - 1], far = (end.x - spot.x) * ahead.x + (end.z - spot.z) * ahead.z, half = trail[Math.round((trail.length - 1) / 2)], mid = (half.x - spot.x) * ahead.x + (half.z - spot.z) * ahead.z, off = (half.x - spot.x) * -ahead.z + (half.z - spot.z) * ahead.x;
    return [flat("long", far, 0, on, long / far, long), flat("wide", mid, off + wide / 2, right, 2, wide), top(mid, off)];
  }
  const near = Math.min(long / 2, 8);
  return [flat("long", long, 0, on, 1, long), flat("wide", near, wide / 2, right, 2, wide), top(0, 0)];
}

/** How large a field is when one of its knobs is pulled to where a line of sight passes closest to the line that it's pulled along. Null when nobody could tell. */
export function pulledTo(eye: THREE.Ray, { foot, way, each }: Knob): number | null {
  const between = foot.clone().sub(eye.origin), b = way.dot(eye.direction), d = way.dot(between), e = eye.direction.dot(between), under = 1 - b * b;
  if (under < 1e-4) return null;
  const far = (b * e - d) / under;
  return eye.direction.dot(foot.clone().addScaledVector(way, far).sub(eye.origin)) <= 0 ? null : far * each;
}

/** A size that a field of this outline can have, in whole metres, or in halves where it's small. */
export function fit({ outline = "line", long }: Pick<FieldShape, "outline" | "long">, side: Side, size: number): number {
  const [least, most] = SIZES[outline][side], step = size < 10 && side !== "long" ? 0.5 : 1;
  return Math.min(side === "wide" && outline === "ring" ? Math.min(most, long / 2) : most, Math.max(least, Math.round(size / step) * step));
}
