import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { edge, OUTLINES, RISES, runs, SIZES, spotIn, tread, type Field, type Outline } from "../../engine/fields";
import { PLAIN_LOOK } from "../../engine/spells";
import { stepsOf } from "./darkGlass";
import { crystalsOf } from "./spaces";
import { boundsOf, tintOf } from "./vapour";

function laid(outline: Outline, size: Partial<Field["shape"]> = {}): Field {
  const shape = { long: SIZES[outline].long[2], wide: SIZES[outline].wide[2], high: SIZES[outline].high[2], darkness: 0.7, stays: 9, blinds: true, outline, ...size };
  const field: Field = { id: 2, shape, of: "ice", x: 3, z: -4, ahead: { x: 0.6, z: -0.8 }, age: RISES + runs(shape) + 1 };
  if (outline === "path") for (let i = 0; i <= 200; i++) tread(field, { x: 3 + i * 0.1, z: -4 + Math.sin(i * 0.05) * 2 });
  return field;
}
const ground = (x: number, z: number) => x * 0.05 - z * 0.02;

describe("ice that fills a space", () => {
  it.each(OUTLINES)("grows all over it and nowhere else, and no higher than it was asked to: %s", (outline) => {
    const field = laid(outline), all = crystalsOf(field, ground);
    expect(all.length).toBeGreaterThan(20);
    expect(all.length).toBeLessThanOrEqual(260);
    for (const { at, long, wide, comes, cut } of all) {
      expect(edge(field, at.x, at.z)).toBeLessThan(0.7);
      expect(long * 0.76).toBeLessThan(field.shape.high * 1.6);
      expect(wide).toBeGreaterThan(0);
      expect(comes).toBeGreaterThanOrEqual(0);
      expect(at.y).toBeGreaterThan(ground(at.x, at.z) - 0.01);
      expect([0, 1, 2]).toContain(cut);
    }
    // Every part of it has some.
    for (const t of [0.1, 0.4, 0.7, 0.9]) {
      const { x, z } = spotIn(field, t, outline === "dome" ? 0.97 : 0);
      expect(Math.min(...all.map(({ at }) => Math.hypot(at.x - x, at.z - z))), `${outline} at ${t}`).toBeLessThan(Math.max(2.2, field.shape.wide * 0.6));
    }
  });

  it("leaves what stands on a path where it is while the path goes on", () => {
    const field = laid("path"), key = ({ at }: { at: THREE.Vector3 }) => at.toArray().map((n) => n.toFixed(3)).join(), before = crystalsOf(field, ground).map(key);
    tread(field, { x: 23.6, z: -4 });
    const after = new Set(crystalsOf(field, ground).map(key));
    expect(before.filter((one) => after.has(one)).length / before.length).toBeGreaterThan(0.9);
  });
});

describe("dark glass in every outline", () => {
  it("closes a ring without a gap, with each pane as long as its neighbours on the side where they meet", () => {
    const field = laid("ring"), steps = stepsOf(field), corner = ({ x, z, way, long, ends, wide }: ReturnType<typeof stepsOf>[number], end: 1 | -1, side: 1 | -1) => {
      const along = end * (long / 2 - ends * side * wide / 2), across = side * wide / 2;
      return new THREE.Vector2(x + way.x * along - way.z * across, z + way.z * along + way.x * across);
    };
    steps.forEach((step, i) => {
      const next = steps[(i + 1) % steps.length];
      for (const side of [1, -1] as const) expect(Math.min(...([1, -1] as const).map((end) => Math.min(corner(step, end, side).distanceTo(corner(next, 1, side)), corner(step, end, side).distanceTo(corner(next, -1, side))))), `pane ${i}`).toBeLessThan(0.02);
    });
  });

  it("widens a cone step by step, lays a wall across, and gives a path as many panes as it's long", () => {
    const cone = stepsOf(laid("cone")), wall = stepsOf(laid("wall")), path = stepsOf(laid("path"));
    expect(cone.map(({ wide }) => wide)).toEqual(cone.map(({ wide }) => wide).sort((a, b) => a - b));
    expect(wall.every(({ way }) => Math.abs(way.x * 0.6 + way.z * -0.8) < 1e-9)).toBe(true);
    expect(wall.reduce((sum, { long }) => sum + long, 0)).toBeCloseTo(12);
    expect(path.length).toBeGreaterThan(5);
    expect(path.length).toBeLessThan(13);
  });
});

describe("fire, mist and lightning that fill a space", () => {
  it.each(OUTLINES)("have a box around them that holds all of it: %s", (outline) => {
    const field = laid(outline), [least, most] = boundsOf(field, 1);
    for (const t of [0, 0.25, 0.5, 0.75, 1]) for (const side of [-1, 0, 1]) {
      const { x, z } = spotIn(field, t, side), dx = x - field.x, dz = z - field.z, across = dx * -field.ahead.z + dz * field.ahead.x, along = dx * field.ahead.x + dz * field.ahead.z;
      expect(across).toBeGreaterThan(least[0]);
      expect(across).toBeLessThan(most[0]);
      expect(along).toBeGreaterThan(least[1]);
      expect(along).toBeLessThan(most[1]);
    }
  });

  it("colours mist in what it was given, and leaves it alone otherwise", () => {
    expect(tintOf(undefined).getHex()).toBe(0xffffff);
    const green = tintOf({ ...PLAIN_LOOK, color: "#5dff8a" });
    expect(green.g).toBeGreaterThan(green.r * 2);
    expect(tintOf({ ...PLAIN_LOOK, bright: 0.5 }).r).toBeCloseTo(0.5);
  });
});
