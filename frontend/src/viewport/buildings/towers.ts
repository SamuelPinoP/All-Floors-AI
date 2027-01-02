import * as THREE from "three";
import { openRoom } from "./blocks";
import type { hallFrame, lobbyFrame } from "./frames";
import { bell, bigNumber, camera, dryRiser, entryPanel, louvre, mat, meterBox, numberPlate, spot, tap } from "./fittings";
import { NIGHT_SIGNS, writeDown } from "./lettering";
import { cornerBricks, dressed, skirting, slabs, stretches } from "./masonry";
import { ROOM } from "./materials";
import { coolers, DARK, doorIn, downpipe, flatRoof, gableRoof, lantern, roofGear, STEEL, wall, windowIn, type Hole } from "./parts";
import { dice, type Dice, type Plan } from "./plan";
import { groundFloor, type Inside } from "./rooms";
import { paint, Side, sidesOf, type Paint, type Shape } from "./shape";

/** Coats that make office glass blue, bronze, green or silver. */
const COATS = ["#9fc4dc", "#c9b08c", "#a5cbb8", "#c3ccd4", "#8fb2d6"];

function skyline(shape: Shape, w: number, d: number, y: number, room: number, plan: Plan, metal: Paint, roll: Dice, fine: number, roof: Inside["roof"]) {
  flatRoof(shape, 0, 0, w, d, y, 1.1, metal, metal);
  if (room > 5) {
    const h = Math.min(room * 0.42, 5), { x0, x1, z0, z1 } = roof?.box ?? { x0: -w / 4, x1: w / 4, z0: -d / 4, z1: d / 4 }, tw = x1 - x0;
    shape.box(x0, y, z0, x1, y + h, z1, paint("seam", metal.colour));
    if (plan.neon) for (const side of sidesOf(shape, 0, 0, (z0 + z1) / 2, tw, z1 - z0)) side.light(0, y + h - 0.22, side.width, y + h - 0.06, 0.03, plan.glow);
    shape.post(tw * 0.18, y + h, y + room - 0.6, 0, 0.16, STEEL, 6, 0.05);
    shape.light([[tw * 0.18 - 0.12, y + room - 0.6, 0.1], [tw * 0.18 + 0.12, y + room - 0.6, 0.1], [tw * 0.18 + 0.12, y + room - 0.36, 0.1], [tw * 0.18 - 0.12, y + room - 0.36, 0.1]], new THREE.Color("#ff4a3a"));
  }
  if (roof) coolers(shape, roof, y, fine);
  else roofGear(shape, 0, d * 0.12, w, d, y, roll, fine, 1.1);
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

/** The way in: tall glass, a wide canopy and light. Its piers are clad in slabs of stone, or in metal where the city never goes dark. */
function lobby(shape: Shape, { w, d, tall, holes: all, doors: [door], windows }: ReturnType<typeof lobbyFrame>, stone: Paint, plan: Plan, coat: THREE.Color, roll: Dice, fine: number) {
  const clad = plan.neon ? { ...stone, wall: "enamel" as const } : dressed(`#${stone.colour.getHexString()}`), foot = plan.neon ? DARK : dressed("#5f5b57"), close = fine > 1, warm = new THREE.Color("#ffe2b4");
  sidesOf(shape, 0, 0, 0, w, d).forEach((side, face) => {
    side.quad(0, -3, side.width, 0, stone);
    const holes = all[face], inside = openRoom(0, 0, side.width, tall - 0.3, 9, ROOM.shop, roll);
    wall(side, 0, 0, side.width, tall, holes, stone, 0.4);
    if (close) {
      skirting(side, holes, foot, 0.3, 0.045);
      const top = Math.min(...holes.map(({ v1 }) => v1));
      for (const [a, b] of stretches(side, holes, 0.3, top)) slabs(side, a === 0 ? -0.03 : a, 0.3, b, top, clad);
      const count = Math.max(1, Math.round(side.width / 2.4));
      for (let i = 0; i < count; i++) side.soft(side.width * i / count - (i ? -0.004 : 0.03), top + 0.004, 0, side.width * (i + 1) / count - 0.004, tall, 0.03, clad, 0.006, "v");
      // Glass meets the stone in a slim frame of metal.
      for (const { u0, u1, v0, v1 } of holes) for (const [a, b, c, d] of [[u0, v0, u0 + 0.05, v1], [u1 - 0.05, v0, u1, v1], [u0 + 0.05, v1 - 0.05, u1 - 0.05, v1]]) side.soft(a, b, -0.2, c, d, 0.045, DARK, 0.006, "v");
    }
    for (const hole of holes) {
      if (face === 0 && door && door.u0 >= hole.u0 && door.u1 <= hole.u1) {
        doorIn(side, door, STEEL, STEEL, fine, { deep: 0.4, glazed: true, room: inside, close });
        for (const part of windows[0]) if (part.u0 >= hole.u0 - 0.01 && part.u1 <= hole.u1 + 0.01) windowIn(side, part, { frame: DARK, panes: [1, 1], deep: 0.4, close }, inside, fine);
        const roof = door.v1 + 0.35, from = hole.u0 - 0.4, to = hole.u1 + 0.4, metal = plan.neon ? DARK : STEEL;
        if (close) {
          side.soft(from, roof, 0, to, roof + 0.27, 2.6, metal, 0.02);
          // Lamps in its underside, and rods that hang it from the wall.
          for (let i = 0; i < 3; i++) for (const o of [0.8, 1.9]) {
            const u = from + (to - from) * (i + 0.5) / 3, at = (a: number, b: number) => side.at(u + a, roof - 0.004, o + b);
            shape.light([at(-0.08, -0.08), at(0.08, -0.08), at(0.08, 0.08), at(-0.08, 0.08)], plan.neon ? plan.glow : warm);
          }
          const hung = Math.min(tall - 0.15, roof + 1.5);
          if (hung > roof + 0.6) for (const u of [from + 0.25, to - 0.25]) {
            shape.tube([side.at(u, hung, 0.03), side.at(u, roof + 0.3, 2.1)], 0.016, metal, 8);
            shape.near(() => { side.boss(u, hung, 0.03, 0.05, 0.07, metal, 16); side.soft(u - 0.03, roof + 0.265, 2.04, u + 0.03, roof + 0.33, 2.16, metal, 0.006, "u", true); });
          }
          mat(side, door.u0 + 0.2, door.u1 - 0.2, 0.01, 0.1, 1.2);
          shape.near(() => {
            const left = hole.u0 - 0.45, right = hole.u1 + 0.45, number = 1 + plan.seed % 98;
            if (right < side.width) { entryPanel(side, right, 1.36, Math.min(16, plan.floors), 0.03); camera(side, right, Math.min(roof - 0.25, 2.75), 0.03); }
            if (left > 0) { bigNumber(side, left, 1.75, number, 0.3, DARK, 0.03); dryRiser(side, left, 0.72, 0.03); }
          });
        } else side.box(from, roof, 0, to, roof + 0.27, 2.6, metal);
        side.light(hole.u0 - 0.4, door.v1 + 0.44, hole.u1 + 0.4, door.v1 + 0.52, 2.61, plan.neon ? plan.glow : new THREE.Color("#ffe2b4"));
        side.shape.glow(side.at((hole.u0 + hole.u1) / 2, door.v1 + 0.4, 1.6), plan.neon ? plan.glow : new THREE.Color("#ffe2b4"), 14, 10);
      } else windowIn(side, windows[face].find(({ u0 }) => u0 === hole.u0) ?? hole, { frame: DARK, panes: [Math.max(1, Math.round((hole.u1 - hole.u0) / 1.8)), tall > 4.5 ? 2 : 1], deep: 0.4, close }, inside, fine, coat, 0.25);
    }
  });
}

/** Floor upon floor of glass between thin metal lines. */
export function raiseOffice(shape: Shape, plan: Plan, fine: number) {
  const roll = dice(plan.seed * 11 + 1), dark = plan.neon, coat = plan.chosen ? new THREE.Color(roll.pick(COATS)).lerp(plan.body, 0.4) : new THREE.Color(roll.pick(COATS)).lerp(plan.trim, dark ? 0.35 : 0.1), kind = dark ? ROOM.neon : ROOM.office;
  const metal = paint("plain", plan.chosen ? plan.body : dark ? plan.body.clone().lerp(new THREE.Color("#3a4152"), 0.5) : roll.pick(["#8d959b", "#4a4f55", "#c9ccce", "#6e5f4e"])), stone = paint(dark ? "concrete" : "stone", dark ? "#4b5060" : roll.pick(["#b7ae9f", "#8e8a83", "#c9c2b4"]));
  const { inside, frame } = groundFloor(plan), ground = frame as ReturnType<typeof lobbyFrame>, { crown, top, step, tall: street } = ground;
  const w = plan.width - 1.2, d = plan.depth - 1.2, sides = sidesOf(shape, 0, 0, 0, w, d);
  lobby(shape, ground, stone, plan, coat, roll, fine);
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
  skyline(shape, w, d, top, crown, plan, metal, roll, fine, inside?.roof ?? null);
}

/** A tower that gets slimmer as it climbs, with stone piers between its windows. */
export function raiseTower(shape: Shape, plan: Plan, fine: number) {
  const roll = dice(plan.seed * 7 + 9), dark = plan.neon, { inside, frame } = groundFloor(plan), ground = frame as ReturnType<typeof lobbyFrame>, { tall: street, tiers } = ground, kind = dark ? ROOM.neon : ROOM.office;
  const tone = plan.chosen ? plan.body : dark ? plan.body.clone().lerp(new THREE.Color("#4a5168"), 0.55) : plan.body.clone().lerp(new THREE.Color("#c4b8a2"), 0.6), main = paint(plan.wall ?? (dark ? "concrete" : roll.pick(["stone", "brick", "concrete"] as const)), tone);
  const pale = paint("plain", tone.clone().lerp(new THREE.Color("#ffffff"), dark ? 0.08 : 0.35)), coat = new THREE.Color(roll.pick(COATS));
  lobby(shape, ground, pale, plan, coat, roll, fine);
  let v = street, last = { w: 0, d: 0 };
  tiers.forEach(({ w, d, from, to, storeys }, tier) => {
    const tall = (to - from) / storeys, sides = sidesOf(shape, 0, 0, 0, w, d);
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
    if (tier < tiers.length - 1) flatRoof(shape, 0, 0, w, d, v, 0.7, main, pale);
  });
  skyline(shape, last.w, last.d, v, plan.height - v, plan, main, roll, fine, inside?.roof ?? null);
}

const GATE = paint("plain", "#a9aeb0");

/** A works hall: ribbed metal on brick, tall doors, and daylight from high windows. */
export function raiseHall(shape: Shape, plan: Plan, fine: number) {
  const roll = dice(plan.seed * 5 + 2), ground = groundFloor(plan).frame as ReturnType<typeof hallFrame>, { w, d, z, alongX, flat, rise, eave, foot } = ground;
  const skin = paint(plan.wall ?? "seam", plan.body), brick = paint("brick", "#8c5341"), frame = paint("plain", "#33383c"), roofing = paint("seam", "#7f888d"), warn = paint("plain", "#d6a02c");
  sidesOf(shape, 0, 0, z, w, d).forEach((side, face) => {
    const bays = ground.bays(face), bay = side.width / bays, holes = ground.windows[face], all = face === 0 ? ground.doors : [], gates = all.filter(({ kind }) => kind === "gate"), person = all.find(({ kind }) => kind === "leaf");
    side.quad(0, -3, side.width, 0, brick, 0.03);
    const close = fine > 1;
    wall(side, 0, 0, side.width, foot, all.map((hole) => ({ ...hole, v1: Math.min(hole.v1, foot) })), brick, 0.2);
    // Bricks end under a ledge of concrete.
    if (close) for (const [a, b] of stretches(side, all, foot - 0.05, foot + 0.03)) side.soft(a === 0 ? -0.05 : a, foot - 0.05, 0, b, foot + 0.03, 0.05, dressed("#a29e96"), 0.012);
    if (close) cornerBricks(side, 0, foot - 0.05, brick);
    wall(side, 0, foot, side.width, eave, [...all.filter((hole) => hole.v1 > foot).map((hole) => ({ ...hole, v0: foot })), ...holes], skin, 0.2, frame);
    for (const gate of gates) {
      const strips = Math.max(4, Math.round((gate.v1 - gate.v0) / 0.6));
      if (gate.real) shape.hang({ leaf: GATE, metal: STEEL, fine });
      else for (let i = 0; i < strips; i++) side.box(gate.u0, gate.v0 + (gate.v1 - gate.v0) * i / strips + 0.015, -0.18, gate.u1, gate.v0 + (gate.v1 - gate.v0) * (i + 1) / strips, -0.1, GATE);
      for (const u of [gate.u0 - 0.16, gate.u1]) if (close) side.soft(u, 0, 0, u + 0.16, gate.v1 + 0.16, 0.08, frame, 0.01, "v"); else side.box(u, 0, 0, u + 0.16, gate.v1 + 0.16, 0.08, frame);
      if (close) side.soft(gate.u0 - 0.16, gate.v1, 0, gate.u1 + 0.16, gate.v1 + 0.22, 0.1, frame, 0.01);
      else side.box(gate.u0 - 0.16, gate.v1, 0, gate.u1 + 0.16, gate.v1 + 0.22, 0.1, frame);
      // Posts that keep a truck off the frame: yellow with black bands, filled with concrete to a round top.
      if (close) for (const u of [gate.u0 - 0.45, gate.u1 + 0.45]) {
        const [x, , z0] = side.at(u, 0, 0.6), black = paint("plain", "#1d1e20");
        shape.post(x, -0.5, 0.95, z0, 0.085, warn, 16);
        shape.post(x, 0.95, 0.99, z0, 0.085, warn, 16, 0.045);
        for (const v of [0.35, 0.65]) shape.tube([[x, v, z0], [x, v + 0.12, z0]], 0.0865, black, 16);
      } else if (fine > 0) for (const u of [gate.u0 - 0.55, gate.u1 + 0.35]) side.box(u, -0.5, 0.5, u + 0.2, 0.95, 0.7, warn, { back: true });
      lantern(side, (gate.u0 + gate.u1) / 2, gate.v1 + 0.35);
    }
    if (person) { doorIn(side, person, paint("plain", "#7a2f28"), frame, fine, { deep: 0.2, close }); lantern(side, (person.u0 + person.u1) / 2, 2.45); }
    const room = openRoom(0, 0, side.width, eave, 12, ROOM.office, roll);
    for (const hole of holes) windowIn(side, hole, { frame, panes: [Math.max(2, Math.round((hole.u1 - hole.u0) / 0.9)), 2], deep: 0.2, bar: 0.05 }, room, fine);
    for (let i = 0; i <= bays; i++) { const u = Math.min(side.width - 0.24, Math.max(0, bay * i - 0.12)); side.box(u, 0, 0, u + 0.24, eave, 0.12, frame); }
    shape.near(() => {
      if (person) { bell(side, person.u1 + 0.16, 1.2); numberPlate(side, person.u1 + 0.35, 1.72, 1 + plan.seed % 98); }
      const posts = Array.from({ length: bays + 1 }, (_, i): Hole => ({ u0: bay * i - 0.15, u1: bay * i + 0.15, v0: 0, v1: eave }));
      const at = (places: number[], wide: number, low: number, high: number) => spot(side, [...all, ...holes, ...posts], places.map((share) => share * side.width), wide, low, high, 0.1);
      if (!face) return;
      const air = at([0.3, 0.62, 0.2, 0.8], 1, foot + 0.15, foot + 0.9), box = at([0.42, 0.55, 0.12, 0.88], 0.5, 0.3, 0.95), water = face === 1 ? at([0.08, 0.2, 0.7], 0.9, 0.3, 0.8) : null;
      if (air !== null) louvre(side, air - 0.45, foot + 0.18, air + 0.45, foot + 0.88);
      if (box !== null) meterBox(side, box, 0.62);
      if (water !== null) tap(side, water, 0.6);
    });
    if (fine > 0 && !flat && (face % 2 === 0) === alongX) downpipe(side, Math.min(bay / 2, 0.55), eave - 0.1, 0.2, frame, fine, 0.03, 3);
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
