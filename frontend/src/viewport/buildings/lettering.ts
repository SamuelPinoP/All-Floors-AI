import type * as THREE from "three";
import type { Paint, Side } from "./shape";

// Strokes on a grid 2 wide and 4 high: points joined by lines, "|" lifts the pen.
export const LETTERS: Record<string, string> = {
  A: "00 03 14 23 20|02 22", B: "00 04 14 23 12 02|12 21 10 00", C: "24 04 00 20", D: "00 04 14 23 21 10 00", E: "24 04 00 20|02 12",
  F: "24 04 00|02 12", G: "24 04 00 20 22 12", H: "00 04|20 24|02 22", I: "10 14", K: "00 04|24 02 20", L: "04 00 20", M: "00 04 12 24 20",
  N: "00 04 20 24", O: "00 04 24 20 00", P: "00 04 24 22 02", R: "00 04 24 22 02|12 20", S: "24 04 02 22 20 00", T: "04 24|14 10",
  U: "04 00 20 24", V: "04 10 24", W: "04 00 12 20 24", X: "00 24|04 20", Y: "04 12 24|12 10", Z: "04 24 00 20", J: "24 20 00 01", Q: "00 04 24 20 00|11 20",
  0: "00 04 24 20 00", 1: "03 14 10", 2: "04 24 22 02 00 20", 3: "04 24 20 00|02 22", 4: "04 02 22|24 20", 5: "24 04 02 22 20 00", 6: "24 04 00 20 22 02",
  7: "04 24 10", 8: "00 04 24 20 00|02 22", 9: "00 20 24 04 02 22",
};

export const SHOPS = ["CAFE", "BOOKS", "BAKERY", "FLOWERS", "DELI", "MUSIC", "TOYS", "PIZZA", "GALLERY", "TAILOR"];
export const NIGHT_SIGNS = ["HOTEL", "RAMEN", "ARCADE", "CLUB", "NOVA", "SUSHI", "CINEMA", "KARAOKE"];

function letter(side: Side, character: string, u: number, v: number, high: number, o: number, thick: number, colour: THREE.Color) {
  const unit = high / 4, wide = unit * 1.15;
  for (const stroke of (LETTERS[character] ?? "").split("|")) {
    const points = stroke.split(" ").filter(Boolean).map(([x, y]) => [u + Number(x) * wide, v + Number(y) * unit]);
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1], [bx, by] = points[i], length = Math.hypot(bx - ax, by - ay) || 1;
      const ex = (bx - ax) / length * thick / 2, ey = (by - ay) / length * thick / 2;
      side.shape.light([
        side.at(ax - ex + ey, ay - ey - ex, o), side.at(bx + ex + ey, by + ey - ex, o),
        side.at(bx + ex - ey, by + ey + ex, o), side.at(ax - ex - ey, ay - ey + ex, o),
      ], colour);
    }
  }
}

/** Metres a word takes at a letter height. */
export const wordWidth = (word: string, high: number) => word.length * high * 0.86 - high * 0.28;

/** Glowing words along a wall, centred on `u`. */
export function write(side: Side, word: string, u: number, v: number, high: number, o: number, colour: THREE.Color) {
  const start = u - wordWidth(word, high) / 2;
  [...word].forEach((character, i) => letter(side, character, start + i * high * 0.86, v, high, o, high * 0.13, colour));
}

/** The same words from the top down, one letter under the other. */
export function writeDown(side: Side, word: string, u: number, top: number, high: number, o: number, colour: THREE.Color) {
  [...word].forEach((character, i) => letter(side, character, u - high * 0.2875, top - (i + 1) * high * 1.3 + high * 0.3, high, o, high * 0.13, colour));
}

/** Points along part of an oval, counted from its right and up, in degrees. */
const arc = (x: number, y: number, rx: number, ry: number, from: number, to: number, steps = 12): [number, number][] =>
  Array.from({ length: steps + 1 }, (_, i) => { const a = (from + (to - from) * i / steps) * Math.PI / 180; return [x + Math.cos(a) * rx, y + Math.sin(a) * ry]; });

// Numbers as a sign maker draws them, one wide and 1.6 high.
const SIX: [number, number][][] = [[[0.74, 1.6], [0.42, 1.28], [0.16, 0.9], ...arc(0.5, 0.5, 0.5, 0.5, 160, 520, 18)]];
const DIGITS: [number, number][][][] = [
  [arc(0.5, 0.8, 0.48, 0.8, 90, 450, 20)], [[[0.2, 1.22], [0.58, 1.6], [0.58, 0]]], [[...arc(0.5, 1.12, 0.47, 0.48, 165, -35), [0, 0], [1, 0]]],
  [arc(0.48, 1.2, 0.41, 0.4, 150, -90), arc(0.48, 0.4, 0.5, 0.4, 90, -150)], [[[0.78, 0], [0.78, 1.6]], [[0.78, 1.6], [0, 0.45], [1.02, 0.45]]], [[[0.92, 1.6], [0.2, 1.6], [0.12, 0.88], ...arc(0.47, 0.51, 0.5, 0.51, 130, -145)]],
  SIX, [[[0, 1.6], [1, 1.6], [0.34, 0]]], [arc(0.5, 1.2, 0.4, 0.4, 90, 450, 16), arc(0.5, 0.4, 0.5, 0.4, 90, 450, 16)], SIX.map((stroke) => stroke.map(([x, y]) => [1 - x, 1.6 - y])),
];

/** Metres that a number takes at a height. */
export const numberWidth = (number: number, high: number) => (String(number).length * 0.92 - 0.3) * high;

/** A number that stands out of a wall or a plate, from `o0` to `o1`, with its middle at `u` and its foot at `v`. */
export function numerals(side: Side, number: number, u: number, v: number, high: number, o0: number, o1: number, look: Paint) {
  const unit = high / 1.6, half = high * 0.06, start = u - numberWidth(number, high) / 2;
  [...String(number)].forEach((digit, n) => {
    for (const stroke of DIGITS[Number(digit)]) {
      const at = stroke.map(([x, y]) => [start + n * high * 0.92 + x * unit, v + y * unit]), last = at.length - 1, round = Math.hypot(at[0][0] - at[last][0], at[0][1] - at[last][1]) < half;
      // Where two lines meet, both are cut along the middle between them.
      const edge = at.map(([x, y], i) => {
        const [px, py] = at[i ? i - 1 : round ? last - 1 : 0], [qx, qy] = at[i < last ? i + 1 : round ? 1 : last], a = Math.hypot(x - px, y - py) || 1, b = Math.hypot(qx - x, qy - y) || 1;
        const ax = i || round ? (x - px) / a : (qx - x) / b, ay = i || round ? (y - py) / a : (qy - y) / b, bx = i < last || round ? (qx - x) / b : ax, by = i < last || round ? (qy - y) / b : ay;
        const nx = -(ay + by), ny = ax + bx, long = Math.hypot(nx, ny) || 1, far = half / Math.max(0.45, (nx * -ay + ny * ax) / long);
        return [[x + nx / long * far, y + ny / long * far], [x - nx / long * far, y - ny / long * far]];
      });
      for (let i = 1; i <= last; i++) {
        const [[ax, ay], [bx, by]] = edge[i - 1], [[cx, cy], [dx, dy]] = edge[i];
        side.shape.face([side.at(bx, by, o1), side.at(dx, dy, o1), side.at(cx, cy, o1), side.at(ax, ay, o1)], look, undefined, side.normal);
        side.shape.face([side.at(bx, by, o0), side.at(dx, dy, o0), side.at(dx, dy, o1), side.at(bx, by, o1)], look);
        side.shape.face([side.at(cx, cy, o0), side.at(ax, ay, o0), side.at(ax, ay, o1), side.at(cx, cy, o1)], look);
      }
    }
  });
}
