// Draws the fine relief of skin: small cells with furrows between them, and pores where furrows meet.
//   node pores.mjs <folder for the file>
// Red is height, green how rough it is, blue where it is a little redder. Everything is drawn here, nothing is copied.
// Needs `sharp`, which the studio itself doesn't use: `npm install --no-save sharp`.
import { join } from "node:path";
import { createRequire } from "node:module";

const sharp = createRequire(join(process.cwd(), "tools.js"))("sharp");
const SIDE = 512, CELLS = 40;
let seed = 7;
const chance = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const wrap = (v, n) => ((v % n) + n) % n;
const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const seeds = Array.from({ length: CELLS * CELLS }, () => ({ x: chance() * 0.9, y: chance() * 0.9, high: 0.85 + chance() * 0.15, pore: chance() < 0.4 ? 0.10 + chance() * 0.12 : 0, px: chance(), py: chance() }));

/** Slow clouds that repeat with the picture. */
function clouds(cells) {
  const grid = Array.from({ length: cells * cells }, chance), at = (x, y) => grid[wrap(y, cells) * cells + wrap(x, cells)];
  return (u, v) => {
    const x = u * cells, y = v * cells, i = Math.floor(x), j = Math.floor(y), s = smooth(0, 1, x - i), t = smooth(0, 1, y - j);
    return (at(i, j) * (1 - s) + at(i + 1, j) * s) * (1 - t) + (at(i, j + 1) * (1 - s) + at(i + 1, j + 1) * s) * t;
  };
}
const wide = clouds(5), fine = clouds(13);
const out = Buffer.alloc(SIDE * SIDE * 3);
for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
  const u = (x / SIDE) * CELLS, v = (y / SIDE) * CELLS;
  let first = 9, second = 9, high = 1, pit = 0;
  for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
    const cx = Math.floor(u) + i, cy = Math.floor(v) + j, cell = seeds[wrap(cy, CELLS) * CELLS + wrap(cx, CELLS)];
    const away = Math.hypot(cx + cell.x - u, cy + cell.y - v);
    if (away < first) { second = first; first = away; high = cell.high; } else if (away < second) second = away;
    if (cell.pore) pit = Math.max(pit, 1 - smooth(cell.pore * 0.5, cell.pore * 2.4, Math.hypot(cx + cell.px - u, cy + cell.py - v)));
  }
  const height = (0.45 + 0.55 * smooth(0, 0.34, second - first)) * high * (1 - pit * 0.75), at = (y * SIDE + x) * 3;
  const cloud = wide(x / SIDE, y / SIDE) * 0.65 + fine(x / SIDE, y / SIDE) * 0.35;
  out[at] = height * 255;
  out[at + 1] = 255 * Math.min(1, 0.80 + 0.2 * (1 - height) + 0.1 * (cloud - 0.5));
  out[at + 2] = cloud * 255;
}
await sharp(out, { raw: { width: SIDE, height: SIDE, channels: 3 } }).webp({ quality: 84 }).toFile(join(process.argv[2], "pores.webp"));
