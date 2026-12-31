import type { SceneObject } from "../../types";
import type { Rect } from "./cuts";
import type { Block, Inside } from "./rooms";
import { dice, type Plan } from "./plan";
import { paint, type Paint, type Shape } from "./shape";
import * as THREE from "three";

/** One place where a lift stops: the middle of its cabin. Its door looks to the front of the building. */
export interface Stop {
  x: number;
  z: number;
  floor: number;
  /** How high the shaft is drawn there: up to the ceiling, or a little house on the roof. */
  high: number;
  /** What the button of the stop before says. */
  name: string;
  roof?: boolean;
}

/** The shaft from outside, how thick its walls are, and its door. */
export const SHAFT = { w: 2, d: 2.1, wall: 0.14, door: 1.06, tall: 2.12 };

export const shaftOf = ({ x, z }: Pick<Stop, "x" | "z">): Rect => ({ x0: x - SHAFT.w / 2, x1: x + SHAFT.w / 2, z0: z - SHAFT.d / 2, z1: z + SHAFT.d / 2 });
/** Where people wait for it. */
export const waitingAt = ({ x, z }: Pick<Stop, "x" | "z">): Rect => ({ x0: x - 0.62, x1: x + 0.62, z0: z + SHAFT.d / 2, z1: z + SHAFT.d / 2 + 1.15 });

/** The walls of a stop as boxes, with the door left open. */
export function shaftBlocks(stop: Stop): Block[] {
  const { x0, x1, z0, z1 } = shaftOf(stop), { wall, door, tall } = SHAFT, y0 = stop.floor - 0.1, y1 = stop.floor + stop.high, front = z1 - wall;
  return [
    { x0, x1, z0, z1: z0 + wall, y0, y1 }, { x0, x1: x0 + wall, z0, z1, y0, y1 }, { x0: x1 - wall, x1, z0, z1, y0, y1 },
    { x0, x1: stop.x - door / 2, z0: front, z1, y0, y1 }, { x0: stop.x + door / 2, x1, z0: front, z1, y0, y1 }, { x0, x1, z0, z1, y0: stop.floor + SHAFT.tall + 0.12, y1 },
  ];
}

const STEEL = paint("enamel", "#a9aeb1"), DARK = paint("plain", "#2b2d30"), LIGHT = new THREE.Color("#fff1d8");

/** The shaft at one stop, with the cabin in it. All of them look the same inside, so whoever rides stays in one cabin. */
export function raiseShaft(shape: Shape, stop: Stop, plan: Plan, fine: number, skin: Paint) {
  const { x0, x1, z0, z1 } = shaftOf(stop), { wall, door, tall } = SHAFT, { x, floor } = stop, top = floor + stop.high, a = x - door / 2, b = x + door / 2, lit = shape.shade, panel = paint("wood", dice(plan.seed * 83 + 7).pick(["#8b6a4a", "#6f5138", "#a98a63"]));
  // The outside of the shaft, and a steel frame around its door.
  shape.box(x0, floor, z0, x1, top, z0 + wall, skin, { top: false });
  for (const [low, high] of [[x0, x0 + wall], [x1 - wall, x1]]) shape.box(low, floor, z0 + wall, high, top, z1, skin, { top: false });
  for (const [low, high] of [[x0 + wall, a], [b, x1 - wall]]) shape.box(low, floor, z1 - wall, high, top, z1, skin, { top: false });
  shape.box(a, floor + tall, z1 - wall, b, top, z1, skin, { top: false, bottom: true });
  for (const [low, high] of [[a - 0.09, a], [b, b + 0.09]]) shape.box(low, floor, z1 - wall - 0.004, high, floor + tall + 0.09, z1 + 0.02, STEEL);
  shape.box(a, floor + tall, z1 - wall - 0.004, b, floor + tall + 0.09, z1 + 0.02, STEEL, { bottom: true });
  // Which floor it is, over the door, and the button beside it.
  shape.box(x - 0.16, floor + tall + 0.15, z1, x + 0.16, floor + tall + 0.28, z1 + 0.02, DARK, { bottom: true });
  shape.light([[x - 0.1, floor + tall + 0.18, z1 + 0.022], [x + 0.1, floor + tall + 0.18, z1 + 0.022], [x + 0.1, floor + tall + 0.25, z1 + 0.022], [x - 0.1, floor + tall + 0.25, z1 + 0.022]], new THREE.Color("#ffb45a"));
  shape.box(b + 0.16, floor + 1.0, z1, b + 0.26, floor + 1.2, z1 + 0.014, STEEL, { bottom: true });
  // The cabin has a light of its own.
  shape.shade = ([, y], [, ny]) => [0.45, 1.25 + (y - floor) * 0.12 + (ny > 0 ? 0.25 : 0)];
  const l = x0 + wall, r = x1 - wall, back = z0 + wall, front = z1 - wall, lid = floor + tall + 0.12;
  shape.face([[l, floor + 0.004, front], [r, floor + 0.004, front], [r, floor + 0.004, back], [l, floor + 0.004, back]], paint("tile", "#6f7274"), [[l, -front], [r, -front], [r, -back], [l, -back]]);
  shape.face([[a, floor + 0.004, z1], [b, floor + 0.004, z1], [b, floor + 0.004, front], [a, floor + 0.004, front]], STEEL);
  shape.face([[l, lid, back], [r, lid, back], [r, lid, front], [l, lid, front]], paint("plain", "#d9d9d6"));
  shape.light([[l + 0.35, lid - 0.004, back + 0.35], [r - 0.35, lid - 0.004, back + 0.35], [r - 0.35, lid - 0.004, front - 0.3], [l + 0.35, lid - 0.004, front - 0.3]], LIGHT);
  const lined = 0.012;
  for (let i = 0; i < 3; i++) shape.box(l + (r - l) * i / 3 + 0.01, floor + 0.12, back, l + (r - l) * (i + 1) / 3 - 0.01, lid - 0.06, back + lined, i === 1 ? paint("glass" as Paint["wall"] & "plain", "#c7d0d4") : panel, { back: false });
  for (const [side, low, high] of [[-1, l, l + lined], [1, r - lined, r]] as const) for (let i = 0; i < 2; i++) {
    const from = back + 0.02 + (front - back - 0.04) * i / 2, to = back + 0.02 + (front - back - 0.04) * (i + 1) / 2 - 0.02;
    shape.box(low, floor + 0.12, from, high, lid - 0.06, to, panel, { back: false });
    if (i === 0) shape.box(side < 0 ? l + 0.05 : r - 0.09, floor + 0.88, back + 0.1, side < 0 ? l + 0.09 : r - 0.05, floor + 0.92, front - 0.15, STEEL, { bottom: true });
  }
  for (const [low, high] of [[l, l + lined], [r - lined, r]]) shape.box(low, floor, back, high, floor + 0.12, front, STEEL, { back: false });
  shape.box(l, floor, back, r, floor + 0.12, back + lined, STEEL, { back: false });
  // The buttons are where whoever comes in finds them on the right.
  shape.box(r - 0.03, floor + 0.95, front - 0.42, r - lined, floor + 1.45, front - 0.2, STEEL, { bottom: true });
  for (let i = 0; i < (fine > 0 ? 3 : 1); i++) shape.light([[r - 0.034, floor + 1.05 + i * 0.12, front - 0.34], [r - 0.034, floor + 1.05 + i * 0.12, front - 0.28], [r - 0.034, floor + 1.11 + i * 0.12, front - 0.28], [r - 0.034, floor + 1.11 + i * 0.12, front - 0.34]], LIGHT);
  shape.shade = lit;
}

/** The buttons in a lift, as things that can be used in Play. Each takes whoever presses it to the next stop, and the last one back to the first. */
export function liftObjects(building: SceneObject, inside: Inside | null): SceneObject[] {
  const stops = inside?.stops ?? [], { position: [x, y, z], rotation_y } = building, cos = Math.cos(rotation_y), sin = Math.sin(rotation_y), at = (lx: number, ly: number, lz: number): [number, number, number] => [x + cos * lx + sin * lz, y + ly, z - sin * lx + cos * lz];
  return stops.map((stop, i): SceneObject => {
    const next = stops[(i + 1) % stops.length];
    return {
      id: `${building.id}/lift-${i}`, label: next.name, kind: "prop", category: "find", color: building.color, accent: building.accent, emissive: 0, rotation_y,
      position: at(stop.x + SHAFT.w / 2 - 0.3, stop.floor + 0.9, stop.z + 0.4), size: [0.1, 0.5, 0.3],
      parts: { rules: [{ when: "use", within: 1.3, do: [{ act: "play", sound: "bell" }, { act: "send_player", to: [...at(next.x, next.floor, next.z - 0.1), rotation_y + Math.PI] }] }] },
    };
  });
}
