// Combs hair: draws every strand of a haircut anew along the way its picture runs, and cuts the ends to uneven lengths.
// The pictures the haircuts come with are small and have light painted in, which reads as carved wood up close.

const mix = (a, b, t) => a + (b - a) * t, step = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

function dice(count, seed) {
  const out = new Float32Array(count);
  for (let i = 0; i < count; i++) { seed = (seed * 16807) % 2147483647; out[i] = seed / 2147483647; }
  return out;
}

/** Blurs numbers on a square grid that count as much as `trust` says, and fills the places without any. */
function spread(values, trust, side, reach) {
  const kernel = Array.from({ length: reach * 2 + 1 }, (_, i) => Math.exp(-(((i - reach) / (reach * 0.5)) ** 2) / 2)), n = values.length / (side * side);
  let from = Float32Array.from(values, (v, i) => v * trust[(i / n) | 0]), weight = Float32Array.from(trust);
  for (const across of [1, side]) {
    const next = new Float32Array(from.length), heavy = new Float32Array(weight.length);
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) for (let k = -reach; k <= reach; k++) {
      const at = across === 1 ? x + k : y + k;
      if (at < 0 || at >= side) continue;
      const i = y * side + x, j = i + k * across, w = kernel[k + reach];
      heavy[i] += weight[j] * w;
      for (let c = 0; c < n; c++) next[i * n + c] += from[j * n + c] * w;
    }
    from = next;
    weight = heavy;
  }
  return from.map((v, i) => v / Math.max(1e-9, weight[(i / n) | 0]));
}

/** Which way strands run in each cell of a picture, as a unit step across and down, smoothed over its neighbours. */
export function ways(picture, width, side, inside) {
  const cell = width / side, sums = new Float32Array(side * side * 2), much = new Float32Array(side * side), light = (i) => picture[i * 4] * 0.3 + picture[i * 4 + 1] * 0.59 + picture[i * 4 + 2] * 0.11;
  for (let y = 1; y < width - 1; y++) for (let x = 1; x < width - 1; x++) {
    const i = y * width + x;
    if ([i - 1, i + 1, i - width, i + width].some((j) => picture[j * 4 + 3] < 200 || !inside(j))) continue;
    const across = light(i + 1) - light(i - 1), down = light(i + width) - light(i - width), at = Math.floor(y / cell) * side + Math.floor(x / cell);
    sums[at * 2] += across * across - down * down;
    sums[at * 2 + 1] += 2 * across * down;
    much[at] += across * across + down * down;
  }
  const twice = spread(sums.map((v, i) => v / Math.max(1e-6, much[i >> 1])), much.map((v) => Math.min(1, v / 4000)), side, 4), out = new Float32Array(side * side * 2);
  for (let i = 0; i < side * side; i++) {
    // Strands run across the steepest change of light.
    const turn = 0.5 * Math.atan2(twice[i * 2 + 1], twice[i * 2]) + Math.PI / 2;
    out[i * 2] = Math.cos(turn);
    out[i * 2 + 1] = Math.sin(turn);
  }
  return out;
}

/**
 * Smears dice along the strands, which leaves one long line for each strand. `far` is how far, in pixels each way,
 * `wide` how wide a strand is. The answer runs evenly from 0 to 1, so that a tenth of the strands is below 0.1.
 */
function smear(field, side, width, on, { far, wide, seed }) {
  const grid = Math.ceil(width / wide), noise = dice(grid * grid, seed), out = new Float32Array(width * width), scale = side / width, hop = Math.max(1, wide * 0.75), steps = Math.round(far / hop);
  const at = (x, y) => {
    const u = Math.min(grid - 1.001, Math.max(0, x / wide - 0.5)), v = Math.min(grid - 1.001, Math.max(0, y / wide - 0.5)), i = u | 0, j = v | 0, s = u - i, t = v - j, k = j * grid + i;
    return (noise[k] * (1 - s) + noise[k + 1] * s) * (1 - t) + (noise[k + grid] * (1 - s) + noise[k + grid + 1] * s) * t;
  };
  for (const i of on) {
    const x0 = (i % width) + 0.5, y0 = ((i / width) | 0) + 0.5;
    let sum = at(x0, y0), count = 1;
    for (const way of [1, -1]) {
      let x = x0, y = y0, dx = 0, dy = 0;
      for (let k = 0; k < steps; k++) {
        const cell = (Math.min(side - 1, Math.max(0, (y * scale) | 0)) * side + Math.min(side - 1, Math.max(0, (x * scale) | 0))) * 2;
        let a = field[cell], b = field[cell + 1];
        if (k ? a * dx + b * dy < 0 : way < 0) { a = -a; b = -b; }
        dx = k ? mix(dx, a, 0.5) : a;
        dy = k ? mix(dy, b, 0.5) : b;
        x += dx * hop;
        y += dy * hop;
        if (x < 0 || y < 0 || x >= width || y >= width) break;
        sum += at(x, y);
        count++;
      }
    }
    out[i] = (sum / count - 0.5) * Math.sqrt(count);
  }
  const some = Float32Array.from({ length: 20000 }, (_, k) => out[on[Math.floor((k / 20000) * on.length)]]).sort();
  for (const i of on) {
    let low = 0, high = some.length;
    while (low < high) { const middle = (low + high) >> 1; if (some[middle] < out[i]) low = middle + 1; else high = middle; }
    out[i] = low / some.length;
  }
  return out;
}

/** How far each pixel is from where its strand ends, looking only down the head, up to `most` pixels. Strands that end higher than `LOW` don't count: those are tied up or lie on the head. */
const LOW = 6.95;
function toEnd(field, side, width, on, clear, height, most) {
  const out = new Float32Array(width * width).fill(most), scale = side / width, hop = 2;
  for (const i of on) {
    let x = (i % width) + 0.5, y = ((i / width) | 0) + 0.5, dx = 0, dy = 0;
    const here = height(x, y);
    if (here === null) continue;
    const first = ((y * scale) | 0) * side + ((x * scale) | 0), a0 = field[first * 2], b0 = field[first * 2 + 1], reach = width / 64;
    const one = height(x + a0 * reach, y + b0 * reach) ?? here, other = height(x - a0 * reach, y - b0 * reach) ?? here;
    const way = one <= other ? 1 : -1;
    let last = here;
    for (let gone = 0; gone < most; gone += hop) {
      const cell = (Math.min(side - 1, (y * scale) | 0) * side + Math.min(side - 1, (x * scale) | 0)) * 2;
      let a = field[cell], b = field[cell + 1];
      if (gone ? a * dx + b * dy < 0 : way < 0) { a = -a; b = -b; }
      dx = a;
      dy = b;
      x += dx * hop;
      y += dy * hop;
      if (x < 0 || y < 0 || x >= width || y >= width || clear(((y | 0) * width) + (x | 0))) { if (last < LOW) out[i] = gone; break; }
      last = height(x, y) ?? last;
    }
  }
  return out;
}

/** How far each pixel is from the side of its lock, straight across the strands, up to `most` pixels. */
function toSide(field, side, width, on, clear, most) {
  const out = new Float32Array(width * width).fill(most), scale = side / width;
  for (const i of on) {
    const x = (i % width) + 0.5, y = ((i / width) | 0) + 0.5, cell = (((y * scale) | 0) * side + ((x * scale) | 0)) * 2, a = -field[cell + 1], b = field[cell];
    for (let gone = 1; gone < most && out[i] === most; gone += 1.5) for (const way of [gone, -gone]) {
      const u = Math.floor(x + a * way), v = Math.floor(y + b * way);
      if (u < 0 || v < 0 || u >= width || v >= width || clear(v * width + u)) out[i] = gone;
    }
  }
  return out;
}

/**
 * A picture of hair with strands of its own. `size` says how many pixels a tenth of a metre takes at a pixel, and is 0 where
 * nothing is used, so that strands are as thin on every lock whatever room it has on the picture. `ends` is how much shorter
 * the shortest strands are and `sides` how far the sides of a lock fray, both in tenths of a metre. `height` says how high up
 * a place of the picture sits on the head, or null where it isn't used.
 */
export function comb(picture, width, { ends, sides, height, size, side = 256 }) {
  const field = ways(picture, width, side, (i) => size(i) > 0), out = Uint8Array.from(picture), groups = new Map();
  for (let i = 0; i < width * width; i++) if (picture[i * 4 + 3] > 8 && size(i)) {
    const group = Math.round(Math.log2(size(i)) * 2);
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(i);
  }
  for (const [group, on] of groups) {
    const dm = 2 ** (group / 2), far = Math.min(160, dm * 0.5);
    const [fine, lock, broad] = [[Math.max(1.1, dm * 0.004), 1, 5], [Math.max(2.2, dm * 0.012), 1.2, 23], [Math.max(6, dm * 0.09), 1.2, 91]].map(([wide, longer, seed]) => smear(field, side, width, on, { far: far * longer, wide, seed }));
    const away = ends * dm > 2 && toEnd(field, side, width, on, (i) => picture[i * 4 + 3] < 100, height, ends * dm * 1.3), aside = sides * dm > 2 && toSide(field, side, width, on, (i) => picture[i * 4 + 3] < 100 || !size(i), sides * dm);
    for (const i of on) {
      out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = 255 * (0.62 + 0.22 * fine[i] + 0.10 * lock[i] + 0.06 * broad[i]);
      let left = 1;
      // Where it hangs free, a lock frays at its side: only some strands go all the way out.
      if (aside) left *= mix(step(-0.05, 0.10, aside[i] / (sides * dm) - 0.9 * (0.6 * lock[i] + 0.4 * fine[i]) ** 1.5), 1, step(7.2, 7.6, height((i % width) + 0.5, ((i / width) | 0) + 0.5) ?? 0));
      // Locks end together, more or less: some of the length is theirs and some is each strand's own.
      if (away) left *= away[i] >= ends * dm ? 1 : step(-0.02, 0.10, away[i] / (ends * dm) - (0.45 * lock[i] + 0.25 * broad[i] + 0.30 * fine[i]) ** 1.4);
      out[i * 4 + 3] = (away && picture[i * 4 + 3] > 150 ? 255 : picture[i * 4 + 3]) * left;
    }
  }
  return out;
}
