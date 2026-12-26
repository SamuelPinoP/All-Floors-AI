import type { SceneObject } from "../../types";
import { JAMB } from "./parts";
import { CUT, insideOf, type Inside } from "./rooms";
import { paint, type LeafLook, type Shape } from "./shape";
import { planOf, type Look } from "./plan";

/** One leaf of a door, closed: the middle of its foot in the building's own metres. */
export interface Leaf {
  /** The door it belongs to, counted from the left. */
  door: number;
  kind: "leaf" | "glass" | "gate";
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  /** Where it turns, seen from outside. Without one it slides: sideways, or up for a gate. */
  hinge: "left" | "right" | null;
  /** Metres it slides to the right. */
  slide: number;
}

const THICK = 0.05;
const PLAIN: LeafLook = { leaf: paint("planks", "#7a5236"), metal: paint("plain", "#767b80"), fine: 1 };

/** Every leaf of a building's doors. Doors wider than one body have two leaves that slide apart, and gates go up. */
export function leavesOf({ doors, frame }: Inside, look: Look): Leaf[] {
  const front = frame.z + frame.d / 2;
  return doors.flatMap(({ kind, x, u0, u1, v0, v1 }, door): Leaf[] => {
    const deep = look === "apartments" && u1 - u0 < 1.2 ? 0.14 : CUT[look], z = front - deep + 0.055;
    if (kind === "gate") return [{ door, kind, x, y: v0, z: front - 0.14, w: u1 - u0, h: v1 - v0, d: 0.08, hinge: null, slide: 0 }];
    const wide = u1 - u0 - JAMB * 2, h = v1 - JAMB - 0.006 - v0, base = { door, kind, y: v0, z, h, d: THICK };
    if (wide <= 1.35) return [{ ...base, x, w: wide - 0.012, hinge: "left", slide: 0 }];
    return [-1, 1].map((side) => ({ ...base, x: x + side * wide / 4, w: wide / 2 - 0.008, hinge: null, slide: side * (wide / 2 - 0.05) }));
  });
}

/** Draws a leaf around the middle of its foot. The side that faces the room is lit like the room. */
export function raiseLeaf(shape: Shape, { kind, w, h, d, hinge, slide }: Leaf, { leaf, metal, fine }: LeafLook = PLAIN) {
  const x = w / 2, z = d / 2, r = fine > 0 ? 0.006 : 0, both = (draw: (side: 1 | -1) => void) => { shape.into("leaves", () => draw(1)); shape.into("backs", () => draw(-1)); };
  /** A part between two distances from the middle of the leaf, on one side of it. */
  const part = (side: 1 | -1, x0: number, y0: number, near: number, x1: number, y1: number, far: number, look = leaf, round = r, grain: 0 | 1 | 2 = 1) => shape.soft(x0, y0, side > 0 ? near : -far, x1, y1, side > 0 ? far : -near, look, round, grain);
  if (kind === "gate") {
    const strips = Math.max(4, Math.round(h / 0.6));
    both((side) => {
      for (let i = 0; i < strips; i++) part(side, -x, h * i / strips + 0.012, 0, x, h * (i + 1) / strips, z, leaf, r * 2, 0);
      part(side, -0.12, 0.62, z, 0.12, 0.66, z + 0.03, metal);
    });
    return;
  }
  // The handle is on the side that opens.
  const edge = hinge ? (hinge === "left" ? 1 : -1) : -Math.sign(slide), handle = edge * (x - (kind === "glass" ? 0.045 : 0.09)), [from, to] = kind === "glass" ? [0.85, 1.35] : [0.98, 1.02];
  if (kind === "glass") {
    const rim = 0.09, low = rim * 1.6;
    both((side) => { for (const [a, b, c, e] of [[-x, 0, -x + rim, h], [x - rim, 0, x, h], [-x + rim, 0, x - rim, low], [-x + rim, h - rim, x - rim, h]]) part(side, a, b, 0, c, e, z); });
    shape.into("leaves", () => shape.screen([[-x + rim, low, 0], [x - rim, low, 0], [x - rim, h - rim, 0], [-x + rim, h - rim, 0]], [0, 0, 1]));
  } else both((side) => {
    part(side, -x, 0, 0, x, h, z);
    if (fine > 0) for (const [low, high] of [[0.09, 0.43], [0.51, 0.93]]) part(side, -x + 0.12, h * low, z - 0.002, x - 0.12, h * high, z + 0.014, leaf, 0.01);
  });
  both((side) => {
    if (kind === "glass") {
      part(side, handle - 0.014, from, z + 0.03, handle + 0.014, to, z + 0.05, metal, 0.008);
      for (const y of [from + 0.04, to - 0.06]) part(side, handle - 0.01, y, z, handle + 0.01, y + 0.02, z + 0.04, metal, 0);
    } else {
      part(side, handle - 0.012, from, z, handle + 0.012, to, z + 0.05, metal, 0.004);
      part(side, Math.min(handle, handle - edge * 0.12) - 0.012, from + 0.006, z + 0.03, Math.max(handle, handle - edge * 0.12) + 0.012, to - 0.006, z + 0.05, metal, 0.007);
    }
  });
}

/** Draws every leaf where it hangs while it's closed. `each` is told when one is done. */
export function raiseLeaves(shape: Shape, inside: Inside, look: Look, each?: (leaf: number) => void) {
  leavesOf(inside, look).forEach((leaf, i) => {
    shape.within(leaf.x, leaf.y, leaf.z, 0, () => raiseLeaf(shape, leaf, shape.hung[leaf.door]));
    each?.(i);
  });
}

/** What a door of a building is filed under, next to doors that somebody placed. */
export const BUILDING_DOOR = "building door";
/** Names of a building's doors in Play. */
export const doorId = (building: string, leaf: number) => `${building}/door-${leaf}`;
/** The building a door belongs to and which of its leaves it is, or null for any other object. */
export function doorOf(id: string): { building: string; leaf: number } | null {
  const found = /^(.+)\/door-(\d+)$/.exec(id);
  return found ? { building: found[1], leaf: Number(found[2]) } : null;
}

/**
 * The doors of a building as objects that a game can open. Glass doors open by themselves for whoever comes near.
 * Others open when you use them or walk into them, and close once you're well away.
 */
export function doorObjects(building: SceneObject): SceneObject[] {
  const inside = insideOf(building);
  if (!inside) return [];
  const { position: [x, y, z], rotation_y } = building, cos = Math.cos(rotation_y), sin = Math.sin(rotation_y);
  return leavesOf(inside, planOf(building).look).map((leaf, i): SceneObject => {
    const automatic = leaf.kind === "glass";
    return {
      id: doorId(building.id, i), label: leaf.kind === "gate" ? "gate" : "door", kind: "prop", category: BUILDING_DOOR, color: building.color, accent: building.accent, emissive: 0, rotation_y,
      position: [x + cos * leaf.x + sin * leaf.z, y + leaf.y, z - sin * leaf.x + cos * leaf.z], size: [leaf.w, leaf.h, leaf.d],
      parts: {
        motion: leaf.hinge ? { way: "swing", hinge: leaf.hinge, angle: leaf.hinge === "left" ? 96 : -96, seconds: 0.8 }
          : { way: "slide", by: leaf.kind === "gate" ? [0, leaf.h, 0] : [leaf.slide, 0, 0], seconds: leaf.kind === "gate" ? 2.2 : 0.9 },
        rules: automatic ? [{ when: "near", within: 2.3, do: [{ act: "open" }] }, { when: "leave", within: 3.4, do: [{ act: "close" }] }]
          : [{ when: "use", within: 2, do: [{ act: "toggle" }] }, { when: "touch", do: [{ act: "open" }] }, { when: "leave", within: 9, do: [{ act: "close" }] }],
      },
    };
  });
}
