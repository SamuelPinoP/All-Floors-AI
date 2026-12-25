import type { Marks } from "./figure";
import type { BodyMeta, Parts } from "./library";
import { dice, toneOf, type Recipe, type Tone } from "./recipe";

/**
 * What is on somebody's skin: freckles, lines of age, scars, make-up and dirt.
 * Where things are is worked out here, on the body as it was before anything was shaped, and `paintSkin` draws them on the picture of the skin.
 */
export interface Paint {
  /** The same for everybody whose skin looks the same. */
  key: string;
  /** Soft spots: across and down the picture from 0 to 1, how wide, a colour and how much of it. */
  dots: Dot[];
  lines: { at: [u: number, v: number][]; wide: number; colour: string; clear: number }[];
  /** Coloured places, as triangles on the picture. `red` colours only what is red there already, like lips. */
  areas: { corners: Float32Array; colour: string; clear: number; soft: number; red?: boolean }[];
  /** A photo of older skin to lay over this one, and how much of it. */
  older?: { picture: string; clear: number };
  /** How much of what a photo of skin shows is smoothed away, as in a drawing. */
  flat?: number;
}
type Dot = [u: number, v: number, wide: number, colour: string, clear: number];
type V3 = [number, number, number];

const smooth = (from: number, to: number, value: number) => { const t = Math.min(1, Math.max(0, (value - from) / (to - from))); return t * t * (3 - 2 * t); };
const UNIT = 1 / 4096;

const LIPS = (x: number, y: number, z: number) => smooth(6.44, 6.50, y) * smooth(6.78, 6.72, y) * smooth(0.36, 0.28, Math.abs(x)) * smooth(1.22, 1.30, z);
const LIDS = (x: number, y: number, z: number) => smooth(7.27, 7.31, y) * smooth(7.52, 7.42, y) * smooth(0.10, 0.16, Math.abs(x)) * smooth(0.56, 0.48, Math.abs(x)) * smooth(1.05, 1.15, z);

/** The colour of the skin at each vertex. Under a beard it's darker, and from far away that is all there is of it. */
export function tinted({ arrays }: Parts<BodyMeta>, { colours: { skin, hair: roots, beard: whiskers }, beard, figure }: Recipe, far: boolean): (vertex: number) => Tone {
  const stubble = beard ? 0 : figure.marks?.stubble ?? 0, grown = beard ? arrays[`beard.${beard}`] : stubble ? arrays["beard.full"] : null;
  if (!grown) return () => skin;
  const most = beard ? (far ? 1 : 0.6) : stubble * 0.42;
  const hair = beard ? whiskers : roots;
  return (vertex) => skin.map((value, k) => value + (hair[k] * 0.8 - value) * (grown[vertex] / 255) * most) as Tone;
}

export function marksOf(body: Parts<BodyMeta>, recipe: Recipe): Paint | undefined {
  const { figure: { marks: set, drawn }, face } = recipe;
  if (!set && !drawn) return undefined;
  const marks = set ?? {};
  const { positions, from, uv, near } = body.arrays, paint: Paint = { key: "", dots: [], lines: [], areas: [] };
  const at = (vertex: number): V3 => [positions[from[vertex] * 3], positions[from[vertex] * 3 + 1], positions[from[vertex] * 3 + 2]];
  const spot = (vertex: number): [number, number] => [uv[vertex * 2] * UNIT, 1 - uv[vertex * 2 + 1] * UNIT];
  const head: number[] = [];
  for (let t = 0; t < near.length; t += 3) if (at(near[t])[1] > 6.1 && uv[near[t] * 2] * UNIT < 0.532) head.push(near[t], near[t + 1], near[t + 2]);
  /** Lays spots on the skin, as many as `much` asks for at each place. */
  const spread = (name: string, count: number, much: (x: number, y: number, z: number) => number, put: (u: number, v: number, roll: () => number) => void) => {
    const roll = dice(`${face}/${name}`), wanted: number[] = [];
    let sum = 0;
    for (let t = 0; t < head.length; t += 3) {
      const [a, b, c] = [at(head[t]), at(head[t + 1]), at(head[t + 2])], u = b.map((value, k) => value - a[k]), v = c.map((value, k) => value - a[k]);
      sum += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) * much((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3);
      wanted.push(sum);
    }
    for (let i = 0; i < count; i++) {
      const to = roll() * sum, t = wanted.findIndex((value) => value >= to) * 3;
      if (t < 0) continue;
      let p = roll(), q = roll();
      if (p + q > 1) [p, q] = [1 - p, 1 - q];
      const [a, b, c] = [spot(head[t]), spot(head[t + 1]), spot(head[t + 2])];
      put(a[0] + (b[0] - a[0]) * p + (c[0] - a[0]) * q, a[1] + (b[1] - a[1]) * p + (c[1] - a[1]) * q, roll);
    }
  };
  /** A line over the skin, through the nearest places to some points. */
  const along = (points: V3[]): [number, number][] => points.map((point) => {
    let best = head[0], least = Infinity;
    for (const vertex of head) { const p = at(vertex), far = (p[0] - point[0]) ** 2 + (p[1] - point[1]) ** 2 + (p[2] - point[2]) ** 2; if (far < least) { least = far; best = vertex; } }
    return spot(best);
  });
  const area = (much: (x: number, y: number, z: number) => number): Float32Array => {
    const out: number[] = [];
    for (let t = 0; t < head.length; t += 3) {
      const corners = [head[t], head[t + 1], head[t + 2]];
      if (corners.reduce((sum, vertex) => sum + much(...at(vertex)), 0) > 1.2) for (const vertex of corners) out.push(...spot(vertex));
    }
    return Float32Array.from(out);
  };
  const { freckles = 0, wrinkles = 0, dirt = 0, scar = "none", lipstick, shadow, paint: war } = marks, dark = recipe.skin.includes("african");
  if (wrinkles > 0.02) paint.older = { picture: recipe.skin.replace(/^(young|middleage)/, "old"), clear: wrinkles * (recipe.skin.startsWith("old") ? 0 : 0.85) };
  if (freckles > 0.02) spread("freckles", Math.round(60 + freckles * 460), (x, y, z) => smooth(0.75, 1.15, z) * (0.12 + smooth(0.62, 0.15, Math.abs(y - 7.02)) * smooth(0.75, 0.25, Math.abs(x))),
    (u, v, roll) => { const small = roll(); paint.dots.push([u, v, 0.0009 + small * small * 0.0021, dark ? "#3a1c10" : "#8a4a24", (0.16 + roll() * 0.34) * (0.55 + freckles * 0.45)]); });
  if (dirt > 0.02) spread("dirt", Math.round(16 + dirt * 60), (x, y, z) => 0.25 + smooth(0.8, 1.3, z), (u, v, roll) => paint.dots.push([u, v, 0.008 + roll() * 0.035, "#241c16", (0.05 + roll() * 0.13) * (0.4 + dirt * 0.6)]));
  const cut = { none: null, cheek: [[0.62, 7.02, 0.95], [0.54, 6.93, 1.1], [0.47, 6.84, 1.2], [0.42, 6.75, 1.25], [0.36, 6.66, 1.28]], eye: [[-0.24, 7.72, 1.3], [-0.27, 7.58, 1.32], [-0.30, 7.46, 1.3], [-0.33, 7.12, 1.28], [-0.36, 7.0, 1.24], [-0.39, 6.9, 1.2]], lip: [[0.12, 6.86, 1.55], [0.13, 6.79, 1.55], [0.14, 6.72, 1.55], [0.13, 6.62, 1.5]] }[scar] as V3[] | null;
  if (cut) {
    const line = along(cut);
    paint.lines.push({ at: line, wide: 0.0082, colour: dark ? "#5a2f22" : "#b3695a", clear: 0.4 }, { at: line, wide: 0.0034, colour: dark ? "#b98a72" : "#f3d2c2", clear: 0.75 });
  }
  if (lipstick) paint.areas.push({ corners: area(LIPS), colour: lipstick, clear: 0.85, soft: 0.004, red: true });
  if (shadow) paint.areas.push({ corners: area(LIDS), colour: shadow, clear: 0.5, soft: 0.009 });
  if (war) paint.areas.push({ corners: area((x, y, z) => (Math.abs(y - 7.24) < 0.13 && z > 0.7 ? 1 : 0)), colour: war, clear: 0.82, soft: 0.003 });
  if (drawn) paint.flat = drawn;
  if (!paint.dots.length && !paint.lines.length && !paint.areas.length && !paint.older && !paint.flat) return undefined;
  paint.key = JSON.stringify([face, recipe.skin, marks satisfies Marks, drawn ?? 0]);
  return paint;
}

type Drawn = CanvasImageSource & { width: number; height: number };
/** The picture of skin with everything on it. The colour of the person is laid over it later, so paint has to be lighter by as much. */
export function paintSkin(skin: Drawn, paint: Paint, tint: Tone, older?: Drawn): HTMLCanvasElement {
  const canvas = document.createElement("canvas"), { width, height } = skin, sheet = () => { const page = document.createElement("canvas"); page.width = width; page.height = height; return page; };
  canvas.width = width; canvas.height = height;
  const context = canvas.getContext("2d")!;
  context.drawImage(skin, 0, 0, width, height);
  if (older && paint.older) {
    context.globalAlpha = paint.older.clear;
    context.drawImage(older, 0, 0, width, height);
    context.globalAlpha = 1;
  }
  if (paint.flat) {
    context.globalAlpha = paint.flat;
    context.filter = `blur(${width * 0.009}px)`;
    context.drawImage(canvas, 0, 0);
    context.filter = "none";
    context.globalAlpha = 1;
  }
  const own = (colour: string) => `rgb(${toneOf(colour).map((value, k) => { const light = Math.min(1, value / Math.max(0.05, tint[k])); return Math.round(255 * (light <= 0.0031308 ? light * 12.92 : 1.055 * light ** (1 / 2.4) - 0.055)); }).join(",")})`;
  for (const { corners, colour, clear, soft, red } of paint.areas) {
    const page = sheet(), layer = page.getContext("2d")!;
    layer.filter = `blur(${Math.max(1, soft * width)}px)`;
    layer.fillStyle = layer.strokeStyle = "#fff";
    layer.beginPath();
    for (let i = 0; i < corners.length; i += 6) { layer.moveTo(corners[i] * width, corners[i + 1] * height); layer.lineTo(corners[i + 2] * width, corners[i + 3] * height); layer.lineTo(corners[i + 4] * width, corners[i + 5] * height); layer.closePath(); }
    layer.fill();
    layer.filter = "none";
    let [left, top, right, bottom] = [1, 1, 0, 0];
    for (let i = 0; i < corners.length; i += 2) { left = Math.min(left, corners[i]); right = Math.max(right, corners[i]); top = Math.min(top, corners[i + 1]); bottom = Math.max(bottom, corners[i + 1]); }
    const x = Math.max(0, Math.floor(left * width) - 12), y = Math.max(0, Math.floor(top * height) - 12), w = Math.min(width - x, Math.ceil((right - left) * width) + 24), h = Math.min(height - y, Math.ceil((bottom - top) * height) + 24);
    if (!(w > 0 && h > 0)) continue;
    const mask = layer.getImageData(x, y, w, h).data, below = context.getImageData(x, y, w, h), { data } = below, [r, g, b] = own(colour).match(/\d+/g)!.map(Number);
    let usual = 0, count = 0;
    if (red) for (let i = 0; i < data.length; i += 4) if (mask[i + 3] < 8) { usual += data[i] / (data[i + 1] + 1); count++; }
    usual /= count || 1;
    for (let i = 0; i < data.length; i += 4) {
      const much = (mask[i + 3] / 255) * clear * (red ? smooth(usual * 1.02, usual * 1.16, data[i] / (data[i + 1] + 1)) : 1);
      // Paint keeps the light and shade of what is under it.
      const light = (data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11) / 150;
      for (const [k, value] of [[0, r], [1, g], [2, b]]) data[i + k] += (value * (0.35 + 0.65 * light) - data[i + k]) * much;
    }
    context.putImageData(below, x, y);
  }
  for (const { at, wide, colour, clear } of paint.lines) {
    context.strokeStyle = own(colour); context.globalAlpha = clear; context.lineWidth = wide * width; context.lineCap = context.lineJoin = "round"; context.filter = `blur(${wide * width * 0.22}px)`;
    context.beginPath();
    at.forEach(([u, v], i) => (i && Math.hypot(u - at[i - 1][0], v - at[i - 1][1]) < 0.12 ? context.lineTo(u * width, v * height) : context.moveTo(u * width, v * height)));
    context.stroke();
  }
  context.filter = "none";
  for (const [u, v, wide, colour, clear] of paint.dots) {
    const x = u * width, y = v * height, size = wide * width, light = context.createRadialGradient(x, y, 0, x, y, size), own_ = own(colour).slice(4, -1);
    light.addColorStop(0, `rgba(${own_},${clear})`); light.addColorStop(0.45, `rgba(${own_},${clear * 0.8})`); light.addColorStop(1, `rgba(${own_},0)`);
    context.globalAlpha = 1; context.fillStyle = light;
    context.fillRect(x - size, y - size, size * 2, size * 2);
  }
  context.globalAlpha = 1;
  return canvas;
}
