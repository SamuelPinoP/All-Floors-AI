import * as THREE from "three";
import { airBrick, bell, flue, free, letterBox, mat, meterBox, numberPlate, scraper, spot, tap } from "./fittings";
import { cornerBricks, dressed, jambBricks, quoins, soldiers, stoneFrame } from "./masonry";
import { chimney, DARK, doorIn, dormer, downpipe, gableRoof, gutter, hipRoof, homeRoom, lantern, leaves, STEEL, wall, windowIn, WHITE, type Hole, type WindowLook } from "./parts";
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
function timber(side: Side, v0: number, v1: number, holes: Hole[], look: Paint, close: boolean) {
  const out = 0.05, wide = 0.17;
  const beam = (a: number, b: number, c: number, d: number, far: number, post = false) => {
    if (close) side.soft(a, b, 0, c, d, far, look, 0.016, post ? "v" : "u");
    else side.box(a, b, 0, c, d, far, look, { top: !post, bottom: !post });
  };
  // Those that lie go around the corners of the house.
  beam(-out - 0.02, v0, side.width + out + 0.02, v0 + wide, out + 0.02);
  beam(-out - 0.02, v1 - wide, side.width + out + 0.02, v1, out + 0.02);
  const open = (u: number) => holes.every((hole) => u + wide < hole.u0 - 0.02 || u > hole.u1 + 0.02), count = Math.max(2, Math.round(side.width / 1.25));
  for (let i = 0; i <= count; i++) {
    const u = (side.width - wide) * i / count;
    if (open(u)) beam(u, v0 + wide, u + wide, v1 - wide, out, true);
  }
  for (const hole of holes) for (const u of [hole.u0 - wide, hole.u1]) {
    beam(u, v0 + wide, u + wide, v1 - wide, out, true);
    // Pegs of oak hold the joints.
    side.shape.near(() => { for (const v of [v0 + wide / 2, v1 - wide / 2]) for (const way of [-1, 1]) side.boss(u + wide / 2 + way * 0.035, v + way * 0.03, out + 0.018, out + 0.028, 0.011, { ...look, colour: look.colour.clone().multiplyScalar(1.25) }, 8); });
  }
}

export function raiseHouse(shape: Shape, plan: Plan, fine: number) {
  const roll = dice(plan.seed * 31 + 7), style = styleOf(plan), ground = groundFloor(plan).frame as ReturnType<typeof houseFrame>;
  const { over, w, d, z, alongX, span, rise, eave, step, storeys, tall, high } = ground;
  const sides = sidesOf(shape, 0, 0, z, w, d), frame = plan.spooky ? paint("plain", "#4a453d") : style.beams ? paint("plain", "#efe9dc") : WHITE;

  const cut = dressed(plan.spooky ? "#7d786e" : "#cfc6b2"), number = 1 + plan.seed % 98;
  if (fine > 1) for (const side of sides) side.round = 0.03;

  sides.forEach((side, face) => {
    // A foot below ground too, so a house on a slope never floats. It goes around the corners.
    side.quad(-0.06, -3, side.width + 0.06, step, style.foot, 0.06);
    if (fine > 1) side.soft(-0.075, step - 0.055, -0.02, side.width + 0.075, step + 0.012, 0.075, cut, 0.02);
    else side.shape.face([side.at(-0.06, step, 0.06), side.at(side.width + 0.06, step, 0.06), side.at(side.width, step, 0), side.at(0, step, 0)], style.foot);
    for (let storey = 0; storey < storeys; storey++) {
      const floor = step + storey * tall, holes: Hole[] = [], [entrance] = face === 0 && storey === 0 ? ground.doors : [];
      if (storey === 0) holes.push(...(entrance ? [entrance] : []), ...ground.windows[face]);
      else holes.push(...ground.up[storey - 1].windows[face]);
      const stony = style.footHigh === "storey" && storey === 0, skin = stony ? style.foot : style.main, close = storey === 0 && fine > 1, top = Math.min(floor + tall, eave - 0.02);
      wall(side, 0, floor, side.width, floor + tall, holes, skin, 0.2, stony && skin.wall !== "brick" ? cut : skin);
      if (style.beams) timber(side, floor, Math.min(floor + tall, eave - 0.12), holes, style.beams, close);
      // Masons end their walls with something stronger than the rest: whole bricks, cut stone, or a board on each side.
      const masonry = skin.wall === "brick" ? "brick" : skin.wall === "stone" ? "stone" : null;
      if (close) cornerBricks(side, floor, top, skin);
      if (masonry === "stone" && fine > 0) quoins(side, floor + (close ? 0.012 : 0), top, cut);
      if (skin.wall === "siding" && fine > 0) side.soft(-0.024, floor + 0.01, -0.1, 0.1, top, 0.024, style.trim, 0.008, "v", true);
      const look: WindowLook = {
        frame, panes: high > 1.1 ? [2, 3] : [2, 2], sill: style.beams ?? (masonry ? cut : style.trim), deep: 0.2, close,
        surround: style.beams || masonry && fine > 0 ? undefined : masonry ? cut : style.trim, shutters: face === 0 && !style.beams ? style.shutters ?? undefined : undefined,
      };
      for (const hole of holes) {
        if (masonry === "brick" && fine > 0) { soldiers(side, hole, skin); if (close) jambBricks(side, hole, skin); }
        if (masonry === "stone" && fine > 0) stoneFrame(side, hole, cut, false);
        if (hole !== entrance) windowIn(side, hole, look, homeRoom(hole, floor, tall - 0.2, roll), fine);
      }
      if (plan.spooky && fine > 0) for (const hole of holes) if (hole !== entrance) { if (roll.chance(0.4)) boardUp(side, hole, roll); else if (face === 0) looseShutters(side, hole, roll); }
      if (entrance) porchAt(shape, side, entrance, style, step, fine, cut);
      if (storey === 0) shape.near(() => atTheWall(side, face, holes, entrance, style, step, number, style.shutters !== null && !style.beams));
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
    const metal = plan.spooky || style.beams ? DARK : STEEL, r = 0.058, v = low - 0.045, o = over + r - 0.004;
    gutter(side, -over, side.width + over, v, o, r, metal, fine > 1 ? 7 : 4);
    downpipe(side, 0.24, v - r + 0.01, o, metal, fine, 0.075, step + tall);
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

/** What people use on the walls of their street floor: by the door, and around the corner. */
function atTheWall(side: Side, face: number, holes: Hole[], entrance: Hole | undefined, style: Style, step: number, number: number, shutters: boolean) {
  const beside = shutters && face === 0 ? 0.7 : style.beams ? 0.25 : 0.24, v = step + 1.05;
  if (entrance) {
    const left = entrance.u0 - 0.5, right = entrance.u1 + 0.17;
    if (free(side, holes.filter((hole) => hole !== entrance), left - 0.22, v, left + 0.22, v + 0.7, beside)) {
      letterBox(side, left, v, { ...style.door, wall: "enamel", colour: style.door.colour.clone().multiplyScalar(0.8) });
      numberPlate(side, left, v + 0.5, number);
    } else numberPlate(side, (entrance.u0 + entrance.u1) / 2, entrance.v1 - 0.16, number, 0.08);
    bell(side, right, step + 1.18);
    scraper(side, entrance.u0 - 0.55, 0, 0.5);
  }
  const at = (places: number[], wide: number, low: number, high: number) => spot(side, holes, places.map((share) => share * side.width), wide, step + low, step + high, beside);
  for (const places of [[0.22, 0.3, 0.14], [0.76, 0.68, 0.86]]) {
    const u = at(places, 0.24, 0.1, 0.3);
    if (u !== null && !(entrance && u > entrance.u0 - 1.1 && u < entrance.u1 + 0.5)) airBrick(side, u, step + 0.2);
  }
  if (face === 1) {
    const u = at([0.12, 0.2, 0.5], 0.9, 0.3, 0.7), box = at([0.38, 0.5, 0.62, 0.86], 0.5, 0.35, 0.98);
    if (u !== null) tap(side, u, step + 0.55);
    if (box !== null && box !== u) meterBox(side, box, step + 0.66);
  }
  if (face === 2) { const u = at([0.35, 0.5, 0.65], 0.25, 1.75, 2.05); if (u !== null) flue(side, u, step + 1.9); }
}

/** A board that leans from `from` to `to`, both along and up the wall at its top edge, `deep` high and between two distances out of it. */
function slant(side: Side, from: [number, number], to: [number, number], deep: number, o0: number, o1: number, look: Paint) {
  const [[a, b], [c, d]] = from[0] < to[0] ? [from, to] : [to, from], long = Math.hypot(c - a, d - b), at = (right: boolean, low: number, o: number) => side.at(right ? c : a, (right ? d : b) - low, o), { shape } = side;
  shape.face([at(false, deep, o1), at(true, deep, o1), at(true, 0, o1), at(false, 0, o1)], look, [[0, 0], [long, 0], [long, deep], [0, deep]]);
  shape.face([at(true, deep, o0), at(false, deep, o0), at(false, 0, o0), at(true, 0, o0)], look, [[0, 0], [long, 0], [long, deep], [0, deep]]);
  shape.face([at(false, deep, o0), at(true, deep, o0), at(true, deep, o1), at(false, deep, o1)], look);
  shape.face([at(false, 0, o1), at(true, 0, o1), at(true, 0, o0), at(false, 0, o0)], look);
  shape.face([at(false, deep, o0), at(false, deep, o1), at(false, 0, o1), at(false, 0, o0)], look);
  shape.face([at(true, deep, o1), at(true, deep, o0), at(true, 0, o0), at(true, 0, o1)], look);
}

function porchAt(shape: Shape, side: Side, hole: Hole, style: Style, step: number, fine: number, cut: Paint) {
  const { u0, u1, v0, v1 } = hole, mid = (u0 + u1) / 2, close = fine > 1;
  doorIn(side, hole, style.door, style.trim, fine, { deep: 0.2, close });
  // Each step is a slab of stone that stands out a little over what carries it.
  const tread = (out: number, wide: number, top: number) => {
    if (!close) { side.box(u0 - wide, -1.5, out - 0.85, u1 + wide, top, out, cut); return; }
    side.box(u0 - wide, -1.5, 0, u1 + wide, top - 0.055, out - 0.03, style.foot, { top: false });
    side.soft(u0 - wide - 0.02, top - 0.06, 0, u1 + wide + 0.02, top, out, cut, 0.018);
  };
  tread(0.85, 0.35, v0);
  if (step > 0.2) tread(1.15, 0.2, v0 - step * 0.5);
  // A small roof over the door, on two brackets.
  const w = u1 - u0 + 0.7, out = 0.95, eave = v1 + 0.16, rise = 0.5, a = mid - w / 2, b = mid + w / 2, { at } = { at: side.at.bind(side) }, thick = 0.09;
  for (const [low, sign] of [[a, 1], [b, -1]] as const) {
    const eaveOut = at(low, eave, out), eaveIn = at(low, eave, 0), topOut = at(mid, eave + rise, out), topIn = at(mid, eave + rise, 0), down = (p: Point): Point => [p[0], p[1] - thick, p[2]];
    const long = Math.hypot(w / 2, rise), slopeUv: [number, number][] = [[0, 0], [out, 0], [out, long], [0, long]];
    // Its lining is made of boards that run out from the wall.
    const lining: Paint = close ? { wall: "planks", colour: style.trim.colour } : style.trim, boards: [number, number][] = [[0, out], [0, 0], [long, 0], [long, out]];
    if (sign > 0) {
      shape.face([eaveIn, eaveOut, topOut, topIn], style.tiles, slopeUv);
      shape.face([down(eaveOut), down(eaveIn), down(topIn), down(topOut)], lining, boards);
      shape.face([down(eaveIn), down(eaveOut), eaveOut, eaveIn], style.trim);
      shape.face([down(eaveOut), down(topOut), topOut, eaveOut], style.trim);
    } else {
      shape.face([eaveOut, eaveIn, topIn, topOut], style.tiles, slopeUv);
      shape.face([down(eaveIn), down(eaveOut), down(topOut), down(topIn)], lining, [boards[1], boards[0], boards[3], boards[2]]);
      shape.face([down(eaveOut), down(eaveIn), eaveIn, eaveOut], style.trim);
      shape.face([down(topOut), down(eaveOut), eaveOut, topOut], style.trim);
    }
    if (!close) continue;
    // A board along its front edge, and rafters under it.
    slant(side, [low - sign * 0.03, eave - 0.02], [mid, eave + rise + 0.015], 0.15, out - 0.012, out + 0.022, style.trim);
    for (const o of [0.02, out * 0.5]) slant(side, [low + sign * 0.06, eave - thick + 0.03], [mid, eave + rise - thick - 0.008], 0.06, o, o + 0.05, style.trim);
  }
  if (close) {
    side.soft(mid - 0.06, eave + rise - 0.035, 0, mid + 0.06, eave + rise + 0.035, out + 0.03, { wall: "plain", colour: style.tiles.colour.clone().multiplyScalar(0.8) }, 0.03, "o");
    side.soft(mid - 0.03, eave + rise - 0.3, out + 0.016, mid + 0.03, eave + rise + 0.02, out + 0.045, style.trim, 0.01, "v");
  }
  const oak = style.beams ?? style.trim;
  for (const u of [a + 0.12, b - 0.22]) {
    if (close) {
      side.soft(u, eave - 0.14, 0, u + 0.1, eave - 0.04, out - 0.06, oak, 0.012, "o");
      side.soft(u, eave - 0.78, 0, u + 0.1, eave - 0.14, 0.1, oak, 0.012, "v");
    } else {
      side.box(u, eave - 0.14, 0, u + 0.1, eave - 0.04, out - 0.06, oak);
      side.box(u, eave - 0.75, 0, u + 0.1, eave - 0.14, 0.1, oak);
    }
    // The brace between them is a piece of wood too, with a side to look at.
    const [b0, b1] = [u + 0.012, u + 0.088], foot = eave - 0.68, head = 0.68, thickness = 0.085;
    shape.face([at(b0, foot, 0.1), at(b1, foot, 0.1), at(b1, eave - 0.14, head), at(b0, eave - 0.14, head)], oak);
    shape.face([at(b1, foot + thickness * 1.4, 0.1), at(b0, foot + thickness * 1.4, 0.1), at(b0, eave - 0.14, head - thickness * 1.4), at(b1, eave - 0.14, head - thickness * 1.4)], oak);
    shape.face([at(b1, foot, 0.1), at(b1, foot + thickness * 1.4, 0.1), at(b1, eave - 0.14, head - thickness * 1.4), at(b1, eave - 0.14, head)], oak);
    shape.face([at(b0, foot + thickness * 1.4, 0.1), at(b0, foot, 0.1), at(b0, eave - 0.14, head), at(b0, eave - 0.14, head - thickness * 1.4)], oak);
  }
  lantern(side, u1 + 0.34, v0 + 1.55);
  if (fine > 1) mat(side, u0 + 0.14, u1 - 0.14, v0, 0.06, 0.6);
}
