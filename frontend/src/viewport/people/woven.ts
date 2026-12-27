import type { Look } from "../character/look";
import type { V3 } from "../character/sculpt";
import type { Portion } from "./build";
import { toneOf, type Tone } from "./recipe";

/**
 * Hats and scarves, made row by row like real ones: plaited straw sewn in rings, six panels of cotton with a peak, ribbed wool with a turned-up edge.
 * They are modelled on one body and then fitted. The cloth comes from `scripts/people/woven.mjs`.
 */
type Hat = Exclude<Look["hat"], "none" | "fedora">;
type HatLook = Pick<Look, "hatColor" | "trim">;
type ScarfLook = Pick<Look, "trim" | "jacket">;
/** Rows of places around the head, each its own strip or sewn to the one before. */
interface Row { at: V3[]; tones: Tone[]; u: number[]; v: number; fresh: boolean }

const ease = (from: number, to: number, value: number) => { const t = Math.min(1, Math.max(0, (value - from) / (to - from))); return t * t * (3 - 2 * t); };
const lit = ([r, g, b]: Tone, light: number): Tone => [r * light, g * light, b * light];
const TURN = Math.PI * 2, ROUND = { x: 0.95, z: 1.05, middle: -0.012 };
/** The same number for the same row, between 0 and 1. */
const dice = (n: number) => { const v = Math.sin(n * 127.1 + 11.7) * 43758.5453; return v - Math.floor(v); };
const around = (turns: number) => Array.from({ length: turns + 1 }, (_, i) => (i / turns) * TURN);
const place = (angle: number, out: number, y: number): V3 => [Math.sin(angle) * out * ROUND.x, y, Math.cos(angle) * out * ROUND.z + ROUND.middle];

/** A line from the middle of the top down and out, cut into steps of one length. */
function steps(line: [out: number, y: number][], size: number): { out: number; y: number; at: number }[] {
  const found: { out: number; y: number; at: number }[] = [], lengths = line.map((_, i) => i ? Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]) : 0), whole = lengths.reduce((sum, one) => sum + one, 0), count = Math.round(whole / size);
  for (let k = 0; k <= count; k++) {
    let left = (k / count) * whole, i = 1;
    while (i < line.length - 1 && left > lengths[i]) left -= lengths[i++];
    const t = Math.min(1, left / lengths[i]);
    found.push({ out: line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, y: line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t, at: (k / count) * whole });
  }
  return found;
}

const curve = (points: [number, number][], fine = 8): [number, number][] => points.flatMap((from, i) => {
  if (i === points.length - 1) return [from];
  const before = points[Math.max(0, i - 1)], to = points[i + 1], after = points[Math.min(points.length - 1, i + 2)];
  return Array.from({ length: fine }, (_, k): [number, number] => {
    const t = k / fine;
    return [0, 1].map((n) => 0.5 * (2 * from[n] + (to[n] - before[n]) * t + (2 * before[n] - 5 * from[n] + 4 * to[n] - after[n]) * t * t + (3 * from[n] - before[n] - 3 * to[n] + after[n]) * t * t * t)) as [number, number];
  });
});

const PLAIT = 0.0085, BASE = 1.724;

function straw({ hatColor, trim }: HatLook, coarse: number): { picture: string; rows: Row[] }[] {
  const color = toneOf(hatColor), band = toneOf(trim), turns = Math.round(64 / coarse), angles = around(turns), size = PLAIT * (coarse > 2 ? 3 : 1);
  // The top dips a little, the sides lean in, and the brim leaves them in a soft bend.
  const line = curve([[0.0005, 1.822], [0.030, 1.826], [0.062, 1.822], [0.081, 1.804], [0.089, 1.776], [0.0945, 1.742], [0.102, BASE], [0.128, 1.717], [0.162, 1.713], [0.196, 1.716]]);
  const at = (angle: number, out: number, y: number): V3 => {
    const brim = ease(0.10, 0.196, out);
    return place(angle, out, y - brim * (0.012 * Math.cos(angle * 2) + 0.004 * Math.sin(angle * 3 + 1)) - brim * 0.006 * ease(0.2, 1, Math.cos(angle)));
  };
  const rings = steps(line, size), rows: Row[] = [];
  for (let k = 1; k < rings.length; k++) {
    const from = rings[k - 1], to = rings[k], repeats = Math.max(1, Math.round((TURN * to.out) / (PLAIT * 4))), slip = dice(k), light = (0.92 + 0.12 * dice(k + 40)) * (1 - 0.35 * ease(0.030, 0, Math.hypot(to.out - 0.099, to.y - BASE)));
    // Each plait is sewn over the edge of the one inside it.
    const back = 0.0030 / Math.hypot(to.out - from.out, to.y - from.y), under = { out: from.out - (to.out - from.out) * back, y: from.y - (to.y - from.y) * back };
    for (const [edge, ring, up] of [[1, under, 0.0004], [0, to, 0]] as const) rows.push({ at: angles.map((angle) => at(angle, ring.out, ring.y + up)), tones: angles.map((angle, i) => lit(color, light * (0.95 + 0.1 * dice(k * 7 + (i % turns) * 3) * Math.abs(Math.cos(angle))))), u: angles.map((angle) => (angle / TURN) * repeats + slip), v: edge, fresh: edge === 1 });
  }
  // A folded ribbon with its ends crossed on the left.
  const ribbon: Row[] = [[1.7285, 0.0972, 0.7], [1.730, 0.0988, 1], [1.752, 0.0951, 1], [1.7535, 0.0935, 0.7]].map(([y, out, light], i) => ({ at: angles.map((angle) => place(angle, out, y)), tones: angles.map(() => lit(band, light)), u: angles.map((angle) => angle * 4), v: i * 0.35, fresh: i === 0 }));
  const knot: Row[] = coarse > 1.8 ? [] : [-1, -0.8, 0, 0.8, 1].map((k, i) => {
    const angle = -1.75 + k * 0.10;
    return { at: [0, 1, 2, 3].map((n) => place(angle, 0.0995 + 0.0028 * (1 - k * k) - n * 0.00115, 1.7275 + n * 0.009)), tones: [0, 1, 2, 3].map(() => lit(band, 0.78 + 0.22 * (1 - k * k))), u: [0, 1, 2, 3].map((n) => n * 0.15), v: i * 0.15, fresh: i === 0 };
  });
  return [{ picture: "hat-straw", rows }, { picture: "hat-cloth", rows: [...ribbon, ...knot] }];
}

function cap({ hatColor, trim }: HatLook, coarse: number): { picture: string; rows: Row[] }[] {
  const color = toneOf(hatColor), accent = toneOf(trim), rows: Row[] = [], many = coarse > 2 ? 3 : coarse > 1 ? 5 : 8;
  // Six panels: the angles crowd together where they are sewn, so that the seams stay thin.
  const angles = Array.from({ length: 6 }, (_, p) => [0, 0.018, ...Array.from({ length: many - 1 }, (__, i) => (i + 1) / many), 0.982].map((t) => (p + t) * (TURN / 6))).flat();
  angles.push(TURN);
  const seam = (angle: number) => { const t = (angle / (TURN / 6)) % 1; return Math.min(t, 1 - t) < 0.01 ? 1 : 0; };
  const line = curve([[0.0005, 1.8085], [0.022, 1.8075], [0.046, 1.8015], [0.068, 1.786], [0.0845, 1.763], [0.0935, 1.734], [0.0965, 1.703], [0.0945, 1.6965]]);
  for (const { out, y, at } of steps(line, coarse > 2 ? 0.026 : coarse > 1 ? 0.013 : 0.0085)) {
    const low = ease(1.76, 1.71, y);
    rows.push({ at: angles.map((angle) => {
      // The front stands up straighter than the back, and the panels swell between their seams.
      const front = ease(0.35, 1, Math.cos(angle)), swell = 1 + 0.016 * Math.sin(((angle / (TURN / 6)) % 1) * Math.PI) - seam(angle) * 0.008;
      return place(angle, out * swell * (1 + front * 0.11 * ease(1.808, 1.75, y)), y + front * 0.003 * (1 - low));
    }), tones: angles.map((angle) => lit(color, (1 - seam(angle) * 0.42) * (1 - 0.2 * ease(1.705, 1.697, y)))), u: angles.map((angle) => angle * 3), v: -at * 9, fresh: !rows.length });
  }
  // The peak: bent over the brow, with a stitched edge.
  const across = Math.round(24 / coarse), out = Math.max(2, Math.round(8 / coarse)), REACH = 1.02;
  const peak = (s: number, t: number, down: number): V3 => {
    const angle = s * REACH, [x, , z] = place(angle, 0.0935 * (1 + 0.115 * ease(0.35, 1, Math.cos(angle))), 0), far = 0.074 * Math.sqrt(Math.max(0, 1 - Math.abs(s) ** 2.6)) * t, spread = 1 - 0.10 * t * Math.abs(s);
    return [x * spread, 1.7045 - far * 0.20 - (x * spread) ** 2 * (1.5 + 1.6 * t) - down, z + far - 0.001];
  };
  const wide = Array.from({ length: across + 1 }, (_, i) => (i / across) * 2 - 1);
  for (const [down, light] of [[0, 1], [0.003, 0.5]]) for (let k = 0; k <= out; k++) {
    const t = down ? 1 - k / out : k / out, stitched = !down && k % 2 === 1 && coarse === 1 ? 0.93 : 1;
    rows.push({ at: wide.map((s) => peak(s, t, down)), tones: wide.map(() => lit(color, light * stitched * (1 - 0.35 * ease(0.12, 0, t)))), u: wide.map((s) => s * 3), v: t * 1.1, fresh: !down && k === 0 });
  }
  if (coarse < 2) for (const [k, [r, y]] of ([[0.0002, 1.8122], [0.004, 1.8116], [0.0066, 1.8098], [0.0072, 1.8075]] as const).entries()) {
    const ring = around(12);
    rows.push({ at: ring.map((angle) => place(angle, r, y)), tones: ring.map(() => accent), u: ring.map((angle) => angle * 0.1), v: k * 0.05, fresh: !k });
  }
  return [{ picture: "hat-cloth", rows }];
}

function beanie({ hatColor, trim }: HatLook, coarse: number): { picture: string; rows: Row[] }[] {
  const color = toneOf(hatColor), edge = toneOf(trim), turns = Math.round(72 / coarse), angles = around(turns), rows: Row[] = [], size = 0.0085 * coarse;
  const slouch = (angle: number, out: number, y: number): V3 => { const [x, , z] = place(angle, out, 0), high = ease(1.74, 1.83, y); return [x, y + z * 0.10 + high * 0.002 * Math.sin(angle * 5), z - high * 0.010]; };
  const add = (line: [number, number][], tone: Tone, dark: (y: number) => number) => {
    let fresh = true;
    for (const { out, y, at } of steps(line, size)) { rows.push({ at: angles.map((angle) => slouch(angle, out, y)), tones: angles.map(() => lit(tone, dark(y))), u: angles.map((angle) => (angle / TURN) * 11), v: -at * 11, fresh }); fresh = false; }
  };
  add(curve([[0.0005, 1.832], [0.020, 1.830], [0.045, 1.8205], [0.068, 1.802], [0.085, 1.774], [0.0945, 1.738], [0.0965, 1.716]]), color, (y) => 1 - 0.4 * ease(1.745, 1.728, y));
  add(curve([[0.0960, 1.7315], [0.1000, 1.7345], [0.1035, 1.729], [0.1045, 1.712], [0.1030, 1.692], [0.0985, 1.687], [0.0950, 1.692]]), edge, (y) => 1 - 0.35 * ease(1.692, 1.686, y));
  return [{ picture: "hat-knit", rows }];
}

/** A scarf: twice around the neck, with one end down the front. */
function scarf({ trim, jacket }: ScarfLook, coarse: number): { picture: string; rows: Row[] }[] {
  const color = toneOf(trim), stripe = lit(toneOf(jacket), 0.75), round = around(Math.max(6, Math.round(16 / coarse))), rows: Row[] = [];
  let along = 0;
  const add = (middle: V3, out: V3, side: V3, thick: number, high: number, tone: Tone, fresh: boolean) => rows.push({
    at: round.map((angle) => [0, 1, 2].map((k) => middle[k] + out[k] * Math.cos(angle) * thick + side[k] * Math.sin(angle) * high) as V3),
    // Dark where it lies on the coat and on itself.
    tones: round.map((angle) => lit(tone, 0.62 + 0.38 * ease(-0.7, 0.5, Math.cos(angle)))), u: round.map((angle) => (angle / TURN) * 2.4), v: along * 11, fresh,
  });
  const count = Math.round(66 / coarse);
  for (let i = 0; i <= count; i++) {
    // From behind the left ear around, sinking and widening as the second turn lies over the first.
    const t = i / count, angle = -2.2 + t * TURN * 1.86, low = ease(0.38, 0.60, t), fold = Math.sin(angle * 5 + 1) * 0.0035 + Math.sin(angle * 9 + low * 4) * 0.0018, out = 0.0815 + low * 0.018 + fold;
    const way: V3 = [Math.sin(angle), 0, Math.cos(angle)], lean = 0.30 + low * 0.25, up: V3 = [-way[0] * lean, 1, -way[2] * lean];
    add([way[0] * out, 1.507 - low * 0.030 - ease(0.8, 1, t) * 0.004 + Math.sin(angle * 3) * 0.003, way[2] * out * (1 - low * 0.04) - 0.008 + low * 0.012], way, up, 0.0155 + fold * 0.5, 0.030 - low * 0.002, color, !i);
    along += (0.092 * TURN * 1.86) / count;
  }
  const long = Math.round(26 / coarse), edges = [0.70, 0.76, 0.80, 0.86];
  let last = false;
  for (let i = 0; i <= long; i++) {
    const t = i / long, tail = (tone: Tone, fresh: boolean) => add([0.040 + t * 0.022, 1.480 - t * 0.255, 0.098 + ease(0, 0.5, t) * 0.036 + ease(0.5, 1, t) * 0.012 + Math.sin(t * 9) * 0.0015], [0, 0.12, 1], [1, 0, Math.sin(t * 7) * 0.12], 0.0125 - ease(0, 0.4, t) * 0.0055, 0.030 + ease(0, 0.5, t) * 0.012, tone, fresh);
    const striped = edges.filter((edge) => t >= edge).length % 2 === 1;
    if (striped !== last) tail(last ? stripe : color, !i);
    tail(striped ? stripe : color, !i);
    last = striped;
    along += 0.255 / long;
  }
  return [{ picture: "hat-knit", rows }];
}

/** Cloth as things to draw. A `plain` one has its pictures painted into its colours. `pull` says which joints a place follows, and `put` where it goes on this body. */
function sew(pieces: { picture: string; rows: Row[] }[], plain: boolean, pull: (y: number) => [joint: number, weight: number][], put: (x: number, y: number, z: number) => V3): Portion[] {
  return pieces.map(({ picture, rows }) => {
    const position: number[] = [], color: number[] = [], uv: number[] = [], index: number[] = [], skinIndex: number[] = [], skinWeight: number[] = [], shade = plain ? { "hat-straw": 0.66, "hat-cloth": 0.8, "hat-knit": 0.45 }[picture]! : 1;
    rows.forEach(({ at, tones, u, v, fresh }, r) => {
      const start = position.length / 3;
      at.forEach((spot, i) => {
        const [first, second] = pull(spot[1]), most = Math.round(first[1] * 255);
        position.push(...put(...spot));
        color.push(...lit(tones[i], shade));
        uv.push(u[i], v);
        skinIndex.push(first[0], second?.[0] ?? 0, 0, 0);
        skinWeight.push(most, 255 - most, 0, 0);
      });
      if (!fresh && r) for (let i = 0; i + 1 < at.length; i++) { const a = start - at.length + i, b = start + i; index.push(a, b, a + 1, a + 1, b, b + 1); }
    });
    const places = Float32Array.from(position);
    return {
      picture: plain ? "" : picture, normal: !plain, cut: false, twoSided: true, position: places, normals: smooth(places, index), uv: Float32Array.from(plain ? [] : uv), color: Float32Array.from(color),
      skinIndex: Uint8Array.from(skinIndex), skinWeight: Uint8Array.from(skinWeight), index: Uint32Array.from(index),
    };
  });
}

type Put = (x: number, y: number, z: number) => V3;
/** `coarse` above 1 saves triangles. */
export const hat = (kind: Hat, look: HatLook, coarse: number, plain: boolean, head: number, put: Put) => sew((kind === "straw" ? straw : kind === "cap" ? cap : beanie)(look, coarse), plain, () => [[head, 1]], put);
export const wrap = (look: ScarfLook, coarse: number, plain: boolean, chest: number, neck: number, put: Put) =>
  sew(scarf(look, coarse), plain, (y) => { const t = ease(1.45, 1.53, y) * 0.7; return [[chest, 1 - t], [neck, t]]; }, put);

/** Which way every place faces, the same for places that lie on top of each other, so that no seam shows. */
function smooth(position: Float32Array, index: number[]): Float32Array {
  const sums = new Map<string, V3>(), key = (p: number) => `${Math.round(position[p * 3] * 2e4)},${Math.round(position[p * 3 + 1] * 2e4)},${Math.round(position[p * 3 + 2] * 2e4)}`;
  const names = Array.from({ length: position.length / 3 }, (_, p) => key(p));
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => index[t + k]), u = [0, 1, 2].map((k) => position[b * 3 + k] - position[a * 3 + k]), v = [0, 1, 2].map((k) => position[c * 3 + k] - position[a * 3 + k]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const p of [a, b, c]) { const sum = sums.get(names[p]) ?? [0, 0, 0]; for (let k = 0; k < 3; k++) sum[k] += n[k]; sums.set(names[p], sum); }
  }
  return Float32Array.from(names.flatMap((name) => { const [x, y, z] = sums.get(name) ?? [0, 1, 0], long = Math.hypot(x, y, z) || 1; return [x / long, y / long, z / long]; }));
}
