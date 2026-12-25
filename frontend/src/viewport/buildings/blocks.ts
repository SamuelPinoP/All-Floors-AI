import * as THREE from "three";
import { SHOPS, wordWidth, write } from "./lettering";
import { HOME_MARGIN, ROOM } from "./materials";
import { balcony, DARK, doorIn, flatRoof, hipRoof, homeRoom, lantern, roofGear, STEEL, wall, windowIn, WHITE, type Hole, type WindowLook } from "./parts";
import { dice, type Dice, type Plan } from "./plan";
import { paint, sidesOf, type Paint, type Room, type Shape, type Side } from "./shape";

const TIMBER = paint("planks", "#9a6a43");
const BRASS = new THREE.Color("#ffcf8f");

/** A room as wide as the stretch of glass it is behind. */
export function openRoom(u: number, v: number, wide: number, tall: number, deep: number, kind: number, roll: Dice): Room {
  return { size: [wide, tall, deep], u, v, mark: kind + 0.001 + roll.roll() * 0.998 };
}

/** Shop windows and a door along the street, under an awning and a sign. */
function shopFront(side: Side, u0: number, u1: number, tall: number, look: { frame: Paint; stall: Paint; cloth: THREE.Color; glow: THREE.Color }, door: boolean, roll: Dice, fine: number) {
  const top = tall - 0.75, wide = u1 - u0, room = openRoom(u0, 0, wide, tall - 0.2, 6, ROOM.shop, roll), enter = door ? Math.min(1.1, wide * 0.3) : 0;
  const glass = { u0: u0 + enter + (door ? 0.12 : 0), v0: 0.5, u1, v1: top };
  windowIn(side, glass, { frame: look.frame, panes: [Math.max(1, Math.round((glass.u1 - glass.u0) / 1.6)), 1], deep: 0.14, bar: 0.07 }, room, fine);
  if (door) doorIn(side, { u0, v0: 0.02, u1: u0 + enter, v1: top }, look.frame, look.frame, fine, { deep: 0.14, glazed: true, room });
  // The sign, lit from below.
  side.box(u0 - 0.1, top + 0.08, 0, u1 + 0.1, tall - 0.12, 0.12, look.frame);
  const names = SHOPS.filter((name) => wordWidth(name, 0.3) < wide - 0.3);
  if (names.length) write(side, roll.pick(names), (u0 + u1) / 2, top + 0.19, 0.3, 0.125, look.glow);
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
  const reach = 1.25, w = plan.width - over * 2, d = plan.depth - over * 2 - reach, z = -reach / 2 + 0.1;
  const rise = classic ? Math.min(3.4, Math.min(w, d) * 0.26, plan.height * 0.2) : 0, parapet = classic ? 0 : 0.95;
  const eave = plan.height - rise - parapet, street = plan.floors > 3 ? Math.min(3.9, eave / plan.floors * 1.25) : eave / plan.floors, tall = plan.floors > 1 ? (eave - street) / (plan.floors - 1) : eave;
  const main = paint(plan.wall ?? "plaster", plan.body), pale = paint("plain", plan.body.clone().lerp(new THREE.Color("#ffffff"), 0.55));
  const base = classic ? paint("stone", "#b9ad97") : roll.pick([paint("concrete", "#9d9a92"), paint("stone", "#8b867d"), paint("brick", "#8d5a45")]);
  const accent = plan.wall ? main : roll.pick([TIMBER, paint("concrete", "#aaa69d"), paint("plaster", plan.trim), paint("brick", "#9c5c46")]);
  const frame = classic ? WHITE : roll.pick([DARK, paint("plain", "#4a4238"), WHITE]), rail = classic ? DARK : frame === WHITE ? STEEL : DARK, glassRail = !classic && roll.chance(0.7);
  const cloth = new THREE.Color(roll.pick(["#8f2f2b", "#2f5d50", "#2c4a6b", "#b07b2c"])), sides = sidesOf(shape, 0, 0, z, w, d);
  const pattern = roll.pick([0, 1, 2]), shops = plan.floors >= 5 || roll.chance(0.5);

  sides.forEach((side, face) => {
    const front = face === 0, bays = front || face === 2 ? plan.columns : Math.max(2, Math.round(side.width / 3.6)), bay = side.width / bays, middle = Math.floor(bays / 2);
    side.quad(0, -3, side.width, 0, base, 0.04);
    // The street floor.
    const holes: Hole[] = [], lobby = front && plan.door ? middle : -1;
    for (let i = 0; i < bays; i++) {
      const u = bay * i;
      if (i === lobby) holes.push({ u0: u + bay / 2 - Math.min(1.1, bay * 0.36), v0: 0.02, u1: u + bay / 2 + Math.min(1.1, bay * 0.36), v1: street - 0.7 });
      else if (front && shops) holes.push({ u0: u + 0.3, v0: 0.02, u1: u + bay - 0.3, v1: street - 0.75 });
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
      } else if (front && shops) shopFront(side, hole.u0, hole.u1, street, { frame: DARK, stall: base, cloth, glow: BRASS }, i % 2 === 0, roll, fine);
      else windowIn(side, hole, { frame, panes: [2, 1], sill: pale, deep: 0.22 }, homeRoom(hole, 0, street - 0.3, roll), fine);
    });
    side.box(-0.02, street - 0.1, 0, side.width + 0.02, street + 0.08, classic ? 0.16 : 0.08, pale);

    for (let floor = 1; floor < plan.floors; floor++) {
      const v = street + (floor - 1) * tall, rowHoles: Hole[] = [], wide: boolean[] = [];
      for (let i = 0; i < bays; i++) {
        const mirrored = Math.min(i, bays - 1 - i), opens = (face % 2 === 0) && (pattern === 0 ? mirrored % 2 === 0 : pattern === 1 ? mirrored > 0 || bays < 3 : (mirrored + floor) % 2 === 0), u = bay * (i + 0.5);
        const half = opens ? Math.min(1.35, bay * 0.38) : Math.min(0.85, bay * 0.3);
        rowHoles.push({ u0: u - half, v0: v + (opens ? 0.06 : Math.min(0.9, tall * 0.32)), u1: u + half, v1: v + tall - (classic ? 0.45 : 0.38) });
        wide.push(opens);
      }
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
    flatRoof(shape, 0, z, w, d, eave, parapet, main, pale);
    roofGear(shape, 0, z, w, d, eave, roll, fine, parapet + 0.0);
  }
}

/** A modern home: plain boxes that slide past each other, big glass and warm wood. */
export function raiseVilla(shape: Shape, plan: Plan, fine: number) {
  const roll = dice(plan.seed * 13 + 5), main = paint(plan.wall ?? "plaster", plan.body), wood = plan.wall === "siding" ? main : TIMBER, frame = roll.chance(0.7) ? DARK : paint("plain", "#5a5048");
  const floors = plan.floors, parapet = Math.min(0.45, plan.height * 0.09), tall = (plan.height - parapet) / floors, porch = plan.door ? 1.1 : 0.3;
  const cap = paint("plain", plan.body.clone().lerp(new THREE.Color("#5d6063"), 0.5)), stone = paint("stone", "#a59b8a");
  const w = plan.width - 0.3, d = plan.depth - porch, z = -porch / 2 + 0.1, left = roll.chance(0.5);
  for (let floor = 0; floor < floors; floor++) {
    // The upper floor hangs over the lower one, and steps in on one side.
    const top = floor === floors - 1, upper = floor > 0, inset = upper && floors > 1 ? w * 0.14 : 0;
    const fw = w - inset, fx = (left ? 1 : -1) * inset / 2, ahead = upper ? 0.55 : 0, fd = d + ahead * 0.6, fz = z + ahead * 0.5, v = floor * tall;
    const skin = !upper && floors > 1 && !plan.wall ? roll.pick([stone, wood, main]) : main, sides = sidesOf(shape, fx, 0, fz, fw, fd);
    sides.forEach((side, face) => {
      const front = face === 0, bays = front ? plan.columns : face === 2 ? plan.columns : Math.max(1, Math.round(side.width / 5)), bay = side.width / bays, holes: Hole[] = [];
      const entrance = front && !upper && plan.door ? Math.floor(bays / 2) : -1;
      if (!upper) side.quad(0, -3, side.width, 0, paint("concrete", "#8f8c85"), 0.02);
      for (let i = 0; i < bays; i++) {
        const u = bay * (i + 0.5), big = front || face === 2;
        if (i === entrance) holes.push({ u0: u - Math.min(0.65, bay * 0.4), v0: v + 0.02, u1: u + Math.min(0.65, bay * 0.4), v1: v + Math.min(2.4, tall - 0.3) });
        else holes.push(big ? { u0: u - bay * 0.41, v0: v + (upper ? 0.35 : 0.06), u1: u + bay * 0.41, v1: v + tall - (top ? 0.35 : 0.42) }
          : { u0: u - Math.min(1.1, bay * 0.3), v0: v + tall * 0.42, u1: u + Math.min(1.1, bay * 0.3), v1: v + tall - 0.45 });
      }
      wall(side, 0, v, side.width, v + tall, holes, skin, 0.26, upper ? wood : skin);
      const room = openRoom(0, v, side.width, tall - 0.15, 6, ROOM.home, roll);
      holes.forEach((hole, i) => {
        if (i === entrance) {
          doorIn(side, hole, paint("planks", "#8a5a36"), frame, fine, { deep: 0.26 });
          lantern(side, hole.u1 + 0.25, v + 1.6);
        } else windowIn(side, hole, { frame, panes: [Math.max(1, Math.round((hole.u1 - hole.u0) / 1.5)), 1], deep: 0.26, bar: 0.055 }, front ? { ...room, u: hole.u0 - HOME_MARGIN, size: [hole.u1 - hole.u0 + HOME_MARGIN * 2, tall - 0.15, 6], mark: roll.roll() * 0.998 + 0.001 } : homeRoom(hole, v, tall - 0.15, roll), fine);
      });
      // Slats beside the big windows give the front some depth.
      if (front && upper && fine > 0) for (let u = 0.1; u < Math.min(1.2, side.width * 0.1); u += 0.16) side.box(u, v + 0.1, 0, u + 0.07, v + tall - 0.1, 0.1, wood);
    });
    if (!top) {
      flatRoof(shape, fx, fz, fw, fd, v + tall - 0.002, 0, main, cap);
      const front = sides[0];
      if (fine > 0) front.box(-0.05, v + tall - 0.1, 0, front.width + 0.05, v + tall, 0.7, cap);
    } else {
      flatRoof(shape, fx, fz, fw, fd, plan.height - parapet, parapet - 0.07, main, cap);
      if (upper) shape.face([[fx - fw / 2, v, fz - fd / 2], [fx + fw / 2, v, fz - fd / 2], [fx + fw / 2, v, fz + fd / 2], [fx - fw / 2, v, fz + fd / 2]], wood);
      // Panels lie flat behind the edge, where the street can't see them.
      if (fine > 0 && fw > 6 && plan.height > 4) for (let i = 0; i < 6; i++) {
        const px = fx - fw * 0.25 + (i % 3) * 1.15, pz = fz - fd * 0.1 + Math.floor(i / 3) * 1.85, y = plan.height - parapet;
        shape.face([[px, y + 0.12, pz + 0.85], [px + 1.05, y + 0.12, pz + 0.85], [px + 1.05, y + 0.42, pz - 0.85], [px, y + 0.42, pz - 0.85]], paint("plain", "#18233a"));
      }
    }
  }
  if (plan.door) {
    const front = sidesOf(shape, 0, 0, z, w, d)[0], bay = w / plan.columns, u = bay * (Math.floor(plan.columns / 2) + 0.5), high = Math.min(2.62, tall - 0.08);
    front.box(u - 1.3, high, 0, u + 1.3, high + 0.12, porch, wood);
    front.box(u + 1.18, 0, porch - 0.1, u + 1.26, high, porch - 0.02, DARK);
    front.box(u - 1.1, -1.5, 0, u + 1.1, 0.02, porch, paint("concrete", "#a9a69e"));
  }
}
