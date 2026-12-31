import * as THREE from "three";
import type { Rect } from "./cuts";
import { opensAt, shopHoles, type flatsFrame, type villaFrame } from "./frames";
import { write } from "./lettering";
import { HOME_MARGIN, ROOM } from "./materials";
import { around, balcony, DARK, doorIn, flatRoof, hipRoof, homeRoom, lantern, roofGear, STEEL, wall, windowIn, WHITE, type Hole, type WindowLook } from "./parts";
import { dice, type Dice, type Plan } from "./plan";
import { groundFloor, unitsOn, type Storey } from "./rooms";
import { paint, sidesOf, type Paint, type Room, type Shape, type Side } from "./shape";

const TIMBER = paint("planks", "#9a6a43");
const BRASS = new THREE.Color("#ffcf8f");

/** A room as wide as the stretch of glass it is behind. */
export function openRoom(u: number, v: number, wide: number, tall: number, deep: number, kind: number, roll: Dice): Room {
  return { size: [wide, tall, deep], u, v, mark: kind + 0.001 + roll.roll() * 0.998 };
}

/** Shop windows and a door along the street, under an awning and a sign. */
function shopFront(side: Side, hole: Hole, tall: number, look: { frame: Paint; stall: Paint; cloth: THREE.Color; glow: THREE.Color }, name: string | null, roll: Dice, fine: number) {
  const { u0, u1, real } = hole, top = tall - 0.75, wide = u1 - u0, room = openRoom(u0, 0, wide, tall - 0.2, 6, ROOM.shop, roll);
  const cut = shopHoles(hole, tall, name !== null), glass = { ...cut.glass, real }, door = cut.door && { ...cut.door, real };
  // A low wall under the glass, and a post between it and the door.
  side.box(glass.u0, hole.v0, -0.2, u1, glass.v0, -0.03, look.stall, { back: true });
  if (door) side.box(door.u1, hole.v0, -0.2, glass.u0, top, -0.04, look.frame, { back: true });
  windowIn(side, glass, { frame: look.frame, panes: [Math.max(1, Math.round((glass.u1 - glass.u0) / 1.6)), 1], deep: 0.14, bar: 0.07 }, room, fine);
  if (door) doorIn(side, door, look.frame, look.frame, fine, { deep: 0.14, glazed: true, room });
  // The sign, lit from below.
  side.box(u0 - 0.1, top + 0.08, 0, u1 + 0.1, tall - 0.12, 0.12, look.frame);
  if (name) write(side, name, (u0 + u1) / 2, top + 0.19, 0.3, 0.125, look.glow);
  side.shape.glow(side.at((u0 + u1) / 2, 2.3, 1.4), look.glow, 11, 9);
  if (fine === 0) return;
  const { at } = { at: side.at.bind(side) }, stripes = Math.max(4, Math.round(wide / 0.32)), high = top + 0.05, low = top - 0.42, out = 1.05, pale = new THREE.Color("#efe8da");
  for (let i = 0; i < stripes; i++) {
    const a = u0 - 0.05 + (wide + 0.1) * i / stripes, b = u0 - 0.05 + (wide + 0.1) * (i + 1) / stripes, colour = { wall: "plain" as const, colour: i % 2 ? pale : look.cloth };
    side.shape.face([at(a, low, out), at(b, low, out), at(b, high, 0.12), at(a, high, 0.12)], colour);
    side.shape.face([at(b, low, out), at(a, low, out), at(a, high, 0.12), at(b, high, 0.12)], colour);
    side.shape.face([at(a, low - 0.16, out), at(b, low - 0.16, out), at(b, low, out), at(a, low, out)], colour);
  }
}

/** Homes stacked four floors and higher: a street floor, balconies, and a roof you can use. */
export function raiseApartments(shape: Shape, plan: Plan, fine: number) {
  const roll = dice(plan.seed * 17 + 3), classic = plan.roof !== "flat", over = classic ? 0.5 : 0;
  const { inside, frame: streetFrame } = groundFloor(plan), ground = streetFrame as ReturnType<typeof flatsFrame>, { reach, w, d, z, rise, parapet, eave, street, tall, shops } = ground;
  const main = paint(plan.wall ?? "plaster", plan.body), pale = paint("plain", plan.body.clone().lerp(new THREE.Color("#ffffff"), 0.55));
  const base = classic ? paint("stone", "#b9ad97") : roll.pick([paint("concrete", "#9d9a92"), paint("stone", "#8b867d"), paint("brick", "#8d5a45")]);
  const accent = plan.wall ? main : roll.pick([TIMBER, paint("concrete", "#aaa69d"), paint("plaster", plan.trim), paint("brick", "#9c5c46")]);
  const frame = classic ? WHITE : roll.pick([DARK, paint("plain", "#4a4238"), WHITE]), rail = classic ? DARK : frame === WHITE ? STEEL : DARK, glassRail = !classic && roll.chance(0.7);
  const cloth = new THREE.Color(roll.pick(["#8f2f2b", "#2f5d50", "#2c4a6b", "#b07b2c"])), sides = sidesOf(shape, 0, 0, z, w, d);
  const pattern = roll.pick([0, 1, 2]), stairs = inside?.stairs ?? null;

  sides.forEach((side, face) => {
    const front = face === 0, bays = front || face === 2 ? plan.columns : Math.max(2, Math.round(side.width / 3.6)), bay = side.width / bays, middle = Math.floor(bays / 2);
    side.quad(0, -3, side.width, 0, base, 0.04);
    // The street floor.
    const holes: Hole[] = [], lobby = front ? ground.lobby : -1, real = ground.doors.some((door) => door.real);
    for (let i = 0; i < bays; i++) {
      const u = bay * i;
      if (i === lobby) holes.push(ground.doors.find(({ u0, u1 }) => u0 < u + bay / 2 && u1 > u + bay / 2)!);
      else if (front && shops) holes.push({ u0: u + 0.3, v0: 0.02, u1: u + bay - 0.3, v1: street - 0.75, real });
      else holes.push({ u0: u + bay / 2 - 0.7, v0: 1.05, u1: u + bay / 2 + 0.7, v1: street - 0.75 });
    }
    wall(side, 0, 0, side.width, street, holes, base, 0.22);
    holes.forEach((hole, i) => {
      if (i === lobby) {
        const room = openRoom(hole.u0 - 1, 0, hole.u1 - hole.u0 + 2, street - 0.2, 5, ROOM.shop, roll);
        doorIn(side, hole, frame, frame, fine, { deep: 0.22, glazed: true, room });
        side.box(hole.u0 - 0.5, street - 0.52, 0, hole.u1 + 0.5, street - 0.36, 1.5, classic ? pale : accent.wall === "planks" ? accent : DARK);
        side.light(hole.u0, street - 0.53, hole.u1, street - 0.52, 1.0, BRASS);
        const { at } = { at: side.at.bind(side) };
        shape.light([at(hole.u0, street - 0.525, 0.4), at(hole.u1, street - 0.525, 0.4), at(hole.u1, street - 0.525, 1.1), at(hole.u0, street - 0.525, 1.1)], BRASS);
        shape.glow(at((hole.u0 + hole.u1) / 2, street - 0.55, 0.9), BRASS, 7, 8);
      } else if (front && shops) shopFront(side, hole, street, { frame: DARK, stall: base, cloth, glow: BRASS }, ground.trade.find((shop) => shop.door === i)?.name ?? null, roll, fine);
      else windowIn(side, hole, { frame, panes: [2, 1], sill: pale, deep: 0.22 }, homeRoom(hole, 0, street - 0.3, roll), fine);
    });
    side.box(-0.02, street - 0.1, 0, side.width + 0.02, street + 0.08, classic ? 0.16 : 0.08, pale);

    for (let floor = 1; floor < plan.floors; floor++) {
      const v = street + (floor - 1) * tall, rowHoles: Hole[] = ground.up[floor - 1].windows[face], wide = rowHoles.map((_, i) => opensAt(pattern, face, i, bays, floor));
      const accented = (i: number) => !classic && pattern !== 1 && Math.min(i, bays - 1 - i) % 2 === 0 && face % 2 === 0;
      // Bays with balconies can have their own wall behind them.
      for (let i = 0; i < bays; i++) wall(side, bay * i, v, bay * (i + 1), v + tall, [rowHoles[i]], accented(i) ? accent : main, 0.2, pale);
      const look: WindowLook = { frame, panes: [2, 1], sill: pale, deep: 0.2, surround: classic ? pale : undefined };
      rowHoles.forEach((hole, i) => {
        windowIn(side, hole, wide[i] ? { ...look, sill: undefined, panes: [classic ? 2 : 3, 1] } : classic ? { ...look, panes: [2, 2] } : look, homeRoom(hole, v, tall - 0.15, roll), fine);
        if (wide[i]) balcony(side, bay * (i + 0.5) - Math.min(bay * 0.46, 1.9), bay * (i + 0.5) + Math.min(bay * 0.46, 1.9), v, classic ? 0.75 : reach, pale, rail, glassRail, fine);
      });
      if (classic && fine > 0) side.box(0, v + tall - 0.1, 0, side.width, v + tall, 0.05, pale);
    }
    if (classic && fine > 0) for (let block = 0; block * 0.42 < eave - street; block++) for (const end of [0, 1]) {
      const long = block % 2 ? 0.55 : 0.36, v = street + 0.1 + block * 0.42;
      if (v + 0.38 < eave - 0.2) side.box(end ? side.width - long : 0, v, 0, end ? side.width : long, v + 0.38, 0.05, pale);
    }
    if (classic) { side.box(-0.12, eave - 0.32, 0, side.width + 0.12, eave - 0.12, 0.2, pale); side.box(-0.25, eave - 0.14, 0, side.width + 0.25, eave, 0.36, pale); }
    if (front && plan.door) lantern(side, bay * (middle + 0.5) + Math.min(1.1, bay * 0.36) + 0.2, street * 0.55);
  });

  if (classic) hipRoof(shape, { x: 0, z, w, d, eave, rise, over }, paint("tiles", new THREE.Color("#a65b41").lerp(plan.trim, 0.3)), pale);
  else {
    const deck = inside?.storeys.find(({ floor }) => floor >= eave) ?? null;
    flatRoof(shape, 0, z, w, d, eave, parapet, main, pale, deck && stairs!.well);
    if (deck) stairHead(shape, deck, main, pale, frame, fine);
    if (deck) for (const { x0, x1, z0, z1 } of unitsOn(plan, ground, deck.frame, parapet)) {
      shape.box(x0, eave + 0.12, z0, x1, eave + parapet, z1, paint("seam", "#c3c7c9"), { bottom: true });
      if (fine > 0) shape.post((x0 + x1) / 2, eave + parapet, eave + parapet + 0.06, (z0 + z1) / 2, 0.34, DARK, 10);
    } else roofGear(shape, 0, z, w, d, eave, roll, fine, parapet + 0.0);
  }
}

/** Glass as high as a hip between posts, along one edge of a roof. */
function glassRail(shape: Shape, { x0, x1, z0, z1 }: Rect, y: number, rail: Paint, fine: number) {
  const along = x1 - x0 > z1 - z0, long = along ? x1 - x0 : z1 - z0, x = (x0 + x1) / 2, z = (z0 + z1) / 2, top = y + 1.02, posts = Math.max(1, Math.round(long / 1.5));
  const box = (s0: number, s1: number, low: number, high: number, half: number) => along ? shape.box(x0 + s0, low, z - half, x0 + s1, high, z + half, rail, { bottom: true }) : shape.box(x - half, low, z0 + s0, x + half, high, z0 + s1, rail, { bottom: true });
  box(0, long, top, top + 0.045, 0.03);
  for (let i = 0; i <= posts; i++) box((long - 0.04) * i / posts, (long - 0.04) * i / posts + 0.04, y, top, 0.02);
  if (fine > 0) box(0, long, y + 0.05, y + 0.08, 0.018);
  shape.screen(along ? [[x0, y + 0.08, z], [x1, y + 0.08, z], [x1, top, z], [x0, top, z]] : [[x, y + 0.08, z1], [x, y + 0.08, z0], [x, top, z0], [x, top, z1]], along ? [0, 0, 1] : [1, 0, 0]);
}

/** The small house on a flat roof that stairs come up into. Its door leads out. */
function stairHead(shape: Shape, { frame: { x, z, w, d, ceiling, doors: [door] }, floor }: Storey, look: Paint, cap: Paint, trim: Paint, fine: number) {
  sidesOf(shape, x, 0, z, w, d).forEach((side, face) => {
    const holes = door.wall === face ? [door] : [];
    wall(side, 0, floor - 0.03, side.width, ceiling + 0.12, holes, look, 0.2);
    for (const hole of holes) {
      doorIn(side, hole, paint("enamel", "#6d757a"), trim, fine, { deep: 0.2 });
      side.box(hole.u0 - 0.2, hole.v1 + 0.1, 0, hole.u1 + 0.2, hole.v1 + 0.18, 0.6, cap);
      lantern(side, hole.u1 + 0.22, floor + 1.7);
    }
  });
  const e = 0.1, top = ceiling + 0.12;
  shape.box(x - w / 2 - e, top, z - d / 2 - e, x + w / 2 + e, top + 0.14, z + d / 2 + e, cap, { bottom: true });
}

/** A modern home: plain boxes that slide past each other, big glass and warm wood. */
export function raiseVilla(shape: Shape, plan: Plan, fine: number) {
  const roll = dice(plan.seed * 13 + 5), main = paint(plan.wall ?? "plaster", plan.body), wood = plan.wall === "siding" ? main : TIMBER, frame = roll.chance(0.7) ? DARK : paint("plain", "#5a5048");
  const { inside, frame: streetFrame } = groundFloor(plan), ground = streetFrame as ReturnType<typeof villaFrame>, { floors, parapet, tall, porch, w, d, z } = ground, well = inside?.stairs?.well ?? null;
  // Which side the upper floors step in on (villaFrame).
  roll.roll();
  const cap = paint("plain", plan.body.clone().lerp(new THREE.Color("#5d6063"), 0.5)), stone = paint("stone", "#a59b8a");
  for (let floor = 0; floor < floors; floor++) {
    const top = floor === floors - 1, upper = floor > 0, { x: fx, z: fz, w: fw, d: fd, windows, doors } = upper ? ground.up[floor - 1] : ground, v = floor * tall;
    const skin = !upper && floors > 1 && !plan.wall ? roll.pick([stone, wood, main]) : main, sides = sidesOf(shape, fx, 0, fz, fw, fd);
    sides.forEach((side, face) => {
      const front = face === 0, [entrance] = doors.filter((door) => (door.wall ?? 0) === face), holes: Hole[] = [...(entrance ? [entrance] : []), ...windows[face]];
      if (!upper) side.quad(0, -3, side.width, 0, paint("concrete", "#8f8c85"), 0.02);
      wall(side, 0, v, side.width, v + tall, holes, skin, 0.26, upper ? wood : skin);
      const room = openRoom(0, v, side.width, tall - 0.15, 6, ROOM.home, roll);
      holes.forEach((hole) => {
        if (hole === entrance) {
          doorIn(side, hole, paint("planks", "#8a5a36"), frame, fine, { deep: 0.26 });
          lantern(side, hole.u1 + 0.25, v + 1.6);
        } else windowIn(side, hole, { frame, panes: [Math.max(1, Math.round((hole.u1 - hole.u0) / 1.5)), 1], deep: 0.26, bar: 0.055 }, front ? { ...room, u: hole.u0 - HOME_MARGIN, size: [hole.u1 - hole.u0 + HOME_MARGIN * 2, tall - 0.15, 6], mark: roll.roll() * 0.998 + 0.001 } : homeRoom(hole, v, tall - 0.15, roll), fine);
      });
      // Slats beside the big windows give the front some depth.
      if (front && upper && fine > 0) for (let u = 0.1; u < Math.min(1.2, side.width * 0.1); u += 0.16) side.box(u, v + 0.1, 0, u + 0.07, v + tall - 0.1, 0.1, wood);
    });
    // What hangs over the street floor is closed from below. The floors above it all stand on the one before.
    if (floor === 1) for (const { x0, x1, z0, z1 } of around({ x0: fx - fw / 2, x1: fx + fw / 2, z0: fz - fd / 2, z1: fz + fd / 2 }, well)) shape.face([[x0, v, z0], [x1, v, z0], [x1, v, z1], [x0, v, z1]], wood);
    if (!top) {
      flatRoof(shape, fx, fz, fw, fd, v + tall - 0.002, 0, main, cap, well);
      const front = sides[0];
      if (fine > 0) front.box(-0.05, v + tall - 0.1, 0, front.width + 0.05, v + tall, 0.7, cap);
    } else {
      flatRoof(shape, fx, fz, fw, fd, plan.height - parapet, parapet - 0.07, main, cap);
      // Panels lie flat behind the edge, where the street can't see them.
      if (fine > 0 && fw > 6 && plan.height > 4) for (let i = 0; i < 6; i++) {
        const px = fx - fw * 0.25 + (i % 3) * 1.15, pz = fz - fd * 0.1 + Math.floor(i / 3) * 1.85, y = plan.height - parapet;
        shape.face([[px, y + 0.12, pz + 0.85], [px + 1.05, y + 0.12, pz + 0.85], [px + 1.05, y + 0.42, pz - 0.85], [px, y + 0.42, pz - 0.85]], paint("plain", "#18233a"));
      }
    }
  }
  if (inside?.terrace) {
    // Boards to walk on, and glass around them.
    const { x0, x1, z0, z1, floor, edges } = inside.terrace;
    shape.face([[x0, floor, z1], [x1, floor, z1], [x1, floor, z0], [x0, floor, z0]], TIMBER, [[x0, -z1], [x1, -z1], [x1, -z0], [x0, -z0]]);
    shape.box(x0, floor - 0.12, z0, x1, floor - 0.001, z1, cap, { top: false });
    for (const edge of edges) glassRail(shape, edge, floor, DARK, fine);
  }
  if (plan.door) {
    const front = sidesOf(shape, 0, 0, z, w, d)[0], bay = w / plan.columns, u = bay * (Math.floor(plan.columns / 2) + 0.5), high = Math.min(2.62, tall - 0.08);
    front.box(u - 1.3, high, 0, u + 1.3, high + 0.12, porch, wood);
    front.box(u + 1.18, 0, porch - 0.1, u + 1.26, high, porch - 0.02, DARK);
    front.box(u - 1.1, -1.5, 0, u + 1.1, 0.02, porch, paint("concrete", "#a9a69e"));
  }
}
