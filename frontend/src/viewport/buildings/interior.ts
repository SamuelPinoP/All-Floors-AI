import * as THREE from "three";
import { makePiece, tasteOf, type Taste } from "./furniture";
import type { Hole } from "./frames";
import { dice, type Dice, type Plan } from "./plan";
import type { Rect } from "./cuts";
import { raiseFlight, raiseRails } from "./flights";
import { raiseShaft } from "./lifts";
import { footOf, type Block, type Inside, type Opening, type Room, type Storey, type Use } from "./rooms";
import { paint, Side, type Paint, type Point, type Shade, type Shape } from "./shape";

const WHITE = paint("plain", "#f1eee6"), CEILING = paint("plain", "#f3f0ea"), DARK = paint("plain", "#2b2d30"), DIM = paint("plain", "#4a453d");
const WARM = new THREE.Color("#ffdcab");
/** A cord thin enough to hang a lamp from. */
const CORD = 0.012;

/** The inner side of a room's wall. `u` runs to the right seen from in the room, and `v` is a height over the building's foot. */
function wallOf(shape: Shape, { x0, z0, x1, z1 }: Room, wall: number): Side {
  if (wall === 0) return new Side(shape, [x1, 0, z1], [-1, 0], x1 - x0);
  if (wall === 1) return new Side(shape, [x1, 0, z0], [0, 1], z1 - z0);
  return wall === 2 ? new Side(shape, [x0, 0, z0], [1, 0], x1 - x0) : new Side(shape, [x0, 0, z1], [0, -1], z1 - z0);
}

/** Where an opening is on that side. */
function holeOn({ x0, z0, x1, z1 }: Room, { wall, a, b, v0, v1 }: Opening): Hole {
  const [u0, u1] = wall === 0 ? [x1 - b, x1 - a] : wall === 1 ? [a - z0, b - z0] : wall === 2 ? [a - x0, b - x0] : [z1 - b, z1 - a];
  return { u0, u1, v0, v1 };
}

interface Source { at: Point; way: Point; area: number }

/** Light in the rooms of a building: from the sky through every window, from the lamps, and less of both in corners. */
export function lightOf(storeys: Storey[]): Shade {
  const all = storeys.flatMap(litRooms);
  return ([x, y, z], [nx, ny, nz]) => {
    let nearest = all[0], away = Infinity;
    for (const item of all) {
      const { x0, x1, z0, z1 } = item.room, gap = Math.max(x0 - x, x - x1, z0 - z, z - z1, 0) + Math.max(item.floor - y, y - item.ceiling, 0) * 8;
      if (gap < away) { away = gap; nearest = item; }
    }
    const { room, sources, even, glow, floor, ceiling } = nearest;
    let sky = even * 2.8, lamp = 0.16 + glow * 0.34;
    for (const { at, way, area } of sources) {
      const dx = at[0] - x, dy = at[1] - y, dz = at[2] - z, square = dx * dx + dy * dy + dz * dz, r = Math.sqrt(square) || 1;
      const leaves = -(dx * way[0] + dz * way[2]) / r, meets = ((nx * dx + ny * dy + nz * dz) / r + 0.12) / 1.12;
      if (leaves > 0 && meets > 0) sky += area * leaves * meets / (Math.PI * square + area) * 1.9;
    }
    for (const [i, at] of [...room.lamps, ...room.glows].entries()) {
      const dx = at[0] - x, dy = at[1] - y, dz = at[2] - z, square = dx * dx + dy * dy + dz * dz, r = Math.sqrt(square) || 1, meets = ((nx * dx + ny * dy + nz * dz) / r + 0.25) / 1.25;
      if (meets <= 0) continue;
      // A flame is seen by day too.
      if (i < room.lamps.length) lamp += meets * 2 / (square * 0.6 + 1); else { lamp += meets * 1.3 / (square * 0.8 + 0.5); sky += meets * 0.5 / (square * 0.8 + 0.5); }
    }
    // Corners are darker: how near the walls, the floor and the ceiling are that this doesn't lie in.
    let open = 1;
    const near = (gap: number, facing: number, least: number, reach: number) => { if (Math.abs(facing) < 0.6) open *= least + (1 - least) * Math.min(1, Math.max(0, gap) / reach) ** 0.7; };
    near(x - room.x0, nx, 0.72, 0.6); near(room.x1 - x, nx, 0.72, 0.6);
    near(z - room.z0, nz, 0.72, 0.6); near(room.z1 - z, nz, 0.72, 0.6);
    near(y - floor, ny, 0.62, 0.5); near(ceiling - y, ny, 0.8, 0.5);
    return [Math.min(2.8, 0.40 + sky * 1.8) * open, lamp * (0.35 + 0.65 * open)];
  };
}

/** The rooms of a floor, with where their light comes from. */
function litRooms({ rooms, floor, ceiling }: Storey) {
  const lit = rooms.map((room) => {
    const sources: Source[] = [];
    for (const opening of room.openings) {
      if (opening.sort === "way") continue;
      const { wall, a, b, v0, v1 } = opening, patch = Math.max(1.4, Math.sqrt((room.x1 - room.x0) * (room.z1 - room.z0)) / 6), across = Math.max(1, Math.round((b - a) / patch)), up = Math.max(1, Math.round((v1 - v0) / patch));
      // Doors let in less: they are closed most of the time, unless they are glass.
      const share = opening.sort === "door" ? 0.45 : 1, way: Point = [wall === 1 ? -1 : wall === 3 ? 1 : 0, 0, wall === 0 ? -1 : wall === 2 ? 1 : 0];
      for (let i = 0; i < across; i++) for (let j = 0; j < up; j++) {
        const s = a + (b - a) * (i + 0.5) / across, y = v0 + (v1 - v0) * (j + 0.5) / up;
        sources.push({ at: wall === 0 ? [s, y, room.z1] : wall === 1 ? [room.x1, y, s] : wall === 2 ? [s, y, room.z0] : [room.x0, y, s], way, area: (b - a) * (v1 - v0) / across / up * share });
      }
    }
    const w = room.x1 - room.x0, d = room.z1 - room.z0, h = ceiling - floor, around = 2 * (w * d + w * h + d * h);
    return { room, sources, even: sources.reduce((sum, { area }) => sum + area, 0) / around, glow: room.lamps.length * 5.5 / around };
  });
  // A room without a window still gets some light through the way into the next one.
  const most = Math.max(0, ...lit.map(({ even }) => even));
  return lit.map((item) => ({ ...item, floor, ceiling, even: Math.max(item.even, most * 0.4) }));
}

/**
 * The light around one piece of furniture: worked out at the corners of its box for the six ways a face
 * can look, and mixed from those for everything in between.
 */
function around(shade: Shade, { x0, y0, z0, x1, y1, z1 }: Block): Shade {
  const xs = [x0, x1], ys = [y0, y1], zs = [z0, z1], known = new Float32Array(8 * 6 * 2), mixed: [number, number] = [0, 0];
  for (let corner = 0; corner < 8; corner++) WAYS.forEach((way, i) => {
    const light = shade([xs[corner & 1], ys[corner >> 1 & 1], zs[corner >> 2]], way);
    known[(corner * 6 + i) * 2] = light[0];
    known[(corner * 6 + i) * 2 + 1] = light[1];
  });
  const share = (value: number, low: number, high: number) => Math.min(1, Math.max(0, (value - low) / Math.max(0.01, high - low)));
  return ([x, y, z], [nx, ny, nz]) => {
    const u = share(x, x0, x1), v = share(y, y0, y1), w = share(z, z0, z1), sum = nx * nx + ny * ny + nz * nz || 1, facing = [nx > 0 ? 0 : 1, ny > 0 ? 2 : 3, nz > 0 ? 4 : 5], parts = [nx * nx / sum, ny * ny / sum, nz * nz / sum];
    let sky = 0, lamp = 0;
    for (let corner = 0; corner < 8; corner++) {
      const weight = (corner & 1 ? u : 1 - u) * (corner >> 1 & 1 ? v : 1 - v) * (corner >> 2 ? w : 1 - w);
      if (weight > 0) for (let axis = 0; axis < 3; axis++) {
        const at = (corner * 6 + facing[axis]) * 2, part = weight * parts[axis];
        sky += known[at] * part;
        lamp += known[at + 1] * part;
      }
    }
    mixed[0] = sky; mixed[1] = lamp;
    return mixed;
  };
}
const WAYS: Point[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

/** Lines to cut a surface along: close together at its edges, where its light changes, and at every hole. */
function lines(low: number, high: number, holes: number[], step: number, edges: number[]): number[] {
  const must = [low, high, ...holes.filter((value) => value > low + 0.001 && value < high - 0.001)], wish = edges.flatMap((edge) => [low + edge, high - edge]);
  const count = Math.max(1, Math.round((high - low) / step));
  for (let i = 1; i < count; i++) wish.push(low + (high - low) * i / count);
  const kept = [...new Set(must)];
  for (const value of wish) if (value > low && value < high && kept.every((other) => Math.abs(other - value) > Math.min(0.1, step * 0.3))) kept.push(value);
  return kept.sort((a, b) => a - b);
}

interface Look { floor: Paint; walls: Paint; accent: Paint; ceiling: Paint; trim: Paint; beams: Paint | null }

const WALLS_IN = ["#f0e8da", "#e6e4da", "#dfe4e2", "#efe0cf", "#dde2d6"], ACCENTS = ["#7f9183", "#5d7484", "#b27a5c", "#c0a064", "#8d8496", "#a9b3a0", "#6f7f78"], BOARDS = ["#b98d5d", "#c69c68", "#8c6343", "#a5764a", "#cdb18c"];

function lookOf(use: Use, plan: Plan, taste: Taste, roll: Dice): Look {
  const walls = paint("plain", roll.pick(WALLS_IN)), boards = paint("parquet", roll.pick(BOARDS)), trim = WHITE;
  const base: Look = { floor: boards, walls, accent: roll.chance(0.6) ? paint("plain", roll.pick(ACCENTS)) : walls, ceiling: CEILING, trim, beams: null };
  if (plan.spooky) {
    const walls = paint("plain", roll.pick(["#827c6c", "#756d76", "#857563", "#6f7b74"]));
    return { floor: paint("planks", roll.pick(["#6d5a48", "#776552"])), walls, accent: paint("planks", "#6b5b4b"), ceiling: paint("plain", "#8d8678"), trim: paint("wood", "#4a3c30"), beams: taste.dark };
  }
  if (use === "kitchen") return { ...base, floor: roll.chance(0.6) ? paint("tile", roll.pick(["#d9d3c4", "#b9c2bd", "#c9a98a"])) : boards };
  if (use === "bath") return { ...base, floor: paint("tile", roll.pick(["#dcd9d0", "#aebbb9", "#c8b9a4", "#8f9a9c"])), walls: paint("plain", roll.pick(["#eceae3", "#dfe6e6"])), accent: paint("tile", roll.pick(["#e9e7df", "#9db4b3", "#b9c4c0", "#c9a98f"])) };
  if (use === "hallway") return { ...base, floor: paint("tile", roll.pick(["#cfc9bb", "#a7aeb0", "#d8cdb8"])), accent: paint("plain", roll.pick(ACCENTS)) };
  if (use === "shop") return { ...base, floor: roll.pick([boards, paint("tile", "#d2ccc0"), paint("planks", "#a98258")]), walls: roll.chance(0.3) ? paint("brick", roll.pick(["#a86a52", "#d9d2c6"])) : walls };
  if (use === "lobby") return { ...base, floor: paint("slabs", roll.pick(["#d9d4ca", "#b9b6b0", "#8f908f"])), walls: roll.pick([paint("stone", "#c9c1b2"), paint("concrete", "#b9b6af"), walls]), accent: taste.wood, trim: DARK };
  if (use === "office") return { ...base, floor: paint("slabs", roll.pick(["#8b8f92", "#a59f94", "#777c80"])), walls, accent: walls, trim: DARK };
  if (use === "works") return { floor: paint("concrete", "#a9a8a3"), walls: plan.wall === "brick" ? paint("brick", "#a3705a") : paint("seam", "#b9c0c2"), accent: paint("brick", "#9a6650"), ceiling: paint("seam", "#8f979a"), trim: paint("plain", "#4b5257"), beams: paint("plain", "#5b6469") };
  // Oak beams in old houses, and none in new ones.
  return { ...base, beams: plan.look === "house" && roll.chance(0.55) ? taste.dark : null };
}

/** `over` is the hole in the ceiling that stairs go up through. */
function shell(shape: Shape, storey: Storey, room: Room, look: Look, plan: Plan, fine: number, shade: Shade, over: Rect | null, upper: boolean) {
  // Light changes more slowly across a big room, so it needs no more points than a small one.
  const { floor, ceiling, well } = storey, { x0, z0, x1, z1 } = room, step = [1.7, 1, 0.75][fine] * Math.min(2, Math.max(1, Math.sqrt((x1 - x0) * (z1 - z0)) / 8)), edges = fine > 0 ? [0.12, 0.42] : [0.4];
  const flat = (y: number, up: boolean, paintOf: Paint, hole: Rect | null) => {
    const xs = lines(x0, x1, hole ? [hole.x0, hole.x1] : [], step, edges), zs = lines(z0, z1, hole ? [hole.z0, hole.z1] : [], step, edges);
    const lit = xs.map((x) => zs.map((z) => shade([x, y, z], [0, up ? 1 : -1, 0])));
    for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < zs.length; j++) {
      if (hole && (xs[i] + xs[i + 1]) / 2 > hole.x0 && (xs[i] + xs[i + 1]) / 2 < hole.x1 && (zs[j] + zs[j + 1]) / 2 > hole.z0 && (zs[j] + zs[j + 1]) / 2 < hole.z1) continue;
      const [a, b, c, d] = [xs[i], xs[i + 1], zs[j], zs[j + 1]], [p, q, r, s] = [lit[i][j], lit[i + 1][j], lit[i][j + 1], lit[i + 1][j + 1]];
      if (up) shape.face([[a, y, d], [b, y, d], [b, y, c], [a, y, c]], paintOf, [[a, -d], [b, -d], [b, -c], [a, -c]], undefined, undefined, [r, s, q, p]);
      else shape.face([[a, y, c], [b, y, c], [b, y, d], [a, y, d]], paintOf, [[a, c], [b, c], [b, d], [a, d]], undefined, undefined, [p, q, s, r]);
    }
  };
  flat(floor, true, look.floor, well);
  flat(ceiling, false, look.ceiling, over);
  const home = !["works", "lobby", "office"].includes(room.use);
  for (let wall = 0; wall < 4; wall++) {
    const side = wallOf(shape, room, wall), openings = room.openings.filter((opening) => opening.wall === wall), holes = openings.map((opening) => holeOn(room, opening)), skin = wall === 2 ? look.accent : look.walls;
    const us = lines(0, side.width, holes.flatMap(({ u0, u1 }) => [u0, u1]), step, edges), vs = lines(floor, ceiling, holes.flatMap(({ v0, v1 }) => [v0, v1]), step, edges);
    const lit = us.map((u) => vs.map((v) => shade(side.at(u, v), side.normal)));
    for (let i = 0; i + 1 < us.length; i++) for (let j = 0; j + 1 < vs.length; j++) {
      const [a, b, c, d] = [us[i], us[i + 1], vs[j], vs[j + 1]], u = (a + b) / 2, v = (c + d) / 2;
      if (holes.some((hole) => u > hole.u0 && u < hole.u1 && v > hole.v0 && v < hole.v1)) continue;
      shape.face([side.at(a, c), side.at(b, c), side.at(b, d), side.at(a, d)], skin, [[a, c], [b, c], [b, d], [a, d]], side.normal, undefined, [lit[i][j], lit[i + 1][j], lit[i + 1][j + 1], lit[i][j + 1]]);
    }
    openings.forEach(({ sort, deep }, i) => {
      const hole = holes[i], { u0, u1, v0, v1 } = hole, trim = sort === "way" && home ? skin : look.trim, { at } = { at: side.at.bind(side) };
      shape.face([at(u0, v0, 0), at(u0, v0, -deep), at(u0, v1, -deep), at(u0, v1, 0)], trim, [[0, v0], [deep, v0], [deep, v1], [0, v1]]);
      shape.face([at(u1, v0, -deep), at(u1, v0, 0), at(u1, v1, 0), at(u1, v1, -deep)], trim, [[0, v0], [deep, v0], [deep, v1], [0, v1]]);
      shape.face([at(u0, v1, -deep), at(u1, v1, -deep), at(u1, v1, 0), at(u0, v1, 0)], trim);
      shape.face([at(u0, v0, 0), at(u1, v0, 0), at(u1, v0, -deep), at(u0, v0, -deep)], sort === "window" ? trim : look.floor, [[u0, 0], [u1, 0], [u1, deep], [u0, deep]]);
      if (upper && sort === "window") frameIn(side, hole, deep, plan, fine);
      if (fine === 0) return;
      // Boards around it, and a sill to put things on.
      const wide = room.use === "works" ? 0.06 : 0.075, out = 0.018, c = { bottom: false };
      side.box(u0 - wide, v1, 0, u1 + wide, v1 + wide, out + 0.006, look.trim, { bottom: true });
      for (const [a, b] of [[u0 - wide, u0], [u1, u1 + wide]]) side.box(a, sort === "window" ? v0 : floor, 0, b, v1, out, look.trim, { ...c, top: false });
      if (sort === "window") side.box(u0 - wide - 0.02, v0 - 0.035, 0, u1 + wide + 0.02, v0, 0.07, look.trim, { bottom: true });
    });
    // A skirting board along the floor, and in halls a stripe to stay behind.
    const high = room.use === "works" ? 0.16 : 0.1;
    let from = 0;
    for (const hole of [...holes.filter(({ v0 }) => v0 < floor + high).sort((a, b) => a.u0 - b.u0), { u0: side.width + 0.075, u1: 0, v0: 0, v1: 0 }]) {
      const to = Math.min(side.width, hole.u0 - 0.075);
      if (to - from > 0.05) side.box(from, floor, 0, to, floor + high, 0.016, look.trim, { bottom: false });
      from = hole.u1 + 0.075;
    }
    if (["living", "bedroom", "study"].includes(room.use) && plan.look !== "villa" || room.use === "bedroom") openings.forEach((opening, i) => { if (opening.sort === "window") curtains(side, holes[i], storey, room, wall, fine, dice(plan.seed * 3 + wall * 7 + i)); });
  }
  if (look.beams && fine > 0) beams(shape, storey, room, look.beams, over);
}

/** The inner side of a window upstairs: its frame, bars and glass. From outside it shows a painted room, so nothing up there is drawn before somebody comes. */
function frameIn(side: Side, { u0, v0, u1, v1 }: Hole, deep: number, plan: Plan, fine: number) {
  const villa = !["house", "apartments"].includes(plan.look), look = plan.spooky ? DIM : villa ? DARK : WHITE, bar = villa ? 0.055 : 0.06, back = -deep - 0.035, front = -deep + 0.004, faces = { sides: fine > 0, top: fine > 0, bottom: fine > 0 };
  const across = villa ? Math.max(1, Math.round((u1 - u0) / 1.5)) : 2, down = villa ? 1 : v1 - v0 > 1.1 ? 3 : 2, piece = (a: number, b: number, c: number, d: number) => side.box(a, b, back, c, d, front, look, faces);
  piece(u0, v0, u1, v0 + bar);
  piece(u0, v1 - bar, u1, v1);
  piece(u0, v0 + bar, u0 + bar, v1 - bar);
  piece(u1 - bar, v0 + bar, u1, v1 - bar);
  for (let i = 1; i < across; i++) { const u = u0 + (u1 - u0) * i / across; piece(u - bar * 0.4, v0 + bar, u + bar * 0.4, v1 - bar); }
  for (let i = 1; i < down; i++) { const v = v0 + (v1 - v0) * i / down; piece(u0 + bar, v - bar * 0.3, u1 - bar, v + bar * 0.3); }
  side.screen(u0, v0, u1, v1, back + 0.01, true);
}

/** Beams across the short way of a room, but not across the stairs. */
function beams(shape: Shape, { ceiling }: Storey, { x0, z0, x1, z1, use }: Room, look: Paint, over: Rect | null) {
  const alongX = x1 - x0 < z1 - z0, long = alongX ? z1 - z0 : x1 - x0, works = use === "works", count = Math.max(2, Math.round(long / (works ? 3 : 1.05))), wide = works ? 0.11 : 0.075, high = works ? 0.34 : 0.15;
  for (let i = 0; i < count; i++) {
    const at = (alongX ? z0 : x0) + long * (i + 0.5) / count;
    const [low, end] = alongX ? [x0, x1] : [z0, z1], [near, far, from, to] = !over ? [0, 0, 0, 0] : alongX ? [over.z0, over.z1, over.x0, over.x1] : [over.x0, over.x1, over.z0, over.z1];
    for (const [a, b] of over && at + wide > near && at - wide < far ? [[low, from], [to, end]] : [[low, end]]) {
      if (b - a < 0.02) continue;
      if (alongX) shape.box(a, ceiling - high, at - wide, b, ceiling, at + wide, look, { bottom: true, top: false });
      else shape.box(at - wide, ceiling - high, a, at + wide, ceiling, b, look, { bottom: true, top: false });
    }
  }
}

/** Cloth on both sides of a window, in folds. It ends over whatever stands under the window. */
function curtains(side: Side, { u0, u1, v0, v1 }: Hole, { floor, ceiling }: Storey, room: Room, wall: number, fine: number, roll: Dice) {
  const top = Math.min(ceiling - 0.06, v1 + 0.16), wide = Math.min(0.42, (u1 - u0) * 0.3), out = 0.085, look = paint("cloth", roll.pick(["#e9e0cf", "#c9b79a", "#8fa1a3", "#b98a70", "#dcd8cf", "#7f8f7f"]));
  const low = Math.max(0, u0 - 0.2), high = Math.min(side.width, u1 + 0.2), below = room.pieces.some((piece) => {
    const foot = footOf(piece), hole = holeOn(room, { wall: wall as Opening["wall"], a: wall % 2 ? foot.z0 : foot.x0, b: wall % 2 ? foot.z1 : foot.x1, v0: 0, v1: 0, sort: "window", deep: 0 });
    const gap = [room.z1 - foot.z1, room.x1 - foot.x1, foot.z0 - room.z0, foot.x0 - room.x0][wall];
    return piece.solid && gap < 0.25 && hole.u0 < high && hole.u1 > low;
  });
  const foot = below || v0 - floor > 1.2 ? v0 - 0.1 : floor + 0.03;
  side.box(low - 0.02, top - 0.02, out - 0.01, high + 0.02, top, out + 0.012, DARK, { back: true });
  const folds = fine > 1 ? 14 : 7;
  for (const [a, b] of [[low, low + wide], [high - wide, high]]) {
    const wave = (i: number) => out + Math.sin(i / folds * Math.PI * 2 * (folds / 4)) * 0.028, slope = (i: number): Point => {
      const lean = Math.cos(i / folds * Math.PI * 2 * (folds / 4)) * 1.1, p = side.at(1, 0), q = side.at(0, 0);
      return [side.normal[0] - (p[0] - q[0]) * lean, 0.05, side.normal[2] - (p[2] - q[2]) * lean];
    };
    for (let i = 0; i < folds; i++) {
      const p = a + (b - a) * i / folds, q = a + (b - a) * (i + 1) / folds, uv: [number, number][] = [[p, foot], [q, foot], [q, top], [p, top]], corners: [Point, Point, Point, Point] = [side.at(p, foot, wave(i)), side.at(q, foot, wave(i + 1)), side.at(q, top - 0.01, wave(i + 1)), side.at(p, top - 0.01, wave(i))];
      const unit = (n: Point): Point => { const long = Math.hypot(...n); return [n[0] / long, n[1] / long, n[2] / long]; }, near = unit(slope(i)), next = unit(slope(i + 1));
      side.shape.face(corners, look, uv, undefined, [near, next, next, near]);
      side.shape.face([corners[1], corners[0], corners[3], corners[2]], look, [uv[1], uv[0], uv[3], uv[2]], side.normal.map((value) => -value) as Point);
    }
  }
}

/** Shade on the floor around what stands on it: the same floor, with less light towards the middle. */
function shadeUnder(shape: Shape, room: Room, floor: number, look: Paint, shade: Shade) {
  const reach = 0.2, y = floor + 0.004;
  for (const piece of room.pieces) {
    if (!piece.solid || piece.kind === "core") continue;
    const { x0, x1, z0, z1 } = footOf(piece), clip = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
    const xs = [x0 - reach, x0 + 0.03, x1 - 0.03, x1 + reach].map((value) => clip(value, room.x0, room.x1)), zs = [z0 - reach, z0 + 0.03, z1 - 0.03, z1 + reach].map((value) => clip(value, room.z0, room.z1));
    const dark = (i: number, j: number) => (i % 3 === 0 || j % 3 === 0 ? 1 : 0.42);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      if (xs[i + 1] - xs[i] < 0.002 || zs[j + 1] - zs[j] < 0.002) continue;
      const order = [[i, j + 1], [i + 1, j + 1], [i + 1, j], [i, j]];
      let k = 0;
      shape.shade = (at, normal) => { const [p, q] = order[k++], [sky, lamp] = shade(at, normal), share = dark(p, q); return [sky * share, lamp * share]; };
      shape.face(order.map(([p, q]) => [xs[p], y, zs[q]]) as [Point, Point, Point, Point], look, order.map(([p, q]) => [xs[p], -zs[q]]));
    }
  }
  shape.shade = shade;
}

function lamps(shape: Shape, { ceiling }: Storey, room: Room, taste: Taste, fine: number, roll: Dice) {
  const n = fine > 0 ? 18 : 8, metal = roll.pick([DARK, paint("enamel", "#b08a4a"), taste.metal]), cloth = paint("cloth", "#efe4cf"), round = roll.chance(0.5);
  for (const [x, y, z] of room.lamps) {
    if (room.use === "lobby" || room.use === "office") {
      // A flat ring of light.
      const r = 0.75, w = 0.07;
      for (let i = 0; i < (fine > 0 ? 28 : 12); i++) {
        const count = fine > 0 ? 28 : 12, a = i / count * Math.PI * 2, b = (i + 1) / count * Math.PI * 2, on = (angle: number, out: number, up: number): Point => [x + Math.cos(angle) * out, up, z + Math.sin(angle) * out];
        shape.light([on(a, r - w, y), on(b, r - w, y), on(b, r, y), on(a, r, y)], WARM);
        shape.face([on(b, r, y), on(a, r, y), on(a, r, y + 0.06), on(b, r, y + 0.06)], DARK);
        shape.face([on(a, r - w, y), on(b, r - w, y), on(b, r - w, y + 0.06), on(a, r - w, y + 0.06)], DARK);
        shape.face([on(b, r - w, y + 0.06), on(b, r, y + 0.06), on(a, r, y + 0.06), on(a, r - w, y + 0.06)], DARK, undefined, [0, 1, 0]);
      }
      for (let i = 0; i < 3; i++) { const a = i * 2.094, cx = x + Math.cos(a) * (r - w / 2), cz = z + Math.sin(a) * (r - w / 2); shape.box(cx - CORD / 2, y + 0.05, cz - CORD / 2, cx + CORD / 2, ceiling, cz + CORD / 2, DARK, { top: false }); }
      continue;
    }
    shape.box(x - CORD / 2, y + 0.2, z - CORD / 2, x + CORD / 2, ceiling, z + CORD / 2, DARK, { top: false });
    const works = room.use === "works", r = works ? 0.32 : round ? 0.24 : 0.2, high = works ? 0.2 : 0.22;
    shape.post(x, y, y + high, z, r, works || !round ? metal : cloth, n, works || !round ? 0.05 : r * 0.62);
    // The inside of the shade, bright when the lamp is on.
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2, b = (i + 1) / n * Math.PI * 2;
      shape.light([[x, y + 0.03, z], [x, y + 0.03, z], [x + Math.cos(b) * r * 0.93, y + 0.012, z + Math.sin(b) * r * 0.93], [x + Math.cos(a) * r * 0.93, y + 0.012, z + Math.sin(a) * r * 0.93]], WARM);
    }
  }
}

/** Cobwebs where the walls meet the ceiling: threads that sag from corner to corner. */
function webs(shape: Shape, { x0, z0, x1, z1 }: Room, ceiling: number, roll: Dice) {
  const look = paint("plain", "#c4c1b8"), thick = 0.004;
  for (const [x, z, ux, uz] of [[x0, z0, 1, 1], [x1, z0, -1, 1], [x1, z1, -1, -1], [x0, z1, 1, -1]] as const) {
    if (!roll.chance(0.75)) continue;
    const reach = roll.range(0.45, 0.95), rays = 6;
    const at = (ray: number, out: number): Point => {
      const angle = ray / (rays - 1) * Math.PI / 2;
      return [x + ux * (0.01 + Math.cos(angle) * reach * out), ceiling - 0.02 - reach * 0.55 * out * (0.35 + Math.sin(angle * 2)), z + uz * (0.01 + Math.sin(angle) * reach * out)];
    };
    const thread = (a: Point, b: Point) => {
      const top = (p: Point): Point => [p[0], p[1] + thick, p[2]];
      shape.face([a, b, top(b), top(a)], look);
      shape.face([b, a, top(a), top(b)], look);
    };
    for (let ray = 0; ray < rays; ray++) {
      thread(at(ray, 0), at(ray, 1));
      if (ray) for (const out of [0.3, 0.5, 0.7, 0.86, 1]) thread(at(ray - 1, out), at(ray, out));
    }
  }
}

/** The edges of the hole between two floors, as somebody on the stairs sees them. */
function edges(shape: Shape, { x0, x1, z0, z1 }: Rect, low: number, high: number, look: Paint) {
  shape.face([[x0, low, z0], [x1, low, z0], [x1, high, z0], [x0, high, z0]], look);
  shape.face([[x1, low, z1], [x0, low, z1], [x0, high, z1], [x1, high, z1]], look);
  shape.face([[x0, low, z1], [x0, low, z0], [x0, high, z0], [x0, high, z1]], look);
  shape.face([[x1, low, z0], [x1, low, z1], [x1, high, z1], [x1, high, z0]], look);
}

/**
 * Draws the rooms behind a building's doors: their walls, floors and ceilings, the stairs that go up from them, and what
 * stands in them. `shells` and `furniture` say of which floors: 0 is the street floor.
 */
export function raiseInside(shape: Shape, inside: Inside, plan: Plan, fine: number, { shells, furniture }: { shells: number[]; furniture: number[] }) {
  const taste = tasteOf(plan.seed, plan.look !== "house", plan.spooky), { storeys, stairs } = inside, shade = lightOf(storeys.filter((_, level) => shells.includes(level) || furniture.includes(level)));
  storeys.forEach((storey, level) => {
    if (!shells.includes(level) && !furniture.includes(level)) return;
    const roll = dice(plan.seed * 37 + 21 + level * 101), { floor, ceiling } = storey, above = storeys[level + 1];
    storey.rooms.forEach((room, i) => {
      const look = lookOf(room.use, plan, taste, roll), lamp = dice(plan.seed * 43 + Math.round(room.x0 * 11 + room.z0 * 17) + level * 211), over = above && i === 0 ? above.well : null;
      shape.shade = shade;
      if (shells.includes(level)) shape.into("inside", () => {
        shell(shape, i ? { ...storey, well: null } : storey, room, look, plan, fine, shade, over, level > 0);
        const stop = i === 0 && inside.stops.find((one) => Math.abs(one.floor - floor) < 0.1);
        if (stop) raiseShaft(shape, stop, plan, fine, look.accent);
        if (i || !stairs) return;
        if (above) {
          raiseFlight(shape, inside, stairs, level, plan, taste, look.walls, fine);
          edges(shape, above.well!, ceiling, above.floor, look.trim);
        }
        if (level && storey.frame !== inside.head) raiseRails(shape, stairs, floor, Boolean(above), plan, taste, fine);
      });
      if (furniture.includes(level)) shape.into("stuff", () => {
        lamps(shape, storey, room, taste, fine, lamp);
        if (plan.spooky && fine > 0) webs(shape, room, ceiling, lamp);
        if (fine > 0) shadeUnder(shape, room, floor, look.floor, shade);
        for (const piece of room.pieces) {
          const low = floor + (piece.y === undefined ? 0 : piece.y - piece.h / 2);
          shape.shade = around(shade, { ...footOf(piece), y0: low, y1: low + piece.h });
          makePiece(shape, piece, floor, taste, fine);
        }
      });
    });
  });
}
