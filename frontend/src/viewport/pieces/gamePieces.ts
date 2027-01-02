import * as THREE from "three";
import { LETTERS, wordWidth } from "../buildings/lettering";
import { DARK } from "../buildings/parts";
import { paint, sidesOf, type Paint, type Point, type Shape, type Side } from "../buildings/shape";
import type { Piece } from "../streets/furniture";
import { RELICS, relicShapes, type Relic } from "../relics/shapes";
import { wraith } from "./wraith";

const IRON = paint("enamel", "#2b2e33"), mixed = (colour: THREE.Color, other: string, share: number) => colour.clone().lerp(new THREE.Color(other), share);
const tinted = (wall: Paint["wall"], colour: THREE.Color, light = 1): Paint => ({ wall, colour: colour.clone().multiplyScalar(light) });

/** A round thing whose middle line runs from back to front, such as a coin or a button. `ring` lists its outline: how far out, how far to the front. */
function turned(shape: Shape, x: number, y: number, z: number, ring: [number, number][], sides: number, look: (step: number) => Paint, up = false) {
  const at = (k: number, [r, out]: [number, number]): Point => {
    const a = k / sides * Math.PI * 2, side = Math.cos(a) * r, high = Math.sin(a) * r;
    return up ? [x + side, y + out, z - high] : [x + side, y + high, z + out];
  };
  const faces: { corners: [Point, Point, Point, Point]; look: Paint }[] = [];
  for (let i = 1; i < ring.length; i++) for (let k = 0; k < sides; k++) faces.push({ corners: [at(k, ring[i - 1]), at(k + 1, ring[i - 1]), at(k + 1, ring[i]), at(k, ring[i])], look: look(i - 1) });
  shape.curved(faces, 0.7);
}

/** Words cut into a board. */
function carve(side: Side, word: string, u: number, v: number, high: number, o: number, look: Paint) {
  const unit = high / 4, thick = high * 0.15, start = u - wordWidth(word, high) / 2;
  [...word].forEach((character, i) => {
    for (const stroke of (LETTERS[character] ?? "").split("|")) {
      const points = stroke.split(" ").filter(Boolean).map(([x, y]) => [start + i * high * 0.86 + Number(x) * unit * 1.15, v + Number(y) * unit]);
      for (let k = 1; k < points.length; k++) {
        const [ax, ay] = points[k - 1], [bx, by] = points[k], length = Math.hypot(bx - ax, by - ay) || 1, ex = (bx - ax) / length * thick / 2, ey = (by - ay) / length * thick / 2;
        side.shape.face([side.at(ax - ex + ey, ay - ey - ex, o), side.at(bx + ex + ey, by + ey - ex, o), side.at(bx + ex - ey, by + ey + ex, o), side.at(ax - ex - ey, ay - ey + ex, o)], look, undefined, side.normal);
      }
    }
  });
}

/** A plank door with iron straps in its frame. In Play the leaf is drawn by itself, because only it swings. */
function door(shape: Shape, { w, h, d, body, fine, params }: Piece) {
  const wood = tinted("planks", body), beam = tinted("planks", body, 0.62), post = Math.min(0.12, w * 0.1);
  if (params.only !== "leaf") {
    for (const s of [-1, 1]) shape.box(s < 0 ? -w / 2 : w / 2 - post, 0, -d / 2, s < 0 ? -w / 2 + post : w / 2, h, d / 2, beam);
    shape.box(-w / 2 - 0.05, h - post, -d / 2 - 0.02, w / 2 + 0.05, h, d / 2 + 0.02, beam, { bottom: true });
    shape.box(-w / 2 + post, 0, -d / 2, w / 2 - post, 0.03, d / 2, tinted("slabs", new THREE.Color("#8d8a83")));
  }
  if (params.only === "frame") return;
  const x0 = -w / 2 + post + 0.01, x1 = w / 2 - post - 0.01, t = d * 0.26, top = h - post - 0.015, boards = fine ? 5 : 1, wide = (x1 - x0) / boards;
  for (let i = 0; i < boards; i++) shape.box(x0 + i * wide + 0.004, 0.045, -t, x0 + (i + 1) * wide - 0.004, top, t, { ...wood, colour: wood.colour.clone().multiplyScalar(0.92 + ((i * 7) % 5) * 0.035) }, { bottom: true });
  if (boards > 1) shape.box(x0 + 0.002, 0.05, -t * 0.7, x1 - 0.002, top - 0.005, t * 0.7, tinted("planks", body, 0.35));
  for (const y of [h * 0.16, h * 0.78]) {
    shape.box(x0, y, -t - 0.012, x1 - wide * 0.4, y + 0.07, t + 0.012, IRON, { bottom: true });
    if (fine) for (const s of [-1, 1]) for (let i = 0; i < 4; i++) shape.box(x0 + wide * (i + 0.42), y + 0.022, s > 0 ? t + 0.012 : -t - 0.024, x0 + wide * (i + 0.42) + 0.026, y + 0.048, s > 0 ? t + 0.024 : -t - 0.012, DARK, { bottom: true });
  }
  for (const s of [-1, 1]) {
    const z = s * (t + 0.02), x = x1 - 0.14, y = h * 0.47;
    shape.box(x - 0.035, y - 0.1, Math.min(0, s) * 0.02 + (s > 0 ? t : -t), x + 0.035, y + 0.1, Math.max(0, s) * 0.02 + (s > 0 ? t : -t), IRON, { bottom: true });
    shape.box(x - 0.12, y - 0.012, Math.min(z, z + s * 0.045), x + 0.02, y + 0.012, Math.max(z, z + s * 0.045), paint("enamel", "#c8a24e"), { bottom: true });
  }
}

/** A wooden deck in a steel rim with warning stripes, for lifts and bridges that move. */
function platform(shape: Shape, { w, h, d, body, trim, fine }: Piece) {
  const steel = tinted("enamel", mixed(body, "#474d55", 0.7)), rim = 0.09, deck = tinted("planks", mixed(body, "#a9855a", 0.65)), count = fine ? Math.max(3, Math.round(d / 0.24)) : 1, wide = (d - rim * 2) / count;
  for (let i = 0; i < count; i++) shape.box(-w / 2 + rim, h * 0.45, -d / 2 + rim + i * wide + 0.006, w / 2 - rim, h - 0.012, -d / 2 + rim + (i + 1) * wide - 0.006, { ...deck, colour: deck.colour.clone().multiplyScalar(0.9 + ((i * 5) % 4) * 0.05) });
  shape.box(-w / 2 + rim, h * 0.3, -d / 2 + rim, w / 2 - rim, h * 0.5, d / 2 - rim, tinted("plain", new THREE.Color("#22252a")), { bottom: true });
  for (const s of [-1, 1]) {
    shape.box(-w / 2, 0.03, s < 0 ? -d / 2 : d / 2 - rim, w / 2, h, s < 0 ? -d / 2 + rim : d / 2, steel, { bottom: true });
    shape.box(s < 0 ? -w / 2 : w / 2 - rim, 0.03, -d / 2 + rim, s < 0 ? -w / 2 + rim : w / 2, h, d / 2 - rim, steel, { bottom: true });
  }
  if (!fine) return;
  const warn = tinted("enamel", mixed(trim, "#f0b429", 0.7));
  for (const side of sidesOf(shape, 0, 0, 0, w, d)) {
    const stripes = Math.max(4, Math.round(side.width / 0.32)), step = side.width / stripes, low = 0.075, high = h - 0.045, lean = Math.min(step * 0.5, (high - low) * 0.8);
    for (let i = 0; i < stripes; i++) {
      const u = i * step + step * 0.1;
      if (u + step * 0.5 + lean < side.width) side.shape.face([side.at(u, low, 0.004), side.at(u + step * 0.5, low, 0.004), side.at(u + step * 0.5 + lean, high, 0.004), side.at(u + lean, high, 0.004)], warn, undefined, side.normal);
    }
  }
}

/** A coin that hangs in the air, with a star on both sides. */
function coin(shape: Shape, { w, h, d, body, glow, fine }: Piece) {
  const r = Math.min(w / 2, h * 0.42), y = h - r, t = d / 2, gold = tinted("enamel", mixed(body, "#f3b938", 0.35)), deep = tinted("enamel", gold.colour, 0.72), sides = [12, 24, 40][fine];
  turned(shape, 0, y, 0, [[r * 0.80, -t * 0.72], [r * 0.86, -t], [r * 0.95, -t], [r, -t * 0.6], [r, t * 0.6], [r * 0.95, t], [r * 0.86, t], [r * 0.80, t * 0.72]], sides, () => gold);
  const star = (k: number) => (k % 2 ? 0.27 : 0.62) * r, shine = glow.clone().lerp(new THREE.Color("#ffd97a"), 0.75);
  for (const s of [-1, 1]) {
    const at = (radius: number, k: number, count: number, z: number): Point => { const a = Math.PI / 2 + s * k / count * Math.PI * 2; return [Math.cos(a) * radius, y + Math.sin(a) * radius, z * s]; };
    for (let k = 0; k < sides; k++) shape.face([[0, y, t * 0.72 * s], at(r * 0.80, k, sides, t * 0.72), at(r * 0.80, k + 1, sides, t * 0.72), at(r * 0.80, k + 1, sides, t * 0.72)], deep, undefined, [0, 0, s]);
    for (let k = 0; k < 10; k++) shape.light([[0, y, t * 1.02 * s], at(star(k), k, 10, t * 0.78), at(star(k + 1), k + 1, 10, t * 0.78), at(star(k + 1), k + 1, 10, t * 0.78)], shine.clone().multiplyScalar(k % 2 ? 0.7 : 1.1));
  }
}

/** A pedestal with a big round button on top. */
function button(shape: Shape, { w, h, d, body, glow, fine }: Piece) {
  const steel = tinted("enamel", new THREE.Color("#5d646d")), dark = tinted("enamel", steel.colour, 0.6), r = Math.min(w, d) / 2, sides = [10, 20, 32][fine], red = tinted("enamel", mixed(body, "#d8362f", 0.75));
  shape.box(-r, 0, -r, r, 0.05, r, dark);
  shape.box(-r * 0.62, 0.05, -r * 0.62, r * 0.62, h * 0.78, r * 0.62, steel);
  if (fine) for (const side of sidesOf(shape, 0, 0.05, 0, r * 1.24, r * 1.24)) side.quad(r * 0.2, h * 0.08, r * 1.04, h * 0.62, dark, 0.004);
  shape.box(-r * 0.92, h * 0.78, -r * 0.92, r * 0.92, h * 0.88, r * 0.92, dark, { bottom: true });
  turned(shape, 0, h * 0.88, 0, [[r * 0.80, 0], [r * 0.78, h * 0.03], [r * 0.60, h * 0.035]], sides, () => steel, true);
  turned(shape, 0, h * 0.88, 0, [[r * 0.58, 0], [r * 0.58, h * 0.07], [r * 0.52, h * 0.1], [r * 0.32, h * 0.118], [0.001, h * 0.12]], sides, () => red, true);
  const ring = (k: number, radius: number): Point => [Math.cos(k / sides * Math.PI * 2) * radius, h * 0.917, -Math.sin(k / sides * Math.PI * 2) * radius];
  for (let k = 0; k < sides; k++) shape.light([ring(k, r * 0.66), ring(k + 1, r * 0.66), ring(k + 1, r * 0.60), ring(k, r * 0.60)], glow);
}

/** A chequered flag on a pole: here the game ends. */
function flag(shape: Shape, { w, h, d, trim, fine }: Piece) {
  const sides = [6, 10, 14][fine], x = -w / 2 + 0.09, base = Math.min(0.24, d / 2);
  shape.post(x, 0, 0.1, 0, base, tinted("slabs", new THREE.Color("#a7a39a")), sides);
  shape.post(x, 0.1, 0.16, 0, base * 0.72, IRON, sides);
  shape.post(x, 0.16, h - 0.08, 0, 0.035, tinted("enamel", new THREE.Color("#d9dde1")), sides, 0.026);
  turned(shape, x, h - 0.05, 0, [[0.001, -0.055], [0.04, -0.038], [0.055, 0], [0.04, 0.038], [0.001, 0.055]], sides, () => tinted("enamel", mixed(trim, "#e6b03c", 0.8)), true);
  const long = w - 0.15, tall = Math.min(h * 0.32, long * 0.72), across = [6, 12, 24][fine], down = 6, top = h - 0.16;
  const at = (i: number, k: number): Point => {
    const u = i / across, sway = Math.sin(u * 7.2 - k * 0.12) * 0.1 * Math.min(1, u * 2.2) * Math.min(1, d);
    return [x + 0.03 + u * long, top - k / down * tall - u * u * 0.09, sway];
  };
  const faces: { corners: [Point, Point, Point, Point]; look: Paint }[] = [], light = tinted("plain", new THREE.Color("#f3f1ea")), dark = tinted("plain", new THREE.Color("#1b1d21")), squares = 8;
  for (let i = 0; i < across; i++) for (let k = 0; k < down; k++) faces.push({ corners: [at(i, k + 1), at(i + 1, k + 1), at(i + 1, k), at(i, k)], look: (Math.floor(i / across * squares) + k) % 2 ? dark : light });
  shape.curved(faces, 1.2);
  shape.curved(faces.map(({ corners: [a, b, c, e], look }) => ({ corners: [b, a, e, c] as [Point, Point, Point, Point], look })), 1.2);
}

/** A wooden sign with its name on it. */
function signpost(shape: Shape, { w, h, d, body, fine, label }: Piece) {
  const wood = tinted("planks", body), dark = tinted("planks", body, 0.6), low = h * 0.52, t = Math.min(0.05, d / 2);
  for (const x of w > 1.3 ? [-w * 0.36, w * 0.36] : [0]) shape.box(x - 0.055, 0, -t - 0.09, x + 0.055, h * 0.97, -t, dark);
  const rows = fine ? 3 : 1, high = (h - low) / rows;
  for (let i = 0; i < rows; i++) shape.box(-w / 2, low + i * high + 0.004, -t, w / 2, low + (i + 1) * high - 0.004, t, { ...wood, colour: wood.colour.clone().multiplyScalar(0.95 + (i % 2) * 0.07) }, { bottom: true });
  const [front] = sidesOf(shape, 0, low, 0, w, t * 2), tall = h - low;
  for (const [u0, v0, u1, v1] of [[0, 0, w, 0.045], [0, tall - 0.045, w, tall], [0, 0.045, 0.045, tall - 0.045], [w - 0.045, 0.045, w, tall - 0.045]]) front.box(u0, v0, 0, u1, v1, 0.018, dark);
  const word = [...(label ?? "").toUpperCase()].filter((letter) => letter === " " || LETTERS[letter]).join("").trim().replace(/\s+/g, " ");
  if (!word) return;
  // One line, or two when that makes the letters larger.
  const middle = word.split(" "), half = Math.ceil(middle.length / 2), two = [middle.slice(0, half).join(" "), middle.slice(half).join(" ")].filter(Boolean), room = w - 0.2;
  const fits = (lines: string[]) => Math.min((tall - 0.18) / (lines.length * 1.5 - 0.5), 0.3, ...lines.map((line) => room / wordWidth(line, 1)));
  const lines = two.length > 1 && fits(two) > fits([word]) ? two : [word], size = fits(lines), start = tall / 2 + (lines.length * 1.5 - 0.5) * size / 2;
  lines.forEach((line, i) => carve(front, line, w / 2, start - size - i * size * 1.5, size, 0.004, paint("plain", "#2a1d12")));
}

/** A cut stone, to build steps, walls and islands from. */
function block(shape: Shape, { w, h, d, body, fine }: Piece) {
  const stone = tinted("stone", mixed(body, "#b9b2a4", 0.5)), cap = tinted("slabs", stone.colour, 1.04), b = Math.min(0.07, h * 0.2, w * 0.1, d * 0.1), top = h - b;
  shape.box(-w / 2, 0, -d / 2, w / 2, top, d / 2, stone, { top: !fine, bottom: true });
  if (!fine) return;
  shape.box(-w / 2 + b, top, -d / 2 + b, w / 2 - b, h, d / 2 - b, cap);
  const corner = (sx: number, sz: number, inner: boolean): Point => [sx * (w / 2 - (inner ? b : 0)), inner ? h : top, sz * (d / 2 - (inner ? b : 0))];
  for (const [ax, az, bx, bz] of [[-1, 1, 1, 1], [1, 1, 1, -1], [1, -1, -1, -1], [-1, -1, -1, 1]]) shape.face([corner(ax, az, false), corner(bx, bz, false), corner(bx, bz, true), corner(ax, az, true)], cap);
}

/** A striped ball. In Play it rolls. */
function ball(shape: Shape, { w, h, d, body, trim, fine }: Piece) {
  const r = Math.min(w, h, d) / 2, rows = [6, 12, 20][fine], sides = [12, 24, 48][fine], light = tinted("enamel", mixed(trim, "#f3ead8", 0.6)), dark = tinted("enamel", body);
  const at = (row: number, side: number): Point => {
    const down = Math.PI * Math.min(rows - 0.02, Math.max(0.02, row)) / rows, turn = side / sides * Math.PI * 2;
    return [Math.sin(down) * Math.cos(turn) * r, r + Math.cos(down) * r, -Math.sin(down) * Math.sin(turn) * r];
  };
  const faces: { corners: [Point, Point, Point, Point]; look: Paint }[] = [];
  for (let row = 0; row < rows; row++) for (let side = 0; side < sides; side++) {
    const cap = Math.min(row, rows - 1 - row) < rows * 0.09, stripe = Math.floor(side / sides * 6) % 2 === 1;
    faces.push({ corners: [at(row + 1, side), at(row + 1, side + 1), at(row, side + 1), at(row, side)], look: cap || stripe ? light : dark });
  }
  shape.curved(faces, 1.2);
}

/** An oak barrel with iron hoops. */
function barrel(shape: Shape, { w, h, d, body, trim, fine }: Piece) {
  const r = Math.min(w, d) / 2, staves = [8, 14, 18][fine], cuts = [2, 4, 8][fine], split = fine === 2 ? 2 : 1, sides = staves * split;
  const wide = (y: number) => r * (0.83 + 0.17 * Math.sin(Math.PI * (0.08 + 0.84 * y))), iron = tinted("enamel", mixed(trim, "#3b4046", 0.6));
  const at = (side: number, y: number, out = 0): Point => { const turn = side / sides * Math.PI * 2, far = wide(y) + out; return [Math.cos(turn) * far, y * h, -Math.sin(turn) * far]; };
  const stave = Array.from({ length: staves }, (_, i) => tinted("planks", body, 0.86 + ((i * 7) % 5) * 0.06)), faces: { corners: [Point, Point, Point, Point]; look: Paint }[] = [];
  for (let side = 0; side < sides; side++) for (let i = 0; i < cuts; i++) faces.push({ corners: [at(side, i / cuts), at(side + 1, i / cuts), at(side + 1, (i + 1) / cuts), at(side, (i + 1) / cuts)], look: stave[Math.floor(side / split)] });
  shape.curved(faces, 0.7);
  const hoops: typeof faces = [];
  for (const [low, high] of [[0.045, 0.1], [0.27, 0.315], [0.685, 0.73], [0.9, 0.955]]) for (let side = 0; side < sides; side++) {
    hoops.push({ corners: [at(side, low, 0.008), at(side + 1, low, 0.008), at(side + 1, high, 0.008), at(side, high, 0.008)], look: iron });
    if (fine) hoops.push({ corners: [at(side, high, 0.008), at(side + 1, high, 0.008), at(side + 1, high), at(side, high)], look: iron });
  }
  shape.curved(hoops, 0.7);
  // The lids lie a little lower than the rim. Both show, because a barrel falls over.
  const inner = tinted("planks", body, 0.55), deep = Math.min(0.045, h * 0.05);
  for (const up of [1, -1]) {
    const rim = up > 0 ? 1 : 0, y = up > 0 ? h - deep : deep, thick = 0.028, edge = (side: number, far: number, high: number): Point => { const turn = side / sides * Math.PI * 2; return [Math.cos(turn) * far, high, -Math.sin(turn) * far]; }, far = wide(rim);
    for (let side = 0; side < sides; side++) {
      const next = side + 1, end = rim * h;
      shape.face([edge(side, far, end), edge(next, far, end), edge(next, far - thick, end), edge(side, far - thick, end)], stave[Math.floor(side / split)], undefined, [0, up, 0]);
      const middle = (side + 0.5) / sides * Math.PI * 2;
      if (fine) shape.face([edge(side, far - thick, end), edge(next, far - thick, end), edge(next, far - thick, y), edge(side, far - thick, y)], inner, undefined, [-Math.cos(middle), 0, Math.sin(middle)]);
    }
    // The lid is made of boards, each a strip across the circle.
    const boards = fine ? 5 : 1, lid = far - thick;
    for (let i = 0; i < boards; i++) {
      const a = -lid + 2 * lid * i / boards + 0.002, b = -lid + 2 * lid * (i + 1) / boards - 0.002, half = (x: number) => Math.sqrt(Math.max(0, lid * lid - x * x)), parts = fine ? 4 : 8;
      for (let k = 0; k < parts; k++) {
        const x0 = a + (b - a) * k / parts, x1 = a + (b - a) * (k + 1) / parts;
        shape.face([[x0, y, half(x0)], [x1, y, half(x1)], [x1, y, -half(x1)], [x0, y, -half(x0)]], tinted("planks", body, 0.82 + ((i * 3) % 4) * 0.07), undefined, [0, up, 0]);
      }
    }
  }
}

/** A golem of rough blocks. It stands in for the sculpted one in models/props until that has arrived. */
function golem(shape: Shape, { w, h, d, body }: Piece) {
  const stone = (light: number) => tinted("stone", body, light);
  const block = (x: number, y: number, z: number, wide: number, high: number, deep: number, light: number) =>
    shape.box((x - wide / 2) * w, y * h, (z - deep / 2) * d, (x + wide / 2) * w, (y + high) * h, (z + deep / 2) * d, stone(light), { bottom: true });
  for (const side of [-1, 1]) {
    block(side * 0.13, 0, 0, 0.17, 0.1, 0.6, 0.7);
    block(side * 0.13, 0.1, 0, 0.14, 0.27, 0.36, 1);
    block(side * 0.38, 0.18, 0.06, 0.2, 0.36, 0.5, 0.9);
    block(side * 0.34, 0.54, 0, 0.18, 0.28, 0.46, 1);
  }
  block(0, 0.34, 0, 0.32, 0.18, 0.5, 0.7);
  block(0, 0.5, 0, 0.52, 0.36, 0.72, 1);
  block(0, 0.72, 0.3, 0.2, 0.16, 0.4, 0.85);
}

/** Something made of iron, for somebody who wrapped it in a surface of their own. Otherwise its finished model draws it (`relics/`). */
const relic = (kind: Relic) => (shape: Shape, { w, h, d, body, trim, modelled }: Piece) => {
  if (modelled) return;
  for (const [stuff, made] of Object.entries(relicShapes(kind, 0.5))) {
    const at = made.getAttribute("position"), ways = made.getAttribute("normal"), index = made.index!, look = stuff === "iron" ? tinted("enamel", body) : tinted("wood", trim), size = [w, h, d];
    const spot = (i: number): Point => [at.getX(i) * w, at.getY(i) * h, at.getZ(i) * d], way = (i: number): Point => { const all = [ways.getX(i), ways.getY(i), ways.getZ(i)].map((each, k) => each / size[k]), long = Math.hypot(...all) || 1; return [all[0] / long, all[1] / long, all[2] / long]; };
    for (let i = 0; i < index.count; i += 3) { const [a, b, c] = [index.getX(i), index.getX(i + 1), index.getX(i + 2)], flat = way(a); shape.face([spot(a), spot(b), spot(c), spot(c)], look, undefined, flat, [way(a), way(b), way(c), way(c)]); }
    made.dispose();
  }
};

/** What games are made of, by the recipe's name. */
export const GAME_PIECES: Record<string, (shape: Shape, piece: Piece) => void> = { door, platform, coin, button, flag, signpost, block, ball, barrel, golem, wraith, ...Object.fromEntries(RELICS.map((kind) => [kind, relic(kind)])) };
