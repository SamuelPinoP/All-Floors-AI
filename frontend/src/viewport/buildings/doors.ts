import type { SceneObject } from "../../types";
import { isWall, wallLeaves } from "../pieces/walls";
import { SHAFT } from "./lifts";
import { JAMB } from "./parts";
import { CUT, insideOf, type Inside } from "./rooms";
import { paint, type LeafLook, type Shape } from "./shape";
import { planOf, type Look } from "./plan";

/** One leaf of a door, closed: the middle of its foot in the building's own metres. */
export interface Leaf {
  /** The door it belongs to, counted from the left. */
  door: number;
  kind: "leaf" | "glass" | "gate" | "lift" | "boards";
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  /** Where it turns, seen from outside. Without one it slides: sideways, or up for a gate. */
  hinge: "left" | "right" | null;
  /** Quarter turns from the front of the building to the way it looks out. */
  turn?: 0 | 1 | 2 | 3;
  /** Metres it slides to the right. */
  slide: number;
}

const THICK = 0.05;
/** The way each wall looks: front, right, back and left. */
const OUT = [[0, 1], [1, 0], [0, -1], [-1, 0]];
const STEELY = paint("enamel", "#a9aeb1");
const PLAIN: LeafLook = { leaf: paint("planks", "#7a5236"), metal: paint("plain", "#767b80"), fine: 1 };

/** Every leaf of a building's doors. Doors wider than one body have two leaves that slide apart, and gates go up. */
export function leavesOf({ doors, frame }: Inside, look: Look): Leaf[] {
  const front = frame.z + frame.d / 2;
  return doors.flatMap(({ kind, x, z: middle, u0, u1, v0, v1, wall }, door): Leaf[] => {
    if (kind === "lift") return [-1, 1].map((side) => ({ door, kind, x: x + side * (u1 - u0) / 4, y: v0, z: middle - SHAFT.wall / 2, w: (u1 - u0) / 2 - 0.004, h: v1 - v0 - 0.006, d: THICK, hinge: null, slide: side * ((u1 - u0) / 2 - 0.04) }));
    if (wall !== undefined) {
      // One onto a roof or a terrace: a single leaf a little way into its wall.
      const [dx, dz] = OUT[wall], deep = CUT[look] - 0.055;
      return [{ door, kind: "leaf", x: x - dx * deep, y: v0, z: middle - dz * deep, w: u1 - u0 - JAMB * 2 - 0.012, h: v1 - JAMB - 0.006 - v0, d: THICK, hinge: "left", turn: wall, slide: 0 }];
    }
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
  if (kind === "lift") {
    both((side) => {
      part(side, -x, 0, 0, x, h, z, STEELY, r, 1);
      if (fine > 0) part(side, -x + 0.05, 0.1, z, x - 0.05, h - 0.1, z + 0.006, { ...STEELY, colour: STEELY.colour.clone().multiplyScalar(0.92) }, 0.003, 1);
    });
    return;
  }
  if (kind === "boards") {
    // Upright planks held together by two ledges and a brace, with iron straps to the hinge.
    const count = Math.max(2, Math.round(w / 0.17)), step = w / count, grip = hinge === "left" ? 1 : -1, dark = { ...leaf, colour: leaf.colour.clone().multiplyScalar(0.8) };
    both((side) => {
      // Behind the planks, so that no light comes through between them.
      part(side, -x + 0.004, 0.004, 0, x - 0.004, h - 0.004, z * 0.25, dark, 0);
      for (let i = 0; i < count; i++) part(side, -x + step * i + 0.003, 0, 0, -x + step * (i + 1) - 0.003, h, z * 0.6, { ...leaf, colour: leaf.colour.clone().multiplyScalar(0.94 + ((i * 5) % 4) * 0.035) });
      for (const v of [0.14, 0.76]) {
        if (side < 0) part(side, -x + 0.02, h * v, z * 0.6, x - 0.02, h * v + 0.13, z * 1.5, dark, r, 0);
        else part(side, grip > 0 ? -x : -x + w * 0.22, h * v + 0.04, z * 0.6, grip > 0 ? x - w * 0.22 : x, h * v + 0.09, z * 0.85, metal, 0, 0);
      }
      part(side, grip * (x - 0.1) - 0.016, h * 0.46, z * 0.6, grip * (x - 0.1) + 0.016, h * 0.46 + 0.2, z + 0.035, metal, 0.006);
    });
    if (fine > 0) shape.into("backs", () => {
      const [y0, y1] = [h * 0.14 + 0.13, h * 0.76], a = -grip * (x - 0.06), b = grip * (x - 0.06), wide = 0.06, at = -z * 1.3;
      const corners: [number, number, number][] = [[a - wide, y0, at], [a + wide, y0, at], [b + wide, y1, at], [b - wide, y1, at]];
      shape.face([corners[1], corners[0], corners[3], corners[2]], dark);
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

/** Every leaf that hangs in an object: in a building's doors, or in a wall's door or gate. */
export function hungIn(object: SceneObject): Leaf[] {
  if (isWall(object)) return wallLeaves(object);
  const inside = insideOf(object);
  return inside ? leavesOf(inside, planOf(object).look) : [];
}

/** Draws every leaf where it hangs while it's closed. `each` is told when one is done. */
export function raiseLeaves(shape: Shape, leaves: Leaf[], each?: (leaf: number) => void) {
  leaves.forEach((leaf, i) => {
    shape.within(leaf.x, leaf.y, leaf.z, (leaf.turn ?? 0) * Math.PI / 2, () => raiseLeaf(shape, leaf, shape.hung[leaf.door]));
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
  const leaves = hungIn(building);
  const { position: [x, y, z], rotation_y } = building, cos = Math.cos(rotation_y), sin = Math.sin(rotation_y);
  return leaves.map((leaf, i): SceneObject => {
    const automatic = leaf.kind === "glass" || leaf.kind === "lift";
    return {
      id: doorId(building.id, i), label: leaf.kind === "gate" || leaf.kind === "boards" && leaves.length > 1 ? "gate" : "door", kind: "prop", category: BUILDING_DOOR, color: building.color, accent: building.accent, emissive: 0, rotation_y: rotation_y + (leaf.turn ?? 0) * Math.PI / 2,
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
