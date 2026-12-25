import * as THREE from "three";
import { openRoom } from "./blocks";
import { NIGHT_SIGNS, writeDown } from "./lettering";
import { ROOM } from "./materials";
import { DARK, doorIn, flatRoof, gableRoof, lantern, roofGear, STEEL, wall, windowIn, type Hole } from "./parts";
import { dice, type Dice, type Plan } from "./plan";
import { paint, Side, sidesOf, type Paint, type Shape } from "./shape";

/** Coats that make office glass blue, bronze, green or silver. */
const COATS = ["#9fc4dc", "#c9b08c", "#a5cbb8", "#c3ccd4", "#8fb2d6"];

function skyline(shape: Shape, w: number, d: number, y: number, room: number, plan: Plan, metal: Paint, roll: Dice, fine: number) {
  flatRoof(shape, 0, 0, w, d, y, 1.1, metal, metal);
  if (room > 5) {
    const h = Math.min(room * 0.42, 5), tw = w * 0.5, td = d * 0.5;
    shape.box(-tw / 2, y, -td / 2, tw / 2, y + h, td / 2, paint("seam", metal.colour));
    if (plan.neon) for (const side of sidesOf(shape, 0, 0, 0, tw, td)) side.light(0, y + h - 0.22, side.width, y + h - 0.06, 0.03, plan.glow);
    shape.post(tw * 0.18, y + h, y + room - 0.6, 0, 0.16, STEEL, 6, 0.05);
    shape.light([[tw * 0.18 - 0.12, y + room - 0.6, 0.1], [tw * 0.18 + 0.12, y + room - 0.6, 0.1], [tw * 0.18 + 0.12, y + room - 0.36, 0.1], [tw * 0.18 - 0.12, y + room - 0.36, 0.1]], new THREE.Color("#ff4a3a"));
  }
  roofGear(shape, 0, d * 0.12, w, d, y, roll, fine, 1.1);
}

/** Lines of light down the corners and signs on the front, for cities that never go dark. */
function neonLines(sides: readonly Side[], low: number, top: number, plan: Plan, roll: Dice, sign = true) {
  for (const side of sides) for (const u of [0.02, side.width - 0.12]) side.light(u, low, u + 0.1, top, 0.3, plan.glow);
  if (!sign) return;
  // A sign that stands out from the wall, readable from both ends of the street.
  const front = sides[0], word = roll.pick(NIGHT_SIGNS), high = Math.min(1.5, (top - low) * 0.8 / word.length / 1.3), long = word.length * high * 1.3 + 0.5;
  const u = front.width * 0.86, base = low + Math.min(3, (top - low - long) * 0.4), hot = new THREE.Color(roll.pick(["#ff3fa4", "#39e6ff", "#ffb03a", "#8dff6a"]));
  front.box(u - 0.12, base, 0.15, u + 0.12, base + long, 0.35 + high * 0.9, DARK, { back: true });
  for (const face of [new Side(front.shape, front.at(u + 0.12, 0, 0.35 + high * 0.9), turned(front, -1), high * 0.9), new Side(front.shape, front.at(u - 0.12, 0, 0.25), turned(front, 1), high * 0.9)]) {
    writeDown(face, word, face.width / 2 + 0.05, base + long - 0.25, high, 0.02, hot);
    front.shape.glow(face.at(face.width / 2, base + Math.min(long / 2, 4) - low, 0.5), hot, 22, 13);
    for (const edge of [0, face.width - 0.01]) face.light(edge, base, edge + 0.05, base + long, 0.02, plan.glow);
  }
}

/** The way along a wall that stands out from `side`: outwards, or back towards it. */
const turned = (side: Side, way: 1 | -1): [number, number] => [side.normal[0] * way, side.normal[2] * way];

/** The way in: tall glass, a wide canopy and light. */
function lobby(sides: readonly Side[], tall: number, stone: Paint, plan: Plan, coat: THREE.Color, roll: Dice, fine: number) {
  sides.forEach((side, face) => {
    side.quad(0, -3, side.width, 0, stone);
    const bays = Math.max(2, Math.round(side.width / 5)), bay = side.width / bays, holes: Hole[] = [];
    for (let i = 0; i < bays; i++) holes.push({ u0: bay * i + 0.45, v0: 0.05, u1: bay * (i + 1) - 0.45, v1: tall - 0.7 });
    wall(side, 0, 0, side.width, tall, holes, stone, 0.4);
    const inside = openRoom(0, 0, side.width, tall - 0.3, 9, ROOM.shop, roll), middle = Math.floor(bays / 2);
    holes.forEach((hole, i) => {
      if (face === 0 && plan.door && i === middle) {
        const mid = (hole.u0 + hole.u1) / 2, door: Hole = { u0: mid - 1.1, v0: 0.05, u1: mid + 1.1, v1: Math.min(2.7, tall - 0.9) };
        doorIn(side, door, STEEL, STEEL, fine, { deep: 0.4, glazed: true, room: inside });
        for (const part of [{ ...hole, u1: door.u0 }, { ...hole, u0: door.u1 }, { ...door, v0: door.v1, v1: hole.v1 }]) windowIn(side, part, { frame: DARK, panes: [1, 1], deep: 0.4 }, inside, fine);
        side.box(hole.u0 - 0.4, door.v1 + 0.35, 0, hole.u1 + 0.4, door.v1 + 0.62, 2.6, plan.neon ? DARK : STEEL);
        side.light(hole.u0 - 0.4, door.v1 + 0.44, hole.u1 + 0.4, door.v1 + 0.52, 2.61, plan.neon ? plan.glow : new THREE.Color("#ffe2b4"));
        side.shape.glow(side.at((hole.u0 + hole.u1) / 2, door.v1 + 0.4, 1.6), plan.neon ? plan.glow : new THREE.Color("#ffe2b4"), 14, 10);
      } else windowIn(side, hole, { frame: DARK, panes: [Math.max(1, Math.round((hole.u1 - hole.u0) / 1.8)), tall > 4.5 ? 2 : 1], deep: 0.4 }, inside, fine, coat, 0.25);
    });
  });
}

/** Floor upon floor of glass between thin metal lines. */
export function raiseOffice(shape: Shape, plan: Plan, fine: number) {
  const roll = dice(plan.seed * 11 + 1), dark = plan.neon, coat = new THREE.Color(roll.pick(COATS)).lerp(plan.trim, dark ? 0.35 : 0.1), kind = dark ? ROOM.neon : ROOM.office;
  const metal = paint("plain", dark ? plan.body.clone().lerp(new THREE.Color("#3a4152"), 0.5) : roll.pick(["#8d959b", "#4a4f55", "#c9ccce", "#6e5f4e"])), stone = paint(dark ? "concrete" : "stone", dark ? "#4b5060" : roll.pick(["#b7ae9f", "#8e8a83", "#c9c2b4"]));
  const crown = plan.height > 24 ? Math.min(9, plan.height * 0.1) : 1.2, top = plan.height - crown, step = top / plan.floors, street = Math.min(step * 2, 6.2);
  const w = plan.width - 1.2, d = plan.depth - 1.2, sides = sidesOf(shape, 0, 0, 0, w, d);
  lobby(sidesOf(shape, 0, 0, 0, plan.width - 0.2, plan.depth - 0.2), street, stone, plan, coat, roll, fine);
  flatRoof(shape, 0, 0, plan.width - 0.2, plan.depth - 0.2, street, 0, stone, metal);
  const storeys = Math.max(1, Math.round((top - street) / step)), tall = (top - street) / storeys, fins = roll.chance(0.6), wide = 1.5;
  for (const side of sides) {
    const count = Math.max(3, Math.round(side.width / wide)), pitch = side.width / count, span = 3;
    for (let floor = 0; floor < storeys; floor++) {
      const v = street + floor * tall, plant = storeys > 14 && floor === Math.floor(storeys * 0.55);
      side.quad(0, v, side.width, v + 0.5, metal);
      if (plant) { side.quad(0, v + 0.5, side.width, v + tall, paint("seam", metal.colour)); continue; }
      for (let from = 0; from < count; from += span) {
        const to = Math.min(count, from + span), room = openRoom(from * pitch, v + 0.1, (to - from) * pitch, tall - 0.1, 6.5, kind, roll);
        side.pane(from * pitch, v + 0.5, to * pitch, v + tall, 0, room, coat, dark ? 0.45 : 0.8);
      }
      if (fine > 0) side.box(0, v + 0.44, 0, side.width, v + 0.5, 0.06, metal);
    }
    const out = fins ? 0.28 : 0.1, thin = fins ? 0.07 : 0.05;
    if (fine > 0) for (let i = 0; i <= count; i++) {
      const u = Math.min(side.width - thin, Math.max(0, pitch * i - thin / 2));
      side.box(u, street, 0, u + thin, top, out, metal, { top: false, bottom: false });
    }
  }
  if (dark) neonLines(sides, street + 0.4, top - 0.3, plan, roll);
  skyline(shape, w, d, top, crown, plan, metal, roll, fine);
}

/** A tower that gets slimmer as it climbs, with stone piers between its windows. */
export function raiseTower(shape: Shape, plan: Plan, fine: number) {
  const roll = dice(plan.seed * 7 + 9), dark = plan.neon, steps = plan.height > 55 ? 3 : 2, crown = Math.min(10, plan.height * 0.12), top = plan.height - crown, kind = dark ? ROOM.neon : ROOM.office;
  const tone = dark ? plan.body.clone().lerp(new THREE.Color("#4a5168"), 0.55) : plan.body.clone().lerp(new THREE.Color("#c4b8a2"), 0.6), main = paint(plan.wall ?? (dark ? "concrete" : roll.pick(["stone", "brick", "concrete"] as const)), tone);
  const pale = paint("plain", tone.clone().lerp(new THREE.Color("#ffffff"), dark ? 0.08 : 0.35)), coat = new THREE.Color(roll.pick(COATS));
  const step = top / plan.floors, street = Math.min(step * 1.8, 6), rest = plan.floors - street / step, shares = steps === 3 ? [0.5, 0.3, 0.2] : [0.62, 0.38];
  lobby(sidesOf(shape, 0, 0, 0, plan.width - 0.2, plan.depth - 0.2), street, pale, plan, coat, roll, fine);
  let v = street, last = { w: 0, d: 0 };
  shares.forEach((share, tier) => {
    const w = (plan.width - 0.4) * (1 - tier * 0.15), d = (plan.depth - 0.4) * (1 - tier * 0.15), storeys = Math.max(1, Math.round(rest * share)), tall = (top - street) * share / storeys, sides = sidesOf(shape, 0, 0, 0, w, d), from = v;
    for (const side of sides) {
      const bays = Math.max(2, Math.round(side.width / 3.1)), bay = side.width / bays;
      for (let floor = 0; floor < storeys; floor++) {
        const low = from + floor * tall, holes: Hole[] = [];
        for (let i = 0; i < bays; i++) holes.push({ u0: bay * i + bay * 0.2, v0: low + tall * 0.24, u1: bay * (i + 1) - bay * 0.2, v1: low + tall * 0.9 });
        wall(side, 0, low, side.width, low + tall, holes, main, 0.24);
        holes.forEach((hole, i) => {
          if (fine > 0 && plan.floors < 45) windowIn(side, hole, { frame: DARK, panes: [2, 1], deep: 0.24, bar: 0.05 }, openRoom(bay * i, low, bay, tall - 0.1, 5.5, kind, roll), 0, coat, 0.35);
          else side.pane(hole.u0, hole.v0, hole.u1, hole.v1, -0.22, openRoom(bay * i, low, bay, tall - 0.1, 5.5, kind, roll), coat, 0.35);
        });
      }
      if (fine > 0) for (let i = 0; i <= bays; i++) {
        const u = Math.min(side.width - 0.36, Math.max(0, bay * i - 0.18));
        side.box(u, from, 0, u + 0.36, from + tall * storeys, 0.2, pale, { bottom: false });
      }
      side.box(-0.15, from + tall * storeys - 0.35, 0, side.width + 0.15, from + tall * storeys, 0.35, pale);
    }
    if (dark) neonLines(sides, from + 0.4, from + tall * storeys - 0.5, plan, roll, tier === 0);
    v = from + tall * storeys;
    last = { w, d };
    if (tier < shares.length - 1) flatRoof(shape, 0, 0, w, d, v, 0.7, main, pale);
  });
  skyline(shape, last.w, last.d, v, plan.height - v, plan, main, roll, fine);
}

/** A works hall: ribbed metal on brick, tall doors, and daylight from high windows. */
export function raiseHall(shape: Shape, plan: Plan, fine: number) {
  const roll = dice(plan.seed * 5 + 2), w = plan.width - 0.8, d = plan.depth - 1.4, z = -0.3, alongX = w >= d, span = alongX ? d : w, flat = plan.roof === "flat";
  const rise = flat ? 0 : Math.min(span / 2 * 0.36, plan.height * 0.3), eave = plan.height - rise - (flat ? 0.8 : 0), foot = Math.min(1.3, eave * 0.25);
  const skin = paint(plan.wall ?? "seam", plan.body), brick = paint("brick", "#8c5341"), frame = paint("plain", "#33383c"), roofing = paint("seam", "#7f888d"), warn = paint("plain", "#d6a02c");
  sidesOf(shape, 0, 0, z, w, d).forEach((side, face) => {
    const bays = plan.rows > 1 && face % 2 === 0 ? plan.columns : Math.max(2, Math.round(side.width / 5)), bay = side.width / bays, holes: Hole[] = [], gates: Hole[] = [];
    // One band of high windows, or as many rows as someone asked for.
    const row = (eave - 0.5) / Math.max(plan.rows, 1), high = plan.rows > 1 ? Math.min(2.2, row * 0.62) : Math.min(1.5, eave * 0.18), light = eave - high - 0.5;
    side.quad(0, -3, side.width, 0, brick, 0.03);
    for (let i = 0; i < bays; i++) {
      const u = bay * i;
      const gated = face === 0 && (bays < 3 || i % 2 === 0), gate = Math.min(plan.rows > 1 ? row - 0.4 : light - 0.35, 4.4), edge = Math.min(0.5, bay * 0.18);
      if (gated) gates.push({ u0: u + bay / 2 - Math.min(1.9, bay * 0.38), v0: 0.02, u1: u + bay / 2 + Math.min(1.9, bay * 0.38), v1: gate });
      for (let r = 0; r < plan.rows; r++) {
        const v = light - r * row, blocked = r === plan.rows - 1 && plan.rows > 1 && face === 0 && (gated || i === 1);
        if (v > foot + 0.2 && !blocked) holes.push({ u0: u + edge, v0: v, u1: u + bay - edge, v1: v + high });
      }
    }
    const person = face === 0 && plan.door && bays >= 3 ? { u0: bay * 1.5 - 0.5, v0: 0.02, u1: bay * 1.5 + 0.5, v1: 2.15 } : null, all = [...gates, ...(person ? [person] : [])];
    wall(side, 0, 0, side.width, foot, all.map((hole) => ({ ...hole, v1: Math.min(hole.v1, foot) })), brick, 0.2);
    wall(side, 0, foot, side.width, eave, [...all.filter((hole) => hole.v1 > foot).map((hole) => ({ ...hole, v0: foot })), ...holes], skin, 0.2, frame);
    for (const gate of gates) {
      const strips = Math.max(4, Math.round((gate.v1 - gate.v0) / 0.6));
      for (let i = 0; i < strips; i++) side.box(gate.u0, gate.v0 + (gate.v1 - gate.v0) * i / strips + 0.015, -0.18, gate.u1, gate.v0 + (gate.v1 - gate.v0) * (i + 1) / strips, -0.1, paint("plain", "#a9aeb0"));
      for (const u of [gate.u0 - 0.16, gate.u1]) side.box(u, 0, 0, u + 0.16, gate.v1 + 0.16, 0.08, frame);
      side.box(gate.u0 - 0.16, gate.v1, 0, gate.u1 + 0.16, gate.v1 + 0.22, 0.1, frame);
      if (fine > 0) for (const u of [gate.u0 - 0.55, gate.u1 + 0.35]) side.box(u, -0.5, 0.5, u + 0.2, 0.95, 0.7, warn, { back: true });
      lantern(side, (gate.u0 + gate.u1) / 2, gate.v1 + 0.35);
    }
    if (person) { doorIn(side, person, paint("plain", "#7a2f28"), frame, fine, { deep: 0.2 }); lantern(side, (person.u0 + person.u1) / 2, 2.45); }
    const room = openRoom(0, 0, side.width, eave, 12, ROOM.office, roll);
    for (const hole of holes) windowIn(side, hole, { frame, panes: [Math.max(2, Math.round((hole.u1 - hole.u0) / 0.9)), 2], deep: 0.2, bar: 0.05 }, room, fine);
    for (let i = 0; i <= bays; i++) { const u = Math.min(side.width - 0.24, Math.max(0, bay * i - 0.12)); side.box(u, 0, 0, u + 0.24, eave, 0.12, frame); }
    if (rise && (face % 2 === 1) === alongX) side.gable(eave, rise, skin);
  });
  if (flat) flatRoof(shape, 0, z, w, d, eave, 0.73, skin, frame);
  else {
    gableRoof(shape, { x: 0, z, w, d, eave, rise, over: 0.35 }, alongX, roofing, frame);
    const vents = Math.max(1, Math.round((alongX ? w : d) / 7));
    for (let i = 0; i < vents; i++) {
      const at = (alongX ? w : d) * ((i + 0.5) / vents - 0.5), x = alongX ? at : 0, vz = alongX ? z : z - at;
      shape.box(x - 0.9, plan.height - 0.25, vz - 0.55, x + 0.9, plan.height + 0.5, vz + 0.55, paint("seam", "#9aa2a6"));
    }
  }
  if (plan.height > 9) shape.post(-w * 0.32, eave, plan.height + 3.2, z - d * 0.28, 0.5, brick, 12, 0.42);
}
