import type * as THREE from "three";
import type { Side } from "./shape";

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
