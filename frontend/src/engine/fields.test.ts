import { describe, expect, it } from "vitest";
import { bars, covers, edge, fallen, FALLS, OUTLINES, placed, reached, RISES, runs, SIZES, spotIn, stands, tread, turnOf, within, type Field, type FieldShape, type Outline } from "./fields";

const shape: FieldShape = { long: 60, wide: 8, high: 5, darkness: 0.7, stays: 10, blinds: true };
const field = (age: number): Field => ({ id: 1, shape, x: 0, z: 0, ahead: { x: 0, z: -1 }, age });
const full = RISES + runs(shape);

describe("a field of dark glass", () => {
  it("runs ahead of the player, stands, and falls", () => {
    expect(reached(field(0))).toBe(0);
    expect(reached(field(full))).toBe(60);
    expect(stands(field(full + 9.9))).toBe(true);
    expect(stands(field(full + 10.1))).toBe(false);
    expect(fallen(field(full + 10 + FALLS))).toBe(1);
  });

  it("holds who stands between its walls, as far as it has come", () => {
    const there = field(full + 1);
    expect(within(there, 0, -30)).toBe(true);
    expect(within(there, 3.9, -30)).toBe(true);
    expect(within(there, 4.1, -30)).toBe(false);
    expect(within(there, 0, 1)).toBe(false);
    expect(within(there, 0, -61)).toBe(false);
    expect(within(field(RISES + 0.05), 0, -50)).toBe(false);
  });

  it("takes longer to run further, but never long", () => {
    expect(runs({ long: 200 })).toBeGreaterThan(runs({ long: 60 }));
    expect(runs({ long: 300 })).toBeLessThanOrEqual(1.9);
  });
});

/** One of this outline with its usual sizes that stands, half a turn away from the axes of the world. */
function laid(outline: Outline, more: Partial<Field> = {}): Field {
  const { long: [, , long], wide: [, , wide], high: [, , high] } = SIZES[outline], ahead = { x: Math.sin(0.7), z: -Math.cos(0.7) }, x = 4, z = -9;
  const trail = outline === "path" ? [0, 4, 8, 12].map((far) => ({ x: x + far, z: z + Math.sin(far) })) : undefined, whole: FieldShape = { ...shape, long, wide, high, outline };
  return { id: 3, shape: whole, x, z, ahead, trail, age: RISES + runs(whole) + 0.5, ...more };
}

describe("fields of every outline", () => {
  it.each(OUTLINES)("has all of its own places inside, and the ones beyond its sides outside: %s", (outline) => {
    const field = laid(outline);
    for (const t of [0.02, 0.3, 0.5, 0.77, 0.98]) for (const side of [-0.97, -0.4, 0, 0.6, 0.97]) {
      const { x, z, way } = spotIn(field, t, side);
      expect(edge(field, x, z)).toBeLessThan(0.02);
      expect(within(field, x, z)).toBe(true);
      expect(turnOf(field, x, z)).toBeGreaterThanOrEqual(0);
      expect(turnOf(field, x, z)).toBeLessThanOrEqual(1);
      expect(Math.hypot(way.x, way.z)).toBeCloseTo(1);
    }
    expect(edge(field, 300, 300)).toBeGreaterThan(100);
    expect(within(field, 300, 300)).toBe(false);
  });

  it.each(OUTLINES)("covers as much ground as it says: %s", (outline) => {
    const field = laid(outline);
    let inside = 0;
    for (let x = -60; x < 60; x += 0.25) for (let z = -60; z < 60; z += 0.25) if (edge(field, x, z) <= 0) inside += 0.0625;
    // A path is rounded at both of its ends, and where it turns.
    expect(inside / covers(field)).toBeGreaterThan(0.95);
    expect(inside / covers(field)).toBeLessThan(outline === "path" ? 1.25 : 1.05);
  });

  it("leaves the middle of a ring free, and fills a dome", () => {
    expect(within(laid("ring"), 4, -9)).toBe(false);
    expect(within(laid("dome"), 4, -9)).toBe(true);
  });

  it("stands by the player or where the spell is aimed, and only one that stands around a place can be there", () => {
    const you = { x: 0, z: 0 }, ahead = { x: 0, z: -1 }, goal = { x: 3, z: -20 }, at = (outline: Outline, aim?: "aim") => placed({ ...shape, wide: 2, outline, at: aim }, you, ahead, goal);
    for (const outline of ["wall", "ring", "dome"] as const) expect(at(outline, "aim")).toEqual(goal);
    expect(Math.hypot(at("ring").x, at("ring").z)).toBe(0);
    expect(at("wall").z).toBeLessThan(-4);
    for (const outline of ["line", "cone"] as const) expect(at(outline, "aim")).toEqual(at(outline));
  });

  it("follows the player, and is never longer than it can be", () => {
    const field = laid("path", { trail: undefined, x: 0, z: 0 });
    for (let i = 0; i < 900; i++) tread(field, { x: i * 0.07, z: Math.sin(i * 0.02) * 3 });
    const { trail = [] } = field, long = trail.reduce((sum, { x, z }, i) => sum + (i ? Math.hypot(x - trail[i - 1].x, z - trail[i - 1].z) : 0), 0);
    expect(long).toBeLessThanOrEqual(30.001);
    expect(long).toBeGreaterThan(28);
    expect(trail.at(-1)!.x).toBeGreaterThan(62);
    expect(within(field, trail.at(-1)!.x, trail.at(-1)!.z)).toBe(true);
    expect(within(field, 2, 0)).toBe(false);
  });

  it("holds people back where it's ice and stands as a wall, and lets whoever is caught in it out", () => {
    const ring = laid("ring", { of: "ice", x: 0, z: 0 });
    expect(bars(ring, 0, 0, 0, -4.5)).toBe(true);
    expect(bars(ring, 0, -7, 0, -5.5)).toBe(true);
    expect(bars(ring, 0, -5, 0, -3.5)).toBe(false);
    expect(bars({ ...ring, of: "fire" }, 0, 0, 0, -4.5)).toBe(false);
    expect(bars({ ...ring, age: 100 }, 0, 0, 0, -4.5)).toBe(false);
    expect(bars(laid("cone", { of: "ice", x: 0, z: 0 }), 0, 2, 0, -3)).toBe(false);
    const dome = laid("dome", { of: "ice", x: 0, z: 0 });
    expect([bars(dome, 0, 0, 0, -3), bars(dome, 0, -5, 0, -7), bars(dome, 0, -7, 0, -5)]).toEqual([false, true, true]);
  });
});
