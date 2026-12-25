// Makes the cloth of hats and scarves: plaited straw, woven cotton and ribbed wool, each with its bumps. Everything is drawn here, nothing is copied.
//
//   node woven.mjs <output folder>
//
// Needs `sharp`, which the studio itself doesn't use: `npm install --no-save sharp`.
import { join } from "node:path";
import { createRequire } from "node:module";

const sharp = createRequire(join(process.cwd(), "tools.js"))("sharp"), target = process.argv[2];
let seed = 11;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const mod = (v, n) => ((v % n) + n) % n, mix = (a, b, t) => a + (b - a) * t, step = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const dice = (count) => Float32Array.from({ length: count }, random);

/** Saves a picture and its bumps. `at` answers with height from 0 to 1 and a colour from 0 to 1 for a pixel; both repeat. */
async function save(name, W, H, deep, at) {
  const height = new Float32Array(W * H), colour = Buffer.alloc(W * H * 3), bumps = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const { high, tone } = at(x + 0.5, y + 0.5);
    height[y * W + x] = high;
    tone.forEach((value, k) => { colour[(y * W + x) * 3 + k] = Math.round(Math.min(1, Math.max(0, value)) * 255); });
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const h = (a, b) => height[mod(y + b, H) * W + mod(x + a, W)], n = [(h(-1, 0) - h(1, 0)) * deep, (h(0, 1) - h(0, -1)) * deep, 1], long = Math.hypot(...n);
    n.forEach((value, k) => { bumps[(y * W + x) * 3 + k] = Math.round((value / long * 0.5 + 0.5) * 255); });
  }
  const raw = { raw: { width: W, height: H, channels: 3 } };
  await sharp(colour, raw).webp({ quality: 88, smartSubsample: true }).toFile(join(target, `${name}.webp`));
  await sharp(bumps, raw).webp({ quality: 90, smartSubsample: true }).toFile(join(target, `${name}-normal.webp`));
}

// One row of a plait, three straws wide: every straw runs up one side and down the other, over and under its neighbours.
{
  const W = 512, H = 128, COUNT = 16, own = dice(COUNT * 2), fine = dice(4096);
  await save("hat-straw", W, H, 3.2, (x, y) => {
    const across = (y / H) * 2 - 1, side = across < 0 ? 0 : 1, wide = W / COUNT;
    const run = x / wide + Math.abs(across) * 1.5 + side * 0.5, straw = mod(Math.floor(run), COUNT), within = mod(run, 1) * 2 - 1;
    const round = Math.sqrt(Math.max(0, 1 - within * within * 0.96)), under = step(0.0, 0.35, Math.abs(across)) * step(1.0, 0.86, Math.abs(across));
    const thread = fine[Math.floor(mod(run, COUNT) * 14) % 4096] * 0.6 + fine[(Math.floor(mod(run, COUNT) * 37) + 900) % 4096] * 0.4, tone = own[straw + side * COUNT];
    const high = round * mix(0.45, 1, under) + thread * 0.06, light = (0.60 + 0.40 * Math.min(1, round * 1.25)) * mix(0.78, 1, under) * (0.84 + tone * 0.16) * (0.94 + thread * 0.06);
    return { high, tone: [light, light * (0.975 + tone * 0.02), light * (0.90 + tone * 0.08)] };
  });
}

// Cotton twill: threads that step over one place further in every row.
{
  const S = 256, COUNT = 48, own = dice(COUNT), other = dice(COUNT);
  await save("hat-cloth", S, S, 1.6, (x, y) => {
    const u = x / S * COUNT, v = y / S * COUNT, i = Math.floor(u), j = Math.floor(v), over = mod(i + j, 4) < 3;
    const a = mod(u, 1) * 2 - 1, b = mod(v, 1) * 2 - 1, round = Math.sqrt(1 - (over ? a * a : b * b) * 0.9), end = over ? 1 : 0.62, light = 0.80 + 0.12 * round * end + 0.08 * (over ? own[i] : other[j]);
    return { high: round * end, tone: [light, light, light] };
  });
}

// Ribbed wool: columns of small V's, two standing out and two lying back.
{
  const W = 256, H = 256, COLUMNS = 8, ROWS = 16, own = dice(COLUMNS * ROWS), fuzz = dice(W * H);
  await save("hat-knit", W, H, 5, (x, y) => {
    const u = x / W * COLUMNS, column = Math.floor(u), across = mod(u, 1) * 2 - 1, v = y / H * ROWS + Math.abs(across) * 0.75, row = mod(Math.floor(v), ROWS), along = mod(v, 1) * 2 - 1;
    const rib = 0.5 - 0.5 * Math.cos((u / 4) * Math.PI * 2), yarn = Math.sqrt(Math.max(0, 1 - along * along * 0.85)) * Math.sqrt(Math.max(0, 1 - (Math.abs(across) * 2 - 1) ** 2 * 0.8));
    const hair = fuzz[(Math.floor(y) * W + Math.floor(x)) % fuzz.length], light = (0.50 + 0.36 * yarn + 0.05 * hair) * (0.66 + 0.34 * rib) + 0.09 * own[column * ROWS + row];
    return { high: yarn * 0.45 + rib * 0.9 + hair * 0.03, tone: [light, light, light] };
  });
}
