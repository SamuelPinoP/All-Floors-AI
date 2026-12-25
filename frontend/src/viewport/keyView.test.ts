import { describe, expect, it } from "vitest";
import { keyView, orbited, type Point } from "./keyView";

const camera: Point = [0, 30, 40], target: Point = [0, 0, 0];
const far = (view: [Point, Point] | null) => Math.hypot(...view![0].map((value, i) => value - view![1][i]));

describe("looking around with the keyboard", () => {
  it("turns around the same point at the same distance", () => {
    for (const key of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]) {
      const view = keyView(camera, target, key, false);
      expect(view![1]).toEqual(target);
      expect(far(view)).toBeCloseTo(50);
    }
    expect(keyView(camera, target, "ArrowRight", false)![0][0]).toBeGreaterThan(0);
    expect(keyView(camera, target, "ArrowUp", false)![0][1]).toBeGreaterThan(30);
  });

  it("turns by any angle, as far as the keys go", () => {
    const side = orbited(camera, target, Math.PI / 2, 0);
    [40, 30, 0].forEach((value, i) => expect(side[i]).toBeCloseTo(value));
    expect(orbited(camera, target, 0, 9)[1]).toBeGreaterThan(49);
    expect(orbited(camera, target, 0, -9)[1]).toBeGreaterThan(0);
  });

  it("never goes under the ground or over the top", () => {
    let low = camera, high = camera;
    for (let i = 0; i < 40; i++) {
      low = keyView(low, target, "ArrowDown", false)![0];
      high = keyView(high, target, "ArrowUp", false)![0];
    }
    expect(low[1]).toBeGreaterThan(0);
    expect(high[2]).toBeGreaterThan(0);
  });

  it("moves along the ground with Shift", () => {
    const [from, to] = keyView(camera, target, "ArrowUp", true)!;
    expect(to[2]).toBeLessThan(0);
    expect(from[1]).toBe(30);
    expect(keyView(camera, target, "ArrowRight", true)![1][0]).toBeGreaterThan(0);
  });

  it("comes closer, goes away, and leaves other keys alone", () => {
    expect(far(keyView(camera, target, "+", false))).toBeLessThan(50);
    expect(far(keyView(camera, target, "-", false))).toBeGreaterThan(50);
    expect(keyView(camera, target, "a", false)).toBeNull();
  });
});
