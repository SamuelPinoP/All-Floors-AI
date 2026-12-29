import * as THREE from "three";
import { chimney, DARK, doorIn, dormer, gableRoof, hipRoof, homeRoom, lantern, leaves, STEEL, wall, windowIn, WHITE, type Hole, type WindowLook } from "./parts";
import { houseKind, type houseFrame } from "./frames";
import { dice, type Plan } from "./plan";
import { groundFloor } from "./rooms";
import { paint, sidesOf, type Paint, type Point, type Shape, type Side } from "./shape";
import type { Wall } from "./wallSurfaces";

interface Style {
  /** The wall itself, and what the lowest part of it is made of. */
  main: Paint;
  foot: Paint;
  /** How far up the foot goes: a low plinth or the whole ground floor. */
  footHigh: "plinth" | "storey";
  beams: Paint | null;
  tiles: Paint;
  trim: Paint;
  shutters: Paint | null;
  door: Paint;
  ivy: boolean;
}

const SHUTTERS = ["#3f5f4e", "#3c556f", "#7d4032", "#51626a", "#5f6b4b"];
const DOORS = ["#2f4f46", "#7a2f28", "#2e4560", "#5b3b25", "#8a6a2c"];

function styleOf(plan: Plan): Style {
  const roll = dice(plan.seed), oak = paint("planks", "#5a4231"), stone = paint("stone", "#a99c86");
  const clay = paint("tiles", new THREE.Color("#a65b41").lerp(plan.trim, 0.35)), slate = paint("slate", "#565b61"), shingle = paint("slate", "#6b5547");
  const cream = WHITE, shutters = paint("planks", roll.pick(SHUTTERS)), door = paint("planks", roll.pick(DOORS));
  const body = (wall: Wall) => paint(wall, plan.body), base = { shutters, door, trim: cream, beams: null, ivy: false };
  if (plan.spooky) {
    const old = paint("planks", "#38332e");
    return {
      ...base, main: body(plan.wall ?? "plaster"), foot: paint("stone", "#5f5b54"), footHigh: "plinth", beams: null, tiles: paint("slate", "#34363a"),
      trim: old, shutters: null, door: paint("planks", roll.pick(["#3a231c", "#2c2a2b", "#4a2320"])), ivy: true,
    };
  }
  if (plan.wall) {
    return { ...base, main: body(plan.wall), foot: plan.wall === "brick" ? body("brick") : stone, footHigh: "plinth", tiles: plan.wall === "brick" ? slate : shingle, shutters: plan.wall === "brick" ? null : shutters };
  }
  const styles: Style[] = [
    { ...base, main: body("plaster"), foot: stone, footHigh: "storey", tiles: slate, ivy: true },
    { ...base, main: body("plaster"), foot: paint("stone", "#9d9384"), footHigh: "plinth", beams: oak, tiles: clay, trim: oak, shutters: null },
    { ...base, main: body("siding"), foot: paint("stone", "#8f8a82"), footHigh: "plinth", tiles: shingle },
    { ...base, main: body("plaster"), foot: paint("brick", "#a65a43"), footHigh: "storey", tiles: clay },
    { ...base, main: body("plaster"), foot: stone, footHigh: "plinth", tiles: clay, ivy: true },
  ];
  return styles[houseKind(plan)!];
}

/** Dark beams over plaster: posts, rails and braces. */
function timber(side: Side, v0: number, v1: number, holes: Hole[], look: Paint) {
  const out = 0.05, wide = 0.17;
  side.box(0, v0, 0, side.width, v0 + wide, out + 0.02, look);
  side.box(0, v1 - wide, 0, side.width, v1, out + 0.02, look);
  const free = (u: number) => holes.every((hole) => u + wide < hole.u0 - 0.02 || u > hole.u1 + 0.02), count = Math.max(2, Math.round(side.width / 1.25));
  for (let i = 0; i <= count; i++) {
    const u = (side.width - wide) * i / count;
    if (free(u)) side.box(u, v0 + wide, 0, u + wide, v1 - wide, out, look, { top: false, bottom: false });
  }
  for (const hole of holes) for (const u of [hole.u0 - wide, hole.u1]) side.box(u, v0 + wide, 0, u + wide, v1 - wide, out, look, { top: false, bottom: false });
}

export function raiseHouse(shape: Shape, plan: Plan, fine: number) {
  const roll = dice(plan.seed * 31 + 7), style = styleOf(plan), ground = groundFloor(plan).frame as ReturnType<typeof houseFrame>;
  const { over, w, d, z, alongX, span, rise, eave, step, storeys, tall, high, wide, bays: baysOn } = ground;
  const sides = sidesOf(shape, 0, 0, z, w, d), frame = plan.spooky ? paint("plain", "#4a453d") : style.beams ? paint("plain", "#efe9dc") : WHITE;

  sides.forEach((side, face) => {
    // A foot below ground too, so a house on a slope never floats.
    side.quad(0, -3, side.width, step, style.foot, 0.06);
    side.shape.face([side.at(0, step, 0.06), side.at(side.width, step, 0.06), side.at(side.width, step, 0), side.at(0, step, 0)], style.foot);
    const bays = baysOn(face);
    for (let storey = 0; storey < storeys; storey++) {
      const floor = step + storey * tall, low = floor + Math.min(0.92, tall * 0.33), holes: Hole[] = [], [entrance] = face === 0 && storey === 0 ? ground.doors : [];
      if (storey === 0) holes.push(...(entrance ? [entrance] : []), ...ground.windows[face]);
      else for (let bay = 0; bay < bays; bay++) {
        const u = side.width * (bay + 0.5) / bays;
        if (face !== 3 || !roll.chance(0.3)) holes.push({ u0: u - wide / 2, v0: low, u1: u + wide / 2, v1: low + high });
      }
      const stony = style.footHigh === "storey" && storey === 0, skin = stony ? style.foot : style.main;
      wall(side, 0, floor, side.width, floor + tall, holes, skin, 0.2, stony ? style.trim : skin);
      if (style.beams) timber(side, floor, Math.min(floor + tall, eave - 0.12), holes, style.beams);
      const look: WindowLook = {
        frame, panes: high > 1.1 ? [2, 3] : [2, 2], sill: style.beams ?? (stony ? paint("plain", "#d8d0c0") : style.trim), deep: 0.2,
        surround: style.beams ? undefined : stony ? paint("plain", "#d8d0c0") : style.trim, shutters: face === 0 && !style.beams ? style.shutters ?? undefined : undefined,
      };
      for (const hole of holes) if (hole !== entrance) windowIn(side, hole, look, homeRoom(hole, floor, tall - 0.2, roll), fine);
      if (plan.spooky && fine > 0) for (const hole of holes) if (hole !== entrance) { if (roll.chance(0.4)) boardUp(side, hole, roll); else if (face === 0) looseShutters(side, hole, roll); }
      if (entrance) porchAt(shape, side, entrance, style, step, fine);
      if (fine > 0 && face === 0 && style.shutters && storey > 0) for (const hole of holes) flowerBox(side, hole, roll);
    }
    if (rise && plan.roof === "gable" && (face % 2 === 1) === alongX) {
      side.gable(eave, rise, style.main);
      if (style.beams) side.box(0, eave - 0.1, 0, side.width, eave + 0.08, 0.08, style.beams);
      if (rise > 2) {
        const u = side.width / 2, hole = { u0: u - 0.42, v0: eave + rise * 0.24, u1: u + 0.42, v1: eave + rise * 0.24 + 0.95 };
        side.box(hole.u0 - 0.1, hole.v0 - 0.1, 0, hole.u1 + 0.1, hole.v1 + 0.1, 0.04, style.trim);
        windowIn(side, hole, { frame, panes: [2, 2], deep: -0.05 }, homeRoom(hole, eave, 2, roll), 0);
      }
    }
  });

  const pitch = { x: 0, z, w, d, eave, rise, over };
  const low = plan.roof === "hip" ? hipRoof(shape, pitch, style.tiles, style.trim) : gableRoof(shape, pitch, alongX, style.tiles, style.trim);
  if (fine > 0 && (alongX || plan.roof === "hip")) for (const side of [sides[0], sides[2]]) {
    const gutter = plan.spooky ? DARK : STEEL;
    side.box(-over, low - 0.13, over - 0.01, side.width + over, low, over + 0.11, gutter, { back: true });
    side.box(0.12, 0.2, 0, 0.21, low - 0.1, 0.09, gutter, { top: false });
  }
  if (plan.spooky && rise > 1.8 && w > 9 && (alongX || plan.roof === "hip")) {
    const tower = plan.roof === "gable";
    frontGables(shape, plan, ground, style, frame, tower ? [0.27] : [-0.25, 0.25], roll, fine);
    if (tower) turret(shape, plan, ground, style, frame, roll, fine);
  }
  const attic = !plan.spooky && alongX && plan.roof === "gable" && rise > 2.1 && (plan.rows > storeys || roll.chance(0.55));
  if (attic) {
    const count = Math.max(1, Math.min(plan.columns, Math.floor(w / 3.2))), up = 0.16, out = d / 2 * (1 - up) - 0.05;
    for (let i = 0; i < count; i++) {
      dormer(shape, w * ((i + 0.5) / count - 0.5), z + out, eave + rise * up, 1, { wall: style.beams ? style.main : style.main, tiles: style.tiles, frame, trim: style.trim }, roll, fine, (x, y, dz, dw, dd) => sidesOf(shape, x, y, dz, dw, dd));
    }
  }
  if (plan.height > 4.5) {
    const brick = plan.spooky ? paint("brick", "#4b3a36") : style.footHigh === "storey" ? style.foot : paint("brick", "#9a5a45"), end = (roll.chance(0.5) ? 1 : -1);
    if (alongX && plan.roof !== "hip") chimney(shape, end * (w / 2 - 0.9), z - span * 0.14, eave, plan.height + 0.55, brick);
    else chimney(shape, w * 0.13 * end, z - d * 0.12, eave, plan.height + 0.55, brick);
  }
  if (style.ivy && fine > 0) {
    const side = sides[roll.chance(0.5) ? 0 : 1], left = roll.chance(0.5), tones = (plan.spooky ? ["#4d4636", "#5a5040", "#3b372c", "#6a6048"] : ["#3d5a2b", "#4c6d33", "#5f8040", "#34502a"]).map((tone) => new THREE.Color(tone));
    const reach = side.width * 0.26;
    leaves(shape, fine > 1 ? 620 : 260, () => {
      const v = Math.pow(roll.roll(), 1.4) * eave * 0.96, spread = reach * (1.15 - v / eave) * (0.6 + 0.4 * Math.sin(v * 2.1)), u = Math.pow(roll.roll(), 1.5) * spread;
      return [side.at(left ? u : side.width - u, v, 0.05 + roll.roll() * 0.1), side.normal];
    }, 0.115, tones, roll);
  }
}

/** A board on a wall, with its middle at `u`, `v` and turned by `lean`. */
function plank(side: Side, u: number, v: number, half: number, high: number, lean: number, low: number, out: number, look: Paint) {
  const at = (s: number, t: number, o: number) => side.at(u + s * half * Math.cos(lean) - t * high * Math.sin(lean), v + s * half * Math.sin(lean) + t * high * Math.cos(lean), o);
  side.shape.face([at(-1, -1, out), at(1, -1, out), at(1, 1, out), at(-1, 1, out)], look, [[0, 0], [half * 2, 0], [half * 2, high * 2], [0, high * 2]]);
  side.shape.face([at(1, -1, low), at(-1, -1, low), at(-1, 1, low), at(1, 1, low)], look);
  for (const [a, b, c, d] of [[-1, 1, 1, 1], [1, -1, -1, -1], [1, 1, 1, -1], [-1, -1, -1, 1]]) side.shape.face([at(a, b, out), at(c, d, out), at(c, d, low), at(a, b, low)], look);
}

/** Rough boards nailed across a window, none of them straight. */
function boardUp(side: Side, { u0, u1, v0, v1 }: Hole, roll: ReturnType<typeof dice>) {
  const count = 2 + Math.round(roll.roll());
  for (let i = 0; i < count; i++) plank(side, (u0 + u1) / 2, v0 + (v1 - v0) * (i + 0.5) / count + roll.range(-0.08, 0.08), (u1 - u0) / 2 + 0.16, roll.range(0.08, 0.12), roll.range(-0.24, 0.24), 0.01, 0.045, paint("planks", roll.pick(["#5c5143", "#4b4236", "#6b6152"])));
}

/** Shutters that hang by one hinge, or are gone. */
function looseShutters(side: Side, { u0, u1, v0, v1 }: Hole, roll: ReturnType<typeof dice>) {
  const wide = (u1 - u0) * 0.24, look = paint("planks", "#2b2622");
  for (const way of [-1, 1]) if (roll.chance(0.8)) plank(side, way < 0 ? u0 - 0.15 - wide : u1 + 0.15 + wide, (v0 + v1) / 2 - 0.02, wide, (v1 - v0) / 2, roll.chance(0.4) ? way * roll.range(0.05, 0.13) : 0, 0.005, 0.045, look);
}

/** Steep gables that rise from the front wall into the roof, each with a tall window. */
function frontGables(shape: Shape, plan: Plan, { w, d, z, eave, rise, span }: ReturnType<typeof houseFrame>, style: Style, frame: Paint, spots: number[], roll: ReturnType<typeof dice>, fine: number) {
  const g = Math.min(4.8, w * 0.23), up = Math.min(1.5, rise * 0.3), peak = Math.min(g * 0.82, rise * 0.94 - up), run = Math.min(span / 2, (up + peak) / rise * span / 2) + 0.25, front = z + d / 2 + 0.04, mid = front - run / 2;
  for (const spot of spots) {
    const x = w * spot, sides = sidesOf(shape, x, 0, mid, g, run), u = g / 2, hole = { u0: u - 0.46, v0: eave + 0.1, u1: u + 0.46, v1: eave + up + peak * 0.36 };
    sides.slice(0, 2).concat(sides[3]).forEach((side, i) => wall(side, 0, i ? eave - 0.05 : eave - 0.3, side.width, eave + up, i ? [] : [{ ...hole, v1: eave + up }], style.main, 0.16, style.trim));
    // The window goes on up into the point of the gable, so the wall around it is made of three parts.
    const face = sides[0], v1 = hole.v1, slope = (v: number) => (eave + up + peak - v) / peak * g / 2, top = slope(v1);
    face.shape.face([face.at(0, eave + up), face.at(hole.u0, eave + up), face.at(hole.u0, v1), face.at(u - top, v1)], style.main, [[0, eave + up], [hole.u0, eave + up], [hole.u0, v1], [u - top, v1]], face.normal);
    face.shape.face([face.at(hole.u1, eave + up), face.at(g, eave + up), face.at(u + top, v1), face.at(hole.u1, v1)], style.main, [[hole.u1, eave + up], [g, eave + up], [u + top, v1], [hole.u1, v1]], face.normal);
    face.gable(v1, eave + up + peak - v1, style.main, u - top, u + top);
    windowIn(face, hole, { frame, panes: [2, 4], deep: 0.16, sill: style.trim, surround: style.trim }, homeRoom(hole, eave - 0.6, 3, roll), fine);
    if (fine > 0 && roll.chance(0.5)) boardUp(face, hole, roll);
    gableRoof(shape, { x, z: mid, w: g, d: run, eave: eave + up, rise: peak, over: 0.28 }, false, style.tiles, style.trim);
    shape.post(x, eave + up + peak, eave + up + peak + 0.7, front + 0.2, 0.03, DARK, 6, 0.008);
  }
}

/** A narrow tower that grows out of the front corner of an old house, over its rooms. */
function turret(shape: Shape, plan: Plan, { w, d, z, eave, tall }: ReturnType<typeof houseFrame>, style: Style, frame: Paint, roll: ReturnType<typeof dice>, fine: number) {
  const s = Math.min(3.3, w * 0.24), x = (-w + s) / 2 - 0.18, mid = z + (d - s) / 2 + 0.18, from = eave - Math.min(1.1, tall * 0.25), to = Math.max(eave + 2.1, plan.height * 0.84);
  sidesOf(shape, x, 0, mid, s, s).forEach((side, face) => {
    const u = s / 2, hole = { u0: u - 0.34, v0: to - 1.75, u1: u + 0.34, v1: to - 0.45 };
    // Two sides stand in front of the walls. The other two begin above the rooms.
    const foot = face === 0 || face === 3 ? from : eave - 0.05;
    wall(side, 0, foot, s, to, face === 0 || face === 3 || to - eave > 3 ? [hole] : [], style.main, 0.16, style.trim);
    if (face === 0 || face === 3 || to - eave > 3) windowIn(side, hole, { frame, panes: [1, 3], deep: 0.16, sill: style.trim }, homeRoom(hole, to - 2.4, 2.2, roll), fine);
    if (foot === from) side.box(-0.05, from - 0.14, -0.18, s + 0.05, from, 0.1, style.trim, { bottom: true });
    side.box(-0.05, to - 0.2, 0, s + 0.05, to, 0.07, style.trim);
  });
  const rise = s * 1.25;
  hipRoof(shape, { x, z: mid, w: s, d: s, eave: to, rise, over: 0.28 }, style.tiles, style.trim);
  shape.post(x, to + rise - 0.1, to + rise + 0.9, mid, 0.035, DARK, 6, 0.01);
}

function flowerBox(side: Side, hole: Hole, roll: ReturnType<typeof dice>) {
  side.box(hole.u0 - 0.02, hole.v0 - 0.27, 0.06, hole.u1 + 0.02, hole.v0 - 0.08, 0.28, paint("planks", "#6d4c35"), { back: true });
  const greens = ["#4c6d33", "#5f8040"].map((tone) => new THREE.Color(tone)), petals = [new THREE.Color(roll.pick(["#c8443c", "#d9798c", "#e6e0d2", "#d9a441", "#8a62a8"]))];
  const spot = (up: number): (() => [Point, Point]) => () => [side.at(roll.range(hole.u0, hole.u1), hole.v0 - 0.08 + roll.range(0, up), roll.range(0.08, 0.32)), [side.normal[0] * 0.6, 0.8, side.normal[2] * 0.6]];
  leaves(side.shape, 26, spot(0.12), 0.06, greens, roll);
  leaves(side.shape, 15, spot(0.2), 0.042, petals, roll);
}

function porchAt(shape: Shape, side: Side, hole: Hole, style: Style, step: number, fine: number) {
  const { u0, u1, v0, v1 } = hole, mid = (u0 + u1) / 2, stone = paint("stone", "#b3a994");
  doorIn(side, hole, style.door, style.trim, fine, { deep: 0.2 });
  side.box(u0 - 0.35, -1.5, 0, u1 + 0.35, v0, 0.85, stone);
  if (step > 0.2) side.box(u0 - 0.2, -1.5, 0.85, u1 + 0.2, v0 - step * 0.5, 1.15, stone);
  // A small roof over the door, on two brackets.
  const w = u1 - u0 + 0.7, out = 0.95, eave = v1 + 0.16, rise = 0.5, a = mid - w / 2, b = mid + w / 2, { at } = { at: side.at.bind(side) }, thick = 0.09;
  for (const [low, sign] of [[a, 1], [b, -1]] as const) {
    const eaveOut = at(low, eave, out), eaveIn = at(low, eave, 0), topOut = at(mid, eave + rise, out), topIn = at(mid, eave + rise, 0), down = (p: Point): Point => [p[0], p[1] - thick, p[2]];
    const slopeUv: [number, number][] = [[0, 0], [out, 0], [out, w * 0.6], [0, w * 0.6]];
    if (sign > 0) { shape.face([eaveIn, eaveOut, topOut, topIn], style.tiles, slopeUv); shape.face([down(eaveOut), down(eaveIn), down(topIn), down(topOut)], style.trim); shape.face([down(eaveIn), down(eaveOut), eaveOut, eaveIn], style.trim); shape.face([down(eaveOut), down(topOut), topOut, eaveOut], style.trim); }
    else { shape.face([eaveOut, eaveIn, topIn, topOut], style.tiles, slopeUv); shape.face([down(eaveIn), down(eaveOut), down(topOut), down(topIn)], style.trim); shape.face([down(eaveOut), down(eaveIn), eaveIn, eaveOut], style.trim); shape.face([down(topOut), down(eaveOut), eaveOut, topOut], style.trim); }
  }
  const oak = style.beams ?? style.trim;
  for (const u of [a + 0.12, b - 0.22]) {
    side.box(u, eave - 0.14, 0, u + 0.1, eave - 0.04, out - 0.06, oak);
    side.box(u, eave - 0.75, 0, u + 0.1, eave - 0.14, 0.1, oak);
    shape.face([at(u, eave - 0.62, 0.1), at(u + 0.1, eave - 0.62, 0.1), at(u + 0.1, eave - 0.14, 0.62), at(u, eave - 0.14, 0.62)], oak);
  }
  lantern(side, u1 + 0.32, v0 + 1.55);
  if (fine > 1) side.box(u0 + 0.1, v0, 0.05, u1 - 0.1, v0 + 0.02, 0.6, DARK);
}
