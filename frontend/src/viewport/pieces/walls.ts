import * as THREE from "three";
import type { SceneObject } from "../../types";
import type { Leaf } from "../buildings/doors";
import { wall, type Hole } from "../buildings/parts";
import type { Block } from "../buildings/rooms";
import { paint, sidesOf, type Paint, type Point, type Shape } from "../buildings/shape";
import type { Piece } from "../streets/furniture";

// Walls that stand by themselves (#536). The backend knows the same words (engines/walls.py).
export type WallKind = "stone" | "brick" | "plaster" | "wood" | "concrete";
export type WallTop = "flat" | "cap" | "tiles" | "battlements";
export type WallOpening = "none" | "door" | "window" | "gate";
export interface WallLook { material: WallKind; top: WallTop; opening: WallOpening; at: number }

export const KINDS: Record<WallKind, { label: string; color: string; top: WallTop }> = {
  stone: { label: "Stone", color: "#a39c8e", top: "cap" }, brick: { label: "Brick", color: "#a05a44", top: "cap" },
  plaster: { label: "Plaster", color: "#ebe4d4", top: "tiles" }, wood: { label: "Wood", color: "#8a6440", top: "cap" },
  concrete: { label: "Concrete", color: "#b3b1ab", top: "flat" },
};
export const TOPS: Record<WallTop, string> = { flat: "Flat", cap: "Cap", tiles: "Roof tiles", battlements: "Battlements" };
export const OPENINGS: Record<WallOpening, string> = { none: "None", door: "Door", window: "Window", gate: "Gate" };

/** How wide each opening is, and where it begins and ends above the ground, in metres. */
const CUTS: Record<Exclude<WallOpening, "none">, [number, number, number]> = { door: [1.06, 0, 2.15], window: [1.1, 0.95, 2.1], gate: [3, 0, 3] };
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

export const isWall = (object: Pick<SceneObject, "kind" | "asset">) => object.kind === "prop" && object.asset?.archetype === "wall";

export function wallLook(params: Record<string, unknown>): WallLook {
  const one = <T extends string>(of: Record<T, unknown>, name: string, usual: T): T => (Object.hasOwn(of, String(params[name])) ? params[name] as T : usual);
  const material = one(KINDS, "material", "stone");
  return { material, top: one(TOPS, "top", KINDS[material].top), opening: one(OPENINGS, "opening", "none"), at: clamp(typeof params.at === "number" ? params.at : 0.5, 0, 1) };
}

export interface WallPlan extends WallLook {
  w: number; h: number; d: number;
  /** Where the wall itself ends, under its cap, tiles or battlements. */
  body: number;
  /** Metres it goes into the ground, so that it never hangs over a slope. */
  foot: number;
  /** The opening, from the left end seen from the front. `gap` when nothing goes over it. */
  hole: Hole | null;
  gap: boolean;
  /** Whether somebody can walk on top, between two parapets. */
  walk: boolean;
}

export function planWall([w, h, d]: SceneObject["size"], params: Record<string, unknown>): WallPlan {
  const look = wallLook(params), top = look.top, over = top === "cap" ? Math.min(0.09, h * 0.12) : top === "tiles" ? clamp(d * 0.6, 0.12, Math.min(0.6, h * 0.25)) : top === "battlements" ? Math.min(1, h * 0.28) : 0, body = h - over;
  let hole: Hole | null = null, gap = false;
  if (look.opening !== "none") {
    const [wide, low, high] = CUTS[look.opening], edge = Math.min(0.35, w * 0.14), across = Math.min(wide, w - edge * 2);
    // Too low for a lintel: the wall stops on both sides of it.
    gap = low === 0 && body < Math.min(high, 1.9) + 0.12;
    const v1 = gap ? body : Math.min(high, body - 0.16), v0 = low ? Math.min(low, v1 * 0.55) : 0;
    if (across >= (low ? 0.4 : 0.6) && v1 - v0 > 0.3) {
      const u0 = edge + (w - edge * 2 - across) * look.at;
      hole = { u0, v0, u1: u0 + across, v1 };
    } else gap = false;
  }
  return { ...look, w, h, d, body, foot: clamp((w + d) * 0.3, 1.2, 6), hole, gap, walk: top === "battlements" && d >= 1.1 };
}

/** The solid parts of a wall in its own metres, or null for one that is solid all through. */
export function wallBlocks(plan: WallPlan): Block[] | null {
  const { w, d, h, body, foot, hole, walk } = plan;
  if (!hole && !walk) return null;
  const x = -w / 2, z = d / 2, high = walk ? body : h, block = (x0: number, x1: number, y0: number, y1: number, z0 = -z, z1 = z): Block => ({ x0, x1, y0, y1, z0, z1 });
  const blocks = hole ? [
    block(x, x + hole.u0, -foot, high), block(x + hole.u1, -x, -foot, high),
    ...(plan.gap ? [] : [block(x + hole.u0, x + hole.u1, hole.v1, high)]), ...(hole.v0 > 0 ? [block(x + hole.u0, x + hole.u1, -foot, hole.v0)] : []),
  ] : [block(x, -x, -foot, high)];
  if (walk) blocks.push(block(x, -x, body, h, z - PARAPET, z), block(x, -x, body, h, -z, -z + PARAPET));
  return blocks;
}
const PARAPET = 0.32;

/** The leaves that hang in a wall's door or gate, closed. */
export function wallLeaves(object: SceneObject): Leaf[] {
  const { hole, opening, w, d } = planWall(object.size, object.asset!.params);
  if (!hole || opening === "window" || opening === "none") return [];
  // They hang near the back, so that they open away from whoever stands in front.
  const jamb = JAMB, wide = hole.u1 - hole.u0 - jamb * 2 - 0.012, h = hole.v1 - jamb - 0.012 - SILL, x = -w / 2 + (hole.u0 + hole.u1) / 2, z = -d / 2 + Math.min(0.12, d / 2), base = { door: 0, kind: "boards" as const, y: SILL, z, h, d: 0.055, slide: 0 };
  if (opening === "door") return [{ ...base, x, w: wide, hinge: "left" }];
  return [{ ...base, x: x - wide / 4, w: wide / 2 - 0.006, hinge: "left" }, { ...base, x: x + wide / 4, w: wide / 2 - 0.006, hinge: "right" }];
}
const JAMB = 0.09, SILL = 0.03;

const SURFACE: Record<WallKind, Paint["wall"]> = { stone: "stone", brick: "brick", plaster: "plaster", wood: "planks", concrete: "concrete" };

/** One wall: closed on every side, with its opening cut right through. Pictures on it keep their size however long it gets. */
export function raiseWall(shape: Shape, { w, h, d, body: colour, seed, fine, params }: Piece) {
  const plan = planWall([w, h, d], params), { material, body, foot, hole, gap } = plan, z = d / 2;
  const tone = (wallOf: Paint["wall"], share: number, other?: string, mix = 0.5): Paint => ({ wall: wallOf, colour: (other ? colour.clone().lerp(new THREE.Color(other), mix) : colour.clone()).multiplyScalar(share) });
  const look = tone(SURFACE[material], material === "wood" ? 0.94 : 1), cap = material === "wood" ? tone("planks", 0.7) : tone("slabs", 1, "#b5afa2", material === "stone" ? 0.35 : 0.75), beam = paint("planks", "#5b4632"), core = material === "wood" ? Math.max(z * 0.62, z - 0.07) : z;
  /** The wall from `x0` to `x1`, with a hole that is counted from `x0`. */
  const piece = (x0: number, x1: number, cut: Hole | null) => {
    const long = x1 - x0, [front, right, back, left] = sidesOf(shape, (x0 + x1) / 2, 0, 0, long, core * 2);
    wall(front, 0, -foot, long, body, cut ? [cut] : [], look, core * 2);
    wall(back, 0, -foot, long, body, cut ? [{ ...cut, u0: long - cut.u1, u1: long - cut.u0 }] : [], look, 0);
    for (const end of [right, left]) end.quad(0, -foot, core * 2, body, look);
    shape.face([[x0, body, core], [x1, body, core], [x1, body, -core], [x0, body, -core]], look, [[x0, -core], [x1, -core], [x1, core], [x0, core]]);
    shape.face([[x0, -foot, -core], [x1, -foot, -core], [x1, -foot, core], [x0, -foot, core]], look);
    topOf(shape, plan, x0, x1, cap, look, colour, fine);
  };
  if (gap && hole) { piece(-w / 2, -w / 2 + hole.u0, null); piece(-w / 2 + hole.u1, w / 2, null); } else piece(-w / 2, w / 2, hole);
  if (fine > 0) dress(shape, plan, tone, seed);
  if (hole && !gap) frame(shape, plan, beam, material === "wood" ? beam : tone("slabs", 0.96, "#a9a294", 0.7), fine);
  if (hole) shape.hung = [{ leaf: paint("planks", material === "wood" ? "#6e4d31" : "#75502f"), metal: paint("enamel", "#2b2e33"), fine }];
}

/** How a wall ends at the top, from `x0` to `x1`. */
function topOf(shape: Shape, { top, material, body, h, d, walk }: WallPlan, x0: number, x1: number, cap: Paint, look: Paint, colour: THREE.Color, fine: number) {
  const z = d / 2, round = fine > 0 ? 0.012 : 0, long = x1 - x0;
  if (top === "cap") {
    const out = material === "wood" ? 0.03 : 0.055, count = fine > 0 && material !== "wood" ? Math.max(1, Math.round(long / 0.95)) : 1, step = (long + out * 2) / count;
    for (let i = 0; i < count; i++) shape.soft(x0 - out + step * i + (i ? 0.003 : 0), body, -z - out, x0 - out + step * (i + 1) - (i < count - 1 ? 0.003 : 0), h, z + out, i % 2 ? { ...cap, colour: cap.colour.clone().multiplyScalar(0.96) } : cap, round, 0);
  } else if (top === "tiles") {
    const out = z + 0.1, a = x0 - 0.05, b = x1 + 0.05, low = body - 0.03, edge = low + 0.055, ridge = h - 0.045, clay = paint("tiles", new THREE.Color("#b0603f").lerp(colour, 0.12)), dark: Paint = { ...clay, wall: "plain", colour: clay.colour.clone().multiplyScalar(0.82) }, slope = Math.hypot(out, ridge - edge);
    for (const s of [1, -1]) {
      const [p, q] = s > 0 ? [a, b] : [b, a];
      shape.face([[p, edge, out * s], [q, edge, out * s], [q, ridge, 0], [p, ridge, 0]], clay, [[0, 0], [long, 0], [long, slope], [0, slope]]);
      shape.face([[p, low, out * s], [q, low, out * s], [q, edge, out * s], [p, edge, out * s]], dark);
      const end = s > 0 ? b : a;
      // Each end is closed: a band under a triangle.
      shape.face([[end, low, out * s], [end, low, -out * s], [end, edge, -out * s], [end, edge, out * s]], look);
      shape.face([[end, edge, out * s], [end, edge, -out * s], [end, ridge, 0], [end, ridge, 0]], look);
    }
    shape.face([[a, low, -out], [b, low, -out], [b, low, out], [a, low, out]], dark);
    if (fine > 0) {
      const sides = 5, r = 0.055, at = (k: number, x: number): Point => { const turn = Math.PI * k / sides; return [x, ridge - 0.01 + Math.sin(turn) * r, Math.cos(turn) * r]; };
      shape.curved(Array.from({ length: sides }, (_, k) => ({ corners: [at(k, a), at(k, b), at(k + 1, b), at(k + 1, a)] as [Point, Point, Point, Point], look: dark })), 1.2);
      for (const [x, way] of [[a, -1], [b, 1]]) for (let k = 0; k < sides; k++) shape.face(way > 0 ? [[x, ridge - 0.01, 0], at(k, x), at(k + 1, x), at(k + 1, x)] : [[x, ridge - 0.01, 0], at(k + 1, x), at(k, x), at(k, x)], dark);
    } else shape.box(a, ridge - 0.02, -0.05, b, h, 0.05, dark);
  } else if (top === "battlements") {
    const count = Math.max(1, Math.round(long / 1.5)), step = long / count, tall = h - body, rows: [number, number][] = walk ? [[z - PARAPET, z], [-z, -z + PARAPET]] : [[-z, z]], lid = Math.min(0.07, tall * 0.15);
    for (const [near, far] of rows) {
      if (walk) shape.box(x0, body, near, x1, body + tall * 0.42, far, look, { bottom: true });
      for (let i = 0; i < count; i++) {
        const a = x0 + step * i + step * 0.2, b = a + step * 0.6, from = walk ? body + tall * 0.42 : body;
        shape.box(a, from, near, b, h - lid, far, look, { bottom: true });
        shape.soft(a - 0.03, h - lid, near - 0.03, b + 0.03, h, far + 0.03, cap, round, 0);
      }
    }
    if (walk) shape.box(x0, body, -z + PARAPET, x1, body + 0.012, z - PARAPET, { ...cap, colour: cap.colour.clone().multiplyScalar(0.9) }, { sides: false, back: false });
  }
}

/** What stands out of a wall: corner stones, piers, posts and joints. */
function dress(shape: Shape, { material, w, d, body, foot, hole, gap, top }: WallPlan, tone: (wall: Paint["wall"], share: number, other?: string, mix?: number) => Paint, seed: number) {
  const z = d / 2, free = (x: number, half: number) => !hole || x + half < -w / 2 + hole.u0 - 0.02 || x - half > -w / 2 + hole.u1 + 0.02;
  /** Along the wall and over its ends, a little out of it, but not across the opening. */
  const band = (y0: number, y1: number, out: number, paintOf: Paint) => {
    const spans = hole && (gap || hole.v0 < y1) ? [[-w / 2 - out, -w / 2 + hole.u0], [-w / 2 + hole.u1, w / 2 + out]] : [[-w / 2 - out, w / 2 + out]];
    for (const [a, b] of spans) shape.box(a, y0, -z - out, b, y1, z + out, paintOf, { bottom: true });
  };
  if (material === "stone" || material === "plaster") {
    const stone = material === "stone" ? tone("stone", 0.9) : paint("stone", "#a39a8a");
    band(-foot, Math.min(material === "stone" ? 0.26 : 0.4, body * 0.25), material === "stone" ? 0.05 : 0.035, stone);
  }
  if (material === "stone" && w > 1.2) {
    // Larger stones where it ends, one long and one short.
    const quoin = tone("slabs", 0.98, "#b5afa2", 0.3), high = 0.3, rows = Math.floor((body - 0.28) / high);
    for (let row = 0; row < rows; row++) for (const s of [-1, 1]) {
      const long = Math.min(w * 0.3, (row + (s > 0 ? 0 : 1)) % 2 ? 0.52 : 0.3), y = 0.27 + row * high, a = s > 0 ? w / 2 - long : -w / 2 - 0.018, b = s > 0 ? w / 2 + 0.018 : -w / 2 + long;
      if (free((a + b) / 2, long / 2)) shape.soft(a, y + 0.006, -z - 0.018, b, y + high - 0.006, z + 0.018, { ...quoin, colour: quoin.colour.clone().multiplyScalar(0.93 + ((row * 7 + seed + s) % 5) * 0.03) }, 0.014, 0);
    }
  } else if (material === "brick" && w > 1.6) {
    const pier = tone("brick", 0.97), half = 0.19, count = Math.max(1, Math.round((w - half * 2) / 3.2)), high = top === "battlements" ? body : body - 0.02;
    for (let i = 0; i <= count; i++) {
      const x = -w / 2 + half + (w - half * 2) * i / count, out = 0.055;
      if (free(x, half)) shape.box(x - half - (i ? 0 : 0.012), -foot, -z - out, x + half + (i === count ? 0.012 : 0), high, z + out, pier, { bottom: true });
    }
  } else if (material === "wood") {
    const post = tone("planks", 0.72), half = Math.min(0.075, w * 0.1), count = Math.max(1, Math.round(w / 2));
    for (let i = 0; i <= count; i++) {
      const x = -w / 2 + half + (w - half * 2) * i / count;
      if (free(x, half)) shape.box(x - half, -foot, -z, x + half, body, z, post, { bottom: true });
    }
    for (const y of [body * 0.16, body * 0.8]) band(y, y + Math.min(0.12, body * 0.08), -0.004, post);
  } else if (material === "concrete") {
    const joint = tone("plain", 0.62), sides = sidesOf(shape, 0, 0, 0, w, d), count = Math.round(w / 2.4);
    for (const [index, side] of [sides[0], sides[2]].entries()) {
      for (let i = 1; i < count; i++) {
        const x = -w / 2 + w * i / count, u = index ? w / 2 - x : x + w / 2;
        if (free(x, 0.02)) side.quad(u - 0.008, 0, u + 0.008, body, joint, 0.002);
      }
      // The holes that the boards were tied through.
      for (let i = 0; i < Math.max(1, count) * 2; i++) for (const v of [0.45, 1.65, 2.85]) {
        const x = -w / 2 + w * (i + 0.5) / (Math.max(1, count) * 2), u = index ? w / 2 - x : x + w / 2;
        if (v < body - 0.2 && free(x, 0.05)) side.quad(u - 0.017, v - 0.017, u + 0.017, v + 0.017, joint, 0.002);
      }
    }
  }
}

/** What an opening is framed with: a lintel, and wood where a door hangs or glass sits. */
function frame(shape: Shape, { opening, hole, w, d, body, material }: WallPlan, wood: Paint, stone: Paint, fine: number) {
  const { u0, v0, u1, v1 } = hole!, z = d / 2, a = -w / 2 + u0, b = -w / 2 + u1, lintel = Math.min(0.24, body - v1 - 0.02), out = material === "wood" ? 0.012 : 0.03, round = fine > 0 ? 0.01 : 0;
  if (lintel > 0.06) shape.soft(a - 0.2, v1, -z - out, b + 0.2, v1 + lintel, z + out, opening === "gate" && material !== "concrete" ? wood : stone, round, 0);
  if (opening === "window") {
    shape.soft(a - 0.08, v0 - 0.07, -z - 0.06, b + 0.08, v0 + 0.012, z + 0.06, stone, round, 0);
    const bar = 0.05, t = Math.min(0.03, z * 0.5), mid = (a + b) / 2, high = (v0 + v1) / 2;
    for (const [x0, y0, x1, y1] of [[a, v0, a + bar, v1], [b - bar, v0, b, v1], [a + bar, v0, b - bar, v0 + bar], [a + bar, v1 - bar, b - bar, v1], [mid - bar * 0.4, v0 + bar, mid + bar * 0.4, v1 - bar], [a + bar, high - bar * 0.4, b - bar, high + bar * 0.4]]) shape.box(x0, y0, -t, x1, y1, t, wood, { bottom: true });
    shape.screen([[a + bar, v0 + bar, 0], [b - bar, v0 + bar, 0], [b - bar, v1 - bar, 0], [a + bar, v1 - bar, 0]], [0, 0, 1]);
    return;
  }
  const deep = Math.min(z, 0.14), back = -z + Math.min(0.12, z);
  for (const [x0, x1] of [[a, a + JAMB], [b - JAMB, b]]) shape.box(x0, 0, back - deep * 0.55, x1, v1, back + deep * 0.55, wood, { bottom: true });
  shape.box(a + JAMB, v1 - JAMB, back - deep * 0.55, b - JAMB, v1, back + deep * 0.55, wood, { bottom: true });
  shape.box(a, -0.2, -z - 0.02, b, SILL - 0.006, z + 0.02, stone, { bottom: true });
}
