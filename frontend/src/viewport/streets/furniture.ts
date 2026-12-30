import * as THREE from "three";
import type { SceneObject } from "../../types";
import { resolveAsset } from "../assets";
import { NIGHT_SIGNS, wordWidth, write } from "../buildings/lettering";
import { DARK, STEEL, leaves } from "../buildings/parts";
import { dice } from "../buildings/plan";
import { paint, sidesOf, type Paint, type Point, type Shape } from "../buildings/shape";
import { GAME_PIECES } from "../pieces/gamePieces";
import { raiseBridge } from "../pieces/bridges";
import { raiseWall } from "../pieces/walls";
import { buildCar, wheelsApart } from "./cars";

/** What a street thing is built from. */
export interface Piece {
  w: number;
  h: number;
  d: number;
  body: THREE.Color;
  trim: THREE.Color;
  glow: THREE.Color;
  seed: number;
  fine: number;
  /** Old iron lamps and warm light, or slim modern ones. */
  old: boolean;
  params: Record<string, unknown>;
  /** How high the ground is at each post of a fence. */
  feet?: number[];
  /** What the object is called, for a sign to say. */
  label?: string;
  /** A finished model draws its body, so only its lights and cloth are made here. */
  modelled: boolean;
}

/** A round tube through points, such as a lamp's arm. */
function tube(shape: Shape, path: Point[], radius: number, look: Paint, sides: number) {
  const rings = path.map((point, i) => {
    const from = new THREE.Vector3(...path[Math.max(0, i - 1)]), to = new THREE.Vector3(...path[Math.min(path.length - 1, i + 1)]);
    const way = to.sub(from).normalize(), across = new THREE.Vector3(1, 0, 0), up = new THREE.Vector3().crossVectors(across, way).normalize();
    return Array.from({ length: sides }, (_, k): Point => {
      const a = k / sides * Math.PI * 2, x = Math.cos(a) * radius, y = Math.sin(a) * radius;
      return [point[0] + across.x * x + up.x * y, point[1] + across.y * x + up.y * y, point[2] + across.z * x + up.z * y];
    });
  });
  const faces: { corners: [Point, Point, Point, Point]; look: Paint }[] = [];
  for (let i = 1; i < rings.length; i++) for (let k = 0; k < sides; k++) {
    const n = (k + 1) % sides;
    faces.push({ corners: [rings[i - 1][k], rings[i][k], rings[i][n], rings[i - 1][n]].reverse() as [Point, Point, Point, Point], look });
  }
  shape.curved(faces, 1.3);
}

const WARM = new THREE.Color(1.0, 0.66, 0.34), COOL = new THREE.Color(0.80, 0.90, 1.0);

function streetlight(shape: Shape, { h, body, trim, fine, old, params, modelled }: Piece) {
  const iron: Paint = { wall: "enamel", colour: body.clone().multiplyScalar(0.8) }, sides = [6, 10, 14][fine];
  // A finished model grows as a whole, with its lantern.
  const k = modelled ? h / 8 : 1;
  if (old) {
    const top = h * 0.86, reach = modelled ? 1.35 * k : Math.min(1.35, h * 0.17), z = reach, y = top - 0.02 * k;
    if (!modelled) {
      // A cast column with a swan neck, and a lantern hanging from it.
      shape.post(0, 0, 0.12, 0, 0.24, iron, sides);
      shape.post(0, 0.12, 0.95, 0, 0.15, iron, sides, 0.105);
      shape.post(0, 0.95, 1.03, 0, 0.135, iron, sides);
      shape.post(0, 1.03, top, 0, 0.075, iron, sides, 0.05);
      if (fine) for (const at of [h * 0.45, top - 0.05]) shape.post(0, at, at + 0.06, 0, 0.09, iron, sides);
      const bends = [5, 8, 12][fine], neck = Array.from({ length: bends + 1 }, (_, i): Point => {
        const a = i / bends * Math.PI;
        return [0, top + Math.sin(a) * reach * 0.62, reach / 2 - Math.cos(a) * reach / 2];
      });
      tube(shape, neck, 0.036, iron, Math.max(5, sides - 4));
      shape.post(0, y - 0.10, y + 0.02, z, 0.07, iron, sides, 0.05);
      shape.post(0, y - 0.22, y - 0.10, z, 0.27, iron, sides, 0.07);
      shape.post(0, y - 0.25, y - 0.22, z, 0.275, iron, sides);
      shape.post(0, y - 0.60, y - 0.55, z, 0.05, iron, sides, 0.14);
    }
    glass(shape, 0, y - 0.55 * k, y - 0.25 * k, z, 0.13 * k, 0.19 * k, sides, WARM);
    shape.glow([0, y - 0.40 * k, z], WARM, 170, 18, true);
  } else {
    const top = h * 0.97, reach = modelled ? 1.9 * k : Math.min(1.9, h * 0.24);
    if (!modelled) {
      shape.box(-0.17, 0, -0.17, 0.17, 0.05, 0.17, iron);
      shape.post(0, 0.05, 1.3, 0, 0.095, iron, sides);
      shape.post(0, 1.3, h * 0.80, 0, 0.085, iron, sides, 0.05);
      const bends = [3, 6, 9][fine], arm = Array.from({ length: bends + 1 }, (_, i): Point => {
        const a = i / bends * Math.PI / 2;
        return [0, h * 0.80 + Math.sin(a) * (top - h * 0.80), reach * 0.62 * (1 - Math.cos(a))];
      });
      tube(shape, [...arm, [0, top + 0.03, reach * 0.8]], 0.045, iron, Math.max(5, sides - 4));
      // A flat lamp head, brightest underneath.
      shape.box(-0.16, top - 0.02, reach * 0.70, 0.16, top + 0.07, reach * 0.70 + 0.62, iron, { bottom: true });
    }
    const low = top - 0.03 * k, from = reach * 0.70 + 0.04 * k, to = reach * 0.70 + 0.58 * k, half = 0.13 * k;
    shape.light([[-half, low, from], [half, low, from], [half, low, to], [-half, low, to]], COOL);
    shape.glow([0, top - 0.05, reach * 0.70 + 0.3], COOL, 230, 21, true);
  }
  if (fine && !modelled) shape.box(-0.045, 0.55, 0.088, 0.045, 0.85, 0.10, paint("enamel", "#30363c"));
  if (params.banner === true) {
    const cloth: Paint = { wall: "plain", colour: trim }, y0 = h * 0.46, y1 = h * 0.66;
    for (const y of [y0, y1]) shape.box(0.05, y - 0.015, -0.015, 0.72, y + 0.015, 0.015, iron, { bottom: true });
    shape.box(0.10, y0 + 0.02, -0.006, 0.68, y1 - 0.02, 0.006, cloth, { bottom: true });
    for (const s of [-1, 1]) for (const [a, b] of [[0.08, 0.13], [0.87, 0.92]]) {
      const from = y0 + (y1 - y0) * a, to = y0 + (y1 - y0) * b, c: [Point, Point, Point, Point] = [[0.10, from, s * 0.008], [0.68, from, s * 0.008], [0.68, to, s * 0.008], [0.10, to, s * 0.008]];
      shape.face(s > 0 ? c : [c[1], c[0], c[3], c[2]], paint("plain", "#efe9dc"));
    }
  }
}

/** A lantern's glass: it shines all round. */
function glass(shape: Shape, x: number, y0: number, y1: number, z: number, r0: number, r1: number, sides: number, colour: THREE.Color) {
  for (let i = 0; i < sides; i++) {
    const at = (k: number, r: number, y: number): Point => [x + Math.cos(k / sides * Math.PI * 2) * r, y, z - Math.sin(k / sides * Math.PI * 2) * r];
    shape.light([at(i, r0, y0), at(i + 1, r0, y0), at(i + 1, r1, y1), at(i, r1, y1)], colour);
  }
}

function bench(shape: Shape, { w, h, d, body, trim, fine, params, modelled }: Piece) {
  if (modelled) return;
  const wood: Paint = { wall: "planks", colour: trim.clone().lerp(new THREE.Color("#8a5a34"), 0.75) }, iron: Paint = { wall: "enamel", colour: body.clone().multiplyScalar(0.6) };
  const seat = Math.min(0.46, h * 0.5), deep = Math.min(d, 0.62), count = fine ? Math.max(4, Number(params.slats) || 4) : 1;
  const front = deep / 2, slat = (deep * 0.72) / count;
  for (let i = 0; i < count; i++) {
    const z = front - 0.03 - i * slat, dip = 0.018 * Math.sin((i + 0.5) / count * Math.PI);
    shape.box(-w / 2, seat - 0.035 - dip, z - slat * 0.82, w / 2, seat - dip, z, wood, { bottom: true });
  }
  const rows = fine ? 3 : 1, rise = (h - seat - 0.06) / rows;
  for (let i = 0; i < rows; i++) {
    const y = seat + 0.09 + i * rise, z = -front + 0.09 - i * 0.035, top = y + rise * (fine ? 0.74 : 1) - 0.02;
    shape.box(-w / 2, y, z - 0.035, w / 2, top, z, wood, { bottom: true });
  }
  const legs = w > 1.7 ? [-w * 0.42, 0, w * 0.42] : [-w * 0.40, w * 0.40];
  for (const x of legs) {
    const t = 0.028;
    shape.box(x - t, 0, front - 0.09, x + t, seat - 0.05, front - 0.035, iron);
    shape.box(x - t, 0, -front + 0.03, x + t, seat - 0.05, -front + 0.085, iron);
    shape.box(x - t, seat - 0.085, -front + 0.04, x + t, seat - 0.036, front - 0.035, iron, { bottom: true });
    shape.box(x - t, seat - 0.05, -front + 0.005, x + t, h - 0.05, -front + 0.055, iron);
    shape.box(x - t, 0, -front, x + t, 0.025, front, iron);
    // Arm rests at both ends.
    if (x !== 0 && fine) {
      shape.box(x - t, seat, front - 0.12, x + t, seat + 0.2, front - 0.08, iron);
      shape.box(x - 0.035, seat + 0.2, -front + 0.04, x + 0.035, seat + 0.225, front - 0.05, wood, { bottom: true });
    }
  }
}

function neonSign(shape: Shape, { w, h, body, glow, trim, seed, fine }: Piece) {
  const post: Paint = { wall: "enamel", colour: body.clone().multiplyScalar(0.35) }, roll = dice(seed), low = h * 0.34, deep = 0.22;
  for (const x of [-w * 0.36, w * 0.36]) { shape.box(x - 0.05, 0, -0.05, x + 0.05, h * 0.96, 0.05, post); shape.box(x - 0.14, 0, -0.14, x + 0.14, 0.03, 0.14, post); }
  shape.box(-w / 2, low, -deep / 2, w / 2, h, deep / 2, post, { bottom: true });
  const [front, , back] = sidesOf(shape, 0, low, 0, w, deep), hot = [trim, glow, new THREE.Color(roll.pick(["#ff3fa4", "#39e6ff", "#ffb03a"]))];
  const word = roll.pick(NIGHT_SIGNS.filter((name) => wordWidth(name, 0.6) < w * 1.4)), high = Math.min((h - low) * 0.52, 0.6 * (w * 0.8) / wordWidth(word, 0.6));
  for (const side of [front, back]) {
    side.quad(0.06, 0.06, w - 0.06, h - low - 0.06, paint("enamel", "#0c0f16"), 0.004);
    write(side, word, w / 2, (h - low - high) / 2, high, 0.03, hot[2]);
    for (const [inset, colour] of [[0.09, hot[0]], [0.15, hot[1]]] as const) {
      if (!fine && inset > 0.1) continue;
      const t = 0.022, W = w - inset, H = h - low - inset;
      side.light(inset, inset, W, inset + t, 0.03, colour);
      side.light(inset, H - t, W, H, 0.03, colour);
      side.light(inset, inset, inset + t, H, 0.03, colour);
      side.light(W - t, inset, W, H, 0.03, colour);
    }
  }
  for (const z of [0.7, -0.7]) shape.glow([0, (low + h) / 2, z], hot[2], 9, 9);
}

function billboard(shape: Shape, { w, h, body, trim, glow, seed, fine }: Piece) {
  const low = h * 0.34, steel: Paint = { wall: "enamel", colour: body.clone().multiplyScalar(0.4) };
  for (const x of [-w * 0.3, w * 0.3]) shape.post(x, 0, h * 0.9, -0.12, 0.13, steel, fine ? 12 : 6);
  shape.box(-w / 2, low, -0.06, w / 2, h, 0.10, steel, { bottom: true });
  const [front] = sidesOf(shape, 0, low, 0.05, w, 0.1), H = h - low, roll = dice(seed);
  // A picture in the world's own colours: a sun over hills, and no words.
  const sky = trim.clone().lerp(new THREE.Color("#f4e6c8"), 0.55), hills = [glow, trim, body].map((colour, i) => colour.clone().multiplyScalar(0.75 - i * 0.18));
  front.quad(0.08, 0.08, w - 0.08, H - 0.08, { wall: "plain", colour: sky }, 0.004);
  const cx = w * roll.range(0.3, 0.7), cy = H * 0.58, r = H * 0.2, parts = 20;
  for (let i = 0; i < parts; i++) {
    const at = (k: number) => front.at(cx + Math.cos(k / parts * Math.PI * 2) * r, cy + Math.sin(k / parts * Math.PI * 2) * r, 0.008);
    shape.face([front.at(cx, cy, 0.008), at(i), at(i + 1), at(i + 1)], paint("plain", "#ffb869"), undefined, front.normal);
  }
  hills.forEach((colour, k) => {
    const cells = 14, up = (i: number) => H * (0.42 - k * 0.12) + Math.sin(i * (0.7 + k * 0.23) + seed + k * 2) * H * 0.07;
    for (let i = 0; i < cells; i++) {
      const u0 = 0.08 + (w - 0.16) * i / cells, u1 = 0.08 + (w - 0.16) * (i + 1) / cells, o = 0.012 + k * 0.004;
      shape.face([front.at(u0, 0.08, o), front.at(u1, 0.08, o), front.at(u1, up(i + 1), o), front.at(u0, up(i), o)], { wall: "plain", colour }, undefined, front.normal);
    }
  });
  for (const x of fine ? [-w * 0.33, 0, w * 0.33] : [0]) {
    shape.box(x - 0.02, h + 0.02, 0.05, x + 0.02, h + 0.05, 0.75, steel, { bottom: true });
    shape.box(x - 0.2, h, 0.65, x + 0.2, h + 0.07, 0.8, steel);
    shape.light([[x - 0.18, h - 0.005, 0.67], [x + 0.18, h - 0.005, 0.67], [x + 0.18, h - 0.005, 0.78], [x - 0.18, h - 0.005, 0.78]], COOL);
    shape.glow([x, h, 1.1], COOL, 14, 9);
  }
  shape.box(-w * 0.46, low - 0.09, 0.1, w * 0.46, low - 0.05, 0.6, STEEL, { bottom: true });
}

function vending(shape: Shape, { w, h, d, body, glow, seed, fine, modelled }: Piece) {
  if (modelled) {
    // Lamps behind the front of each shelf, and the light that falls out of the window.
    const white = new THREE.Color("#eaf6ff"), [front] = sidesOf(shape, 0, 0, 0, w, d);
    for (let row = 1; row <= 4; row++) front.light(w * 0.058, h * (0.31 + row * 0.1325), w * 0.742, h * (0.3155 + row * 0.1325), -d * 0.115, white);
    front.light(w * 0.82, h * 0.777, w * 0.934, h * 0.818, 0.012, glow.clone().multiplyScalar(0.7));
    shape.glow([0, h * 0.6, d / 2 + 0.45], new THREE.Color("#dff0ff"), 4.5, 6);
    return;
  }
  const skin: Paint = { wall: "enamel", colour: body }, roll = dice(seed);
  shape.box(-w / 2, 0.06, -d / 2, w / 2, h, d / 2, skin);
  shape.box(-w / 2 + 0.03, 0, -d / 2 + 0.03, w / 2 - 0.03, 0.06, d / 2 - 0.04, DARK, { top: false });
  const [front] = sidesOf(shape, 0, 0, 0, w, d), left = w * 0.07, right = w * 0.76, low = h * 0.36, top = h * 0.93;
  front.quad(left, low, right, top, paint("plain", "#e8eef2"), 0.004);
  const rows = 3 + Math.floor(roll.roll() * 2), columns = fine ? 6 : 3;
  for (let row = 0; row < rows; row++) {
    const y = low + (top - low) * row / rows;
    front.box(left, y, 0, right, y + 0.025, 0.02, STEEL);
    for (let i = 0; i < columns; i++) {
      const u = left + (right - left) * (i + 0.5) / columns, half = (right - left) / columns * 0.3, can = new THREE.Color().setHSL(roll.roll(), 0.65, 0.42);
      front.box(u - half, y + 0.03, 0, u + half, y + (top - low) / rows * 0.72, 0.035, { wall: "enamel", colour: can }, { bottom: false });
    }
    front.light(left, y + (top - low) / rows - 0.03, right, y + (top - low) / rows - 0.008, 0.03, new THREE.Color("#eaf6ff"));
  }
  front.box(right + w * 0.04, h * 0.5, 0, w * 0.95, h * 0.82, 0.02, DARK);
  front.light(right + w * 0.06, h * 0.72, w * 0.93, h * 0.79, 0.025, glow);
  for (let i = 0; i < 6 && fine; i++) front.box(right + w * (0.065 + (i % 2) * 0.07), h * (0.55 + Math.floor(i / 2) * 0.05), 0.02, right + w * (0.105 + (i % 2) * 0.07), h * (0.575 + Math.floor(i / 2) * 0.05), 0.03, STEEL);
  front.box(left, h * 0.12, 0, right, h * 0.27, 0.02, DARK);
  front.quad(left, h * 0.29, right, h * 0.34, paint("plain", "#f2f2ee"), 0.004);
  shape.glow([0, h * 0.6, d / 2 + 0.45], new THREE.Color("#dff0ff"), 4.5, 6);
}

function planter(shape: Shape, { w, h, d, trim, seed, fine, modelled }: Piece) {
  if (modelled) return;
  const tub = paint("concrete", "#a7a49b"), roll = dice(seed), high = h * 0.46, x = w / 2, z = d / 2, rim = 0.07;
  shape.box(-x + 0.04, 0, -z + 0.04, x - 0.04, high - 0.09, z - 0.04, tub, { top: false });
  for (const [a, b, c, e] of [[-x, z - rim, x, z], [-x, -z, x, -z + rim], [-x, -z + rim, -x + rim, z - rim], [x - rim, -z + rim, x, z - rim]]) shape.box(a, high - 0.09, b, c, high, e, tub, { bottom: true });
  shape.box(-x + rim, high - 0.1, -z + rim, x - rim, high - 0.04, z - rim, paint("gravel", "#4b3a2a"));
  const greens = ["#46662e", "#5b7d38", "#6f9145"].map((tone) => new THREE.Color(tone)), blooms = [trim.clone().lerp(new THREE.Color("#ff6a88"), 0.5), new THREE.Color("#f7e8b0"), new THREE.Color("#e9556f")];
  const dome = (low: number, up: number) => (): [Point, Point] => {
    const a = roll.range(0, Math.PI * 2), r = Math.sqrt(roll.roll()), out = Math.sqrt(1 - r * r);
    return [[Math.cos(a) * r * (x - rim) * 1.02, high + (h - high) * (low + (up - low) * out), Math.sin(a) * r * (z - rim) * 1.02], [Math.cos(a) * r, 0.5 + out * 0.5, Math.sin(a) * r]];
  };
  leaves(shape, [30, 90, 170][fine], dome(0.1, 0.8), 0.2, greens, roll);
  leaves(shape, [8, 26, 44][fine], dome(0.45, 0.98), 0.085, blooms, roll);
}

function crate(shape: Shape, { w, h, d, body, params, modelled }: Piece) {
  if (modelled) return;
  const wood: Paint = { wall: "planks", colour: body.clone().lerp(new THREE.Color("#a97c4c"), 0.8) }, frame: Paint = { wall: "planks", colour: wood.colour.clone().multiplyScalar(0.8) };
  shape.box(-w / 2 + 0.03, 0.03, -d / 2 + 0.03, w / 2 - 0.03, h - 0.03, d / 2 - 0.03, wood);
  const sides = sidesOf(shape, 0, 0, 0, w - 0.06, d - 0.06);
  for (const side of sides) {
    const W = side.width, t = 0.1;
    side.box(-0.03, 0, 0, W + 0.03, t, 0.03, frame); side.box(-0.03, h - t, 0, W + 0.03, h, 0.03, frame);
    side.box(-0.03, t, 0, t, h - t, 0.03, frame); side.box(W - t, t, 0, W + 0.03, h - t, 0.03, frame);
    if (params.braces !== false) shape.face([side.at(t, t, 0.02), side.at(t + 0.12, t, 0.02), side.at(W - t, h - t, 0.02), side.at(W - t - 0.12, h - t, 0.02)], frame, undefined, side.normal);
  }
}

function dumpster(shape: Shape, { w, h, d, body, fine, modelled }: Piece) {
  if (modelled) return;
  const steel: Paint = { wall: "enamel", colour: body.clone().lerp(new THREE.Color("#2f5d46"), 0.55) }, high = h * 0.8;
  shape.box(-w / 2, 0.14, -d / 2, w / 2, high, d / 2, steel, { bottom: true });
  for (const side of sidesOf(shape, 0, 0.14, 0, w, d)) {
    side.box(-0.03, high - 0.24, 0, side.width + 0.03, high - 0.14, 0.05, steel);
    if (fine) for (let u = 0.3; u < side.width - 0.1; u += 0.42) side.box(u - 0.03, 0.02, 0, u + 0.03, high - 0.24, 0.035, steel);
  }
  const lid = paint("plain", "#1d2124");
  for (const s of [-1, 1]) {
    const x0 = s < 0 ? -w / 2 + 0.01 : 0.015, x1 = s < 0 ? -0.015 : w / 2 - 0.01;
    shape.curved([{ corners: [[x0, high + 0.02, d / 2 + 0.05], [x1, high + 0.02, d / 2 + 0.05], [x1, h * 0.98, -d / 2], [x0, h * 0.98, -d / 2]], look: lid }]);
    shape.face([[x0, high - 0.03, d / 2 + 0.05], [x1, high - 0.03, d / 2 + 0.05], [x1, high + 0.02, d / 2 + 0.05], [x0, high + 0.02, d / 2 + 0.05]], lid);
  }
  for (const s of [-1, 1]) shape.face(s > 0 ? [[w / 2, high, d / 2], [w / 2, high, -d / 2], [w / 2, h * 0.97, -d / 2], [w / 2, high, d / 2]] : [[-w / 2, high, -d / 2], [-w / 2, high, d / 2], [-w / 2, high, d / 2], [-w / 2, h * 0.97, -d / 2]], steel);
  shape.face([[w / 2, high, -d / 2], [-w / 2, high, -d / 2], [-w / 2, h * 0.97, -d / 2], [w / 2, h * 0.97, -d / 2]], steel);
  for (const x of [-w * 0.4, w * 0.4]) for (const z of [-d * 0.36, d * 0.36]) shape.box(x - 0.04, 0, z - 0.07, x + 0.04, 0.14, z + 0.07, DARK, { top: false });
}

/** Boards in the picture of planks: how wide one is, how many there are before they repeat, and how long they are. */
const BOARD = 0.15, BOARDS = 8, LONG = 1.2;

/** The posts of a fence, from one end to the other: how many stretches there are between them. */
export const stretchesOf = (w: number) => Math.max(1, Math.round(w / 2.4));

/** A picket fence: posts with caps, two rails, and boards with a point that never stand quite alike. It goes up and down with the land. */
function fence(shape: Shape, { w, h: whole, body, seed, fine, feet }: Piece) {
  const { roll } = dice(seed + Math.round(w * 100)), wood = (share: number): Paint => ({ wall: "planks", colour: body.clone().multiplyScalar(share) });
  const spans = stretchesOf(w), post = wood(0.92), rail = wood(0.95), sloped = feet?.length === spans + 1, h = whole - (sloped ? Math.max(...feet) : 0);
  const ground = (x: number) => {
    if (!sloped) return 0;
    const at = Math.min(spans, Math.max(0, (x / w + 0.5) * spans)), i = Math.min(spans - 1, Math.floor(at));
    return feet[i] + (feet[i + 1] - feet[i]) * (at - i);
  };
  for (let i = 0; i <= spans; i++) {
    const x = (i / spans - 0.5) * (w - 0.1), y = ground(x);
    // On a slope a post goes a little into the ground, so no side of it hangs over it.
    shape.box(x - 0.05, sloped ? y - 0.08 : 0, -0.105, x + 0.05, y + h - 0.05, -0.005, post);
    if (fine) shape.box(x - 0.065, y + h - 0.05, -0.12, x + 0.065, y + h - 0.02, 0.01, post, { bottom: true });
  }
  for (const up of [h * 0.26, h * 0.7]) for (let i = 0, n = sloped ? spans : 1; i < n; i++) {
    const a = (i / n - 0.5) * w, b = ((i + 1) / n - 0.5) * w, ya = up + ground(a), yb = up + ground(b);
    // The grain runs along a rail, so its picture lies on its side.
    const along = (y0: number, y1: number): [number, number][] => [[y0, a], [y0, b], [y1, b], [y1, a]];
    shape.face([[a, ya, 0], [b, yb, 0], [b, yb + 0.08, 0], [a, ya + 0.08, 0]], rail, along(0.03, 0.12));
    shape.face([[b, yb, -0.04], [a, ya, -0.04], [a, ya + 0.08, -0.04], [b, yb + 0.08, -0.04]], rail, along(0.18, 0.27));
    shape.face([[a, ya + 0.08, 0], [b, yb + 0.08, 0], [b, yb + 0.08, -0.04], [a, ya + 0.08, -0.04]], rail, along(0.33, 0.37));
  }
  const step = fine ? BOARD : BOARD * 2, half = fine ? 0.045 : 0.07, count = Math.max(1, Math.floor(w / step)), point = 0.07;
  for (let i = 0; i < count; i++) {
    const x = ((i + 0.5) / count - 0.5) * w, y = ground(x), low = y + 0.14, top = y + h * 0.9 + (roll() - 0.5) * 0.02, lean = (roll() - 0.5) * 0.016, look = wood(0.94 + roll() * 0.1);
    const u = (Math.floor(roll() * BOARDS) + 0.5) * BOARD, v = roll() * Math.max(0, LONG - (top - y) - point) - y, [l, r, L, R, z] = [x - half, x + half, x - half + lean, x + half + lean, 0.02];
    const board: [number, number][] = [[u - 0.045, low + v], [u + 0.045, low + v], [u + 0.045, top + v], [u - 0.045, top + v]], tip: [number, number][] = [[u - 0.045, top + v], [u + 0.045, top + v], [u, top + point + v], [u, top + point + v]];
    const peak = (at: number): Point => [x + lean, top + point, at];
    shape.face([[l, low, z], [r, low, z], [R, top, z], [L, top, z]], look, board);
    shape.face([[L, top, z], [R, top, z], peak(z), peak(z)], look, tip);
    shape.face([[r, low, 0], [l, low, 0], [L, top, 0], [R, top, 0]], look, board);
    shape.face([[R, top, 0], [L, top, 0], peak(0), peak(0)], look, tip);
    if (fine < 2) continue;
    const edge: [number, number][] = [[u, low + v], [u + z, low + v], [u + z, top + v], [u, top + v]];
    shape.face([[r, low, z], [r, low, 0], [R, top, 0], [R, top, z]], look, edge);
    shape.face([[l, low, 0], [l, low, z], [L, top, z], [L, top, 0]], look, edge);
    shape.face([[R, top, z], [R, top, 0], peak(0), peak(z)], look, edge);
    shape.face([[L, top, 0], [L, top, z], peak(z), peak(0)], look, edge);
  }
}

const BUILD: Record<string, (shape: Shape, piece: Piece) => void> = { streetlight, bench, neon_sign: neonSign, billboard, vending_machine: vending, planter, crate, dumpster, fence, bridge: raiseBridge, wall: raiseWall, ...GAME_PIECES };

/** Cars and everything else that stands in a street and is drawn here, by its recipe's name. */
export const isStreetThing = (object: SceneObject) => {
  // People have no recipe, and anything without one would be taken for a crate.
  if (object.kind === "person") return false;
  const { archetype } = resolveAsset(object);
  return archetype === "vehicle" || archetype === "own_model" || archetype in BUILD;
};

/** The wheels of a car as parts of their own, or none for anything else. */
export function wheelsOf(object: SceneObject, fine: number) {
  const { archetype, params } = object.kind === "building" ? { archetype: "building", params: {} as Record<string, unknown> } : resolveAsset(object);
  return archetype === "vehicle" ? wheelsApart(object.size, Math.trunc(Number(params.seed) || 1) + 1, params.type === "van", fine) : [];
}

export function raiseStreetThing(shape: Shape, object: SceneObject, fine: number, old: boolean, modelled: boolean | "wheels" = false) {
  const { archetype, params, materials } = resolveAsset(object), [w, h, d] = object.size, seed = Math.trunc(Number(params.seed) || 1) + 1;
  const body = new THREE.Color(materials.body || object.color);
  if (archetype === "own_model") {
    // Until its file is here, or when it can't be read, a plain box shows where it stands.
    if (!modelled) shape.box(-w / 2, 0, -d / 2, w / 2, h, d / 2, paint("enamel", body));
    return;
  }
  if (archetype === "vehicle") { if (modelled !== true) buildCar(shape, object.size, body, seed, params.type === "van", fine, modelled === "wheels"); return; }
  BUILD[archetype](shape, {
    w, h, d, body, trim: new THREE.Color(materials.trim || object.accent), glow: new THREE.Color(materials.glow || object.accent), seed, fine, old, params, feet: object.feet, label: object.label, modelled: modelled === true,
  });
}
