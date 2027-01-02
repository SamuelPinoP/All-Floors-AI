/** What grass looks like. 1 is how much the land has by itself, and no colour is the land's own (backend/app/services/grass.py). */
export interface GrassLook {
  color: string | null;
  height: number;
  thickness: number;
  /** From -1 for fresh to 1 for straw. */
  dryness: number;
  flowers: number;
  flower_color: string | null;
}

/** The grass of a world: how all of it looks, and what was painted, the newest last. */
export interface Grass {
  look: GrassLook | null;
  strokes: { look: GrassLook | null; radius: number; points: [number, number][] }[];
}

export const OWN_GRASS: GrassLook = { color: null, height: 1, thickness: 1, dryness: 0, flowers: 1, flower_color: null };

const look = (color: string | null, height: number, thickness: number, dryness: number, flowers: number): GrassLook => ({ color, height, thickness, dryness, flowers, flower_color: null });
/** Looks to start from. `shown` is the colour of a look that keeps the land's own. */
export const GRASS_LOOKS: { id: string; label: string; look: GrassLook; shown?: string }[] = [
  { id: "own", label: "The land's own", look: OWN_GRASS, shown: "#6d8f45" },
  { id: "fresh", label: "Fresh", look: look("#5f9a3a", 1, 1.3, -0.6, 1) },
  { id: "dry", label: "Dry", look: look("#b59a4e", 0.9, 0.8, 0.7, 0.2) },
  { id: "autumn", label: "Autumn", look: look("#a8662c", 1, 0.9, 0.3, 0.1) },
  { id: "meadow", label: "Flower meadow", look: look(null, 1.6, 1.3, -0.2, 2.4), shown: "#8fae5a" },
  { id: "lawn", label: "Lawn", look: look("#578f38", 0.3, 1.6, -0.8, 0) },
  { id: "red", label: "Red", look: look("#a8322c", 1, 1.1, -0.4, 0.4) },
  { id: "blue", label: "Blue", look: look("#3f78b0", 1.1, 1.1, -0.6, 0.8) },
  { id: "dead", label: "Dead", look: look("#6f675a", 0.7, 0.45, 0.8, 0) },
];

/** The edit that gives the grass a look: everywhere, or along a stroke of the brush. Null takes it off. */
export const grassEdit = (look: GrassLook | null, points: [number, number][] = [], radius = 6) => ({
  type: "set_grass", look: look && { ...look, color: look.color ?? "own", flower_color: look.flower_color ?? "own" }, points, radius,
});

export const sameGrass = (a: GrassLook, b: GrassLook) => (Object.keys(OWN_GRASS) as (keyof GrassLook)[]).every((key) => a[key] === b[key]);

/** The grass of a world with one more stroke, or with another look everywhere: what the backend will answer. */
export function withGrass(grass: Grass | null | undefined, next: GrassLook | null, points: [number, number][] = [], radius = 0): Grass {
  const whole = grass?.look ?? null, strokes = grass?.strokes ?? [];
  if (!points.length) return { look: next, strokes };
  return { look: whole, strokes: [...strokes, { look: next, radius, points }] };
}

/** A small drawing of a look, for its button. */
export function grassPicture({ color, height, thickness, dryness, flowers }: GrassLook, shown = "#6d8f45"): string {
  const main = color ?? shown, dice = (seed: number) => { const value = Math.sin(seed * 127.1) * 43758.5; return value - Math.floor(value); };
  const shade = (hex: string, by: number, straw = 0) => `rgb(${[1, 3, 5].map((at, i) => Math.round(Math.min(255, (parseInt(hex.slice(at, at + 2), 16) * (1 - straw) + [205, 178, 112][i] * straw) * by))).join()})`;
  const count = Math.round(16 + 34 * thickness), tall = Math.min(60, 14 + 22 * height), parts: string[] = [];
  for (let i = 0; i < count; i++) {
    const near = i / count, x = dice(i + 1) * 100, foot = 52 + near * 30, up = tall * (0.7 + dice(i + 50) * 0.5) * (0.6 + near * 0.5), lean = (dice(i + 90) - 0.5) * up * 0.7, wide = 1.4 + near * 1.6;
    const straw = dice(i + 130) < Math.max(0.04, dryness * 0.8) ? 0.75 : 0;
    parts.push(`<path d="M${(x - wide).toFixed(1)} ${foot.toFixed(1)}Q${(x + lean * 0.2).toFixed(1)} ${(foot - up * 0.6).toFixed(1)} ${(x + lean).toFixed(1)} ${(foot - up).toFixed(1)}Q${(x + lean * 0.2 + wide).toFixed(1)} ${(foot - up * 0.5).toFixed(1)} ${(x + wide).toFixed(1)} ${foot.toFixed(1)}Z" fill="${shade(main, 0.7 + near * 0.35 + dice(i + 170) * 0.2, straw)}"/>`);
  }
  for (let i = 0; i < Math.round(flowers * 5); i++) {
    parts.push(`<circle cx="${(dice(i + 210) * 96 + 2).toFixed(1)}" cy="${(dice(i + 250) * 34 + 22).toFixed(1)}" r="2.6" fill="${["#fffdf5", "#ffd23c", "#e8412f", "#8f86ee"][i % 4]}"/>`);
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 75"><rect width="100" height="75" fill="#bcd3e2"/><rect y="42" width="100" height="33" fill="${shade(main, 0.55, Math.max(0, dryness) * 0.4)}"/>${parts.join("")}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
