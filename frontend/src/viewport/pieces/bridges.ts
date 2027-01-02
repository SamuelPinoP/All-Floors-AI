import * as THREE from "three";
import type { SceneObject } from "../../types";
import type { Block } from "../buildings/rooms";
import type { Paint, Point, Shape } from "../buildings/shape";
import type { Piece } from "../streets/furniture";

// Bridges that stand by themselves (#550). The backend knows the same words and measures (engines/bridges.py).
export type BridgeKind = "wood" | "stone" | "steel" | "rope";
export const KINDS: Record<BridgeKind, { label: string; color: string; wide: number }> = {
  wood: { label: "Wood", color: "#8a6440", wide: 2.6 }, stone: { label: "Stone", color: "#a39c8e", wide: 4 },
  steel: { label: "Steel", color: "#7d8a93", wide: 5 }, rope: { label: "Rope", color: "#7a5c3c", wide: 1.6 },
};
/** Metres: from the ground to the deck at its ends, and from the deck to the top of the railing. */
export const DECK = 0.14, RAIL = 1.05;
/** How far its feet go down, so they stand on the bed of any river. */
const DEEP = 14;

export const isBridge = (object: Pick<SceneObject, "kind" | "asset">) => object.kind === "prop" && object.asset?.archetype === "bridge";

export interface BridgePlan {
  material: BridgeKind;
  /** Length, height with its railing, and width. */
  w: number; h: number; d: number;
  /** How much higher its right end is than its left one. */
  fall: number;
  /** How far the middle is over the line between its ends. Below zero for ropes, which hang. */
  rise: number;
}

export function planBridge([w, h, d]: SceneObject["size"], params: Record<string, unknown>): BridgePlan {
  const material = Object.hasOwn(KINDS, String(params.material)) ? params.material as BridgeKind : "wood", fall = typeof params.fall === "number" ? params.fall : 0;
  const spare = Math.max(0, h - DECK - RAIL - Math.abs(fall));
  return { material, w, h, d, fall, rise: material === "rope" ? -spare : spare };
}

/** How high feet stand on it, `x` metres right of its middle, over the ground at its left end. */
export function deckAt({ w, fall, rise }: BridgePlan, x: number): number {
  const t = Math.min(1, Math.max(-1, x / (w / 2)));
  return DECK + fall * (t + 1) / 2 + rise * (1 - t * t);
}

/** What feet stand on, and the railings that stop them, in pieces that follow its curve. */
export function bridgeBlocks(plan: BridgePlan): { blocks: Block[]; floors: Block[] } {
  const { w, d } = plan, count = Math.max(1, Math.ceil(w / 0.8)), step = w / count, floors: Block[] = [], blocks: Block[] = [], z = d / 2;
  for (let i = 0; i < count; i++) {
    const x0 = -w / 2 + step * i, x1 = x0 + step, y1 = deckAt(plan, (x0 + x1) / 2);
    floors.push({ x0, x1, z0: -z, z1: z, y0: y1 - 0.3, y1 });
    for (const s of [-1, 1]) blocks.push({ x0, x1, z0: s > 0 ? z - 0.12 : -z, z1: s > 0 ? z : -z + 0.12, y0: y1, y1: y1 + RAIL });
  }
  return { blocks, floors };
}

/** One bridge, from its left bank to its right one. */
export function raiseBridge(shape: Shape, { w, h, d, body, fine, params }: Piece) {
  const plan = planBridge([w, h, d], params), z = d / 2, high = (x: number) => deckAt(plan, x);
  const tone = (wall: Paint["wall"], light: number, other?: string, mix = 0.5): Paint => ({ wall, colour: (other ? body.clone().lerp(new THREE.Color(other), mix) : body.clone()).multiplyScalar(light) });
  /** Calls `make` for parts of the length, each about `long` metres. */
  const along = (long: number, make: (x0: number, x1: number, i: number, count: number) => void) => {
    const count = Math.max(1, Math.round(w / long));
    for (let i = 0; i < count; i++) make(-w / 2 + w * i / count, -w / 2 + w * (i + 1) / count, i, count);
  };
  /** A bar that follows the deck, `y0` to `y1` over it. */
  const bar = (long: number, y0: number, y1: number, z0: number, z1: number, look: Paint) => along(long, (x0, x1) => {
    const a = high(x0), b = high(x1), at = (x: number, y: number, side: number): Point => [x, y, side];
    shape.face([at(x0, a + y0, z1), at(x1, b + y0, z1), at(x1, b + y1, z1), at(x0, a + y1, z1)], look);
    shape.face([at(x1, b + y0, z0), at(x0, a + y0, z0), at(x0, a + y1, z0), at(x1, b + y1, z0)], look);
    shape.face([at(x0, a + y1, z1), at(x1, b + y1, z1), at(x1, b + y1, z0), at(x0, a + y1, z0)], look);
    shape.face([at(x0, a + y0, z0), at(x1, b + y0, z0), at(x1, b + y0, z1), at(x0, a + y0, z1)], look);
  });
  const ends = (y0: number, y1: number, look: Paint) => {
    for (const s of [-1, 1]) {
      const x = s * w / 2, y = high(x), a: Point = [x, y + y0, z * s], b: Point = [x, y + y0, -z * s];
      shape.face([a, b, [x, y + y1, -z * s], [x, y + y1, z * s]], look);
    }
  };
  const smooth = fine > 0 ? 0.8 : 2.5;

  if (plan.material === "stone") {
    const stone = tone("stone", 1), slab = tone("slabs", 1, "#b5afa2", 0.4), dark = tone("stone", 0.7), arches = Math.max(1, Math.round(w / 13)), span = w / arches, pier = Math.min(1.1, span * 0.16);
    /** Under the deck: open arches between feet of stone. */
    const under = (x: number) => {
      const from = ((x + w / 2) % span + span) % span - span / 2, half = span / 2 - pier / 2, u = Math.abs(from) / half;
      const crown = high(x) - 0.45;
      return u >= 1 ? -DEEP : Math.max(-DEEP, crown - Math.min(half, 6) * (1 - Math.sqrt(1 - u * u)) - (u > 0.985 ? DEEP : 0));
    };
    const count = Math.max(8, Math.round(w / (fine > 0 ? 0.4 : 1)));
    for (let i = 0; i < count; i++) {
      const x0 = -w / 2 + w * i / count, x1 = x0 + w / count, a = high(x0) - 0.02, b = high(x1) - 0.02, u0 = under(x0 + 1e-4), u1 = under(x1 - 1e-4), long = x1 - x0;
      const uv = (low0: number, low1: number): [number, number][] => [[x0, low0], [x1, low1], [x1, b], [x0, a]];
      shape.face([[x0, u0, z], [x1, u1, z], [x1, b, z], [x0, a, z]], stone, uv(u0, u1));
      shape.face([[x1, u1, -z], [x0, u0, -z], [x0, a, -z], [x1, b, -z]], stone, [[x1, u1], [x0, u0], [x0, a], [x1, b]]);
      shape.face([[x0, u0, -z], [x1, u1, -z], [x1, u1, z], [x0, u0, z]], dark, [[0, 0], [Math.hypot(long, u1 - u0), 0], [Math.hypot(long, u1 - u0), d], [0, d]]);
    }
    for (const s of [-1, 1]) shape.face([[s * w / 2, -DEEP, z * s], [s * w / 2, -DEEP, -z * s], [s * w / 2, high(s * w / 2), -z * s], [s * w / 2, high(s * w / 2), z * s]], stone);
    bar(smooth, -0.06, 0, -z + 0.28, z - 0.28, slab);
    for (const s of [-1, 1]) {
      const [z0, z1] = s > 0 ? [z - 0.3, z] : [-z, -z + 0.3];
      bar(smooth, -0.05, RAIL - 0.12, z0, z1, stone);
      bar(smooth, RAIL - 0.12, RAIL, z0 - 0.05, z1 + 0.05, slab);
      for (const x of [-w / 2 + 0.25, w / 2 - 0.25]) shape.soft(x - 0.28, high(x) - 0.1, z0 - 0.09, x + 0.28, high(x) + RAIL + 0.22, z1 + 0.09, slab, fine > 0 ? 0.02 : 0);
    }
    return;
  }
  const rope = plan.material === "rope", steel = plan.material === "steel";
  if (steel) {
    const metal = tone("enamel", 1), road = tone("concrete", 0.62, "#3c3f44", 0.8), pillar = tone("concrete", 1, "#b3b1ab", 0.85);
    bar(smooth * 2, -0.14, 0, -z, z, road);
    ends(-0.14, 0, road);
    for (const s of [-0.72, 0.72]) { bar(smooth * 2, -0.75, -0.14, z * s - 0.09, z * s + 0.09, metal); bar(smooth * 2, -0.8, -0.72, z * s - 0.2, z * s + 0.2, metal); }
    along(18, (x0, _, i) => { if (i) for (const s of [-0.72, 0.72]) shape.box(x0 - 0.35, -DEEP, z * s - 0.35, x0 + 0.35, high(x0) - 0.75, z * s + 0.35, pillar, { bottom: true }); });
    for (const s of [-1, 1]) {
      const at = s * (z - 0.07);
      along(2, (x0, x1, i, count) => { for (const x of i === count - 1 ? [x0, x1] : [x0]) shape.box(x - 0.04, high(x) - 0.1, at - 0.04, x + 0.04, high(x) + RAIL, at + 0.04, metal, { bottom: true }); });
      for (const y of fine > 0 ? [0.3, 0.55, 0.8] : [0.55]) bar(smooth * 2, y, y + 0.03, at - 0.015, at + 0.015, metal);
      bar(smooth * 2, RAIL - 0.05, RAIL, at - 0.05, at + 0.05, metal);
    }
    return;
  }
  // Planks across, one beside the other. From far away they are one floor.
  const board = tone("planks", 1), dark = tone("planks", 0.7), cord: Paint = { wall: "planks", colour: new THREE.Color("#a58a5c") };
  if (fine > 0) along(0.24, (x0, x1, i) => {
    const y = (high(x0) + high(x1)) / 2, odd = ((i * 7919) % 11) / 11;
    shape.box(x0 + 0.012, y - 0.055, -z + 0.02 + odd * 0.04, x1 - 0.012, y, z - 0.02 - ((i * 104729) % 7) / 7 * 0.04, { ...board, colour: board.colour.clone().multiplyScalar(0.86 + odd * 0.22) });
  });
  else { bar(smooth, -0.055, 0, -z, z, board); ends(-0.055, 0, board); }
  for (const s of [-1, 1]) {
    const at = s * (z - 0.06);
    if (rope) {
      bar(smooth, -0.1, -0.055, at - 0.025, at + 0.025, cord);
      for (const y of fine > 0 ? [0.5, RAIL - 0.04] : [RAIL - 0.04]) bar(smooth, y, y + 0.04, at - 0.02, at + 0.02, cord);
      if (fine > 0) along(1.1, (x0, _, i) => { if (i) shape.box(x0 - 0.012, high(x0) - 0.08, at - 0.012, x0 + 0.012, high(x0) + RAIL - 0.03, at + 0.012, cord, { bottom: true }); });
      for (const x of [-w / 2 + 0.1, w / 2 - 0.1]) shape.soft(x - 0.1, -DEEP * 0.2, at - 0.1, x + 0.1, high(x) + RAIL + 0.35, at + 0.1, dark, 0.02);
      continue;
    }
    bar(smooth, -0.33, -0.055, at - 0.14 * s - 0.08, at - 0.14 * s + 0.08, dark);
    along(1.8, (x0, x1, i, count) => { for (const x of i === count - 1 ? [x0, x1] : [x0]) shape.box(x - 0.055, high(x) - 0.3, at - 0.055, x + 0.055, high(x) + RAIL, at + 0.055, dark, { bottom: true }); });
    bar(smooth, 0.48, 0.58, at - 0.025, at + 0.025, board);
    bar(smooth, RAIL - 0.06, RAIL + 0.01, at - 0.08, at + 0.08, board);
    along(4.5, (x0, _, i) => { if (i) shape.box(x0 - 0.13, -DEEP, at - 0.14 * s - 0.13, x0 + 0.13, high(x0) - 0.33, at - 0.14 * s + 0.13, dark, { bottom: true }); });
  }
  if (!rope) along(4.5, (x0, _, i) => { if (i) shape.box(x0 - 0.1, high(x0) - 0.52, -z + 0.1, x0 + 0.1, high(x0) - 0.33, z - 0.1, dark); });
}
