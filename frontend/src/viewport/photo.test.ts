import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { blurSize, drift, fieldOfView, fly, lensOf, photoSize } from "./photo";

describe("photo mode's lens", () => {
  it("turns focal lengths into fields of view and back", () => {
    expect(fieldOfView(24)).toBeCloseTo(53.1, 1);
    expect(fieldOfView(200)).toBeLessThan(7);
    for (const lens of [14, 50, 135]) expect(lensOf(fieldOfView(lens))).toBeCloseTo(lens);
  });

  it("blurs more with a longer lens, a nearer focus and a wider opening, and not at all at zero", () => {
    const portrait = blurSize({ lens: 85, focus: 2, blur: 1 });
    expect(portrait).toBeGreaterThan(0.05);
    expect(blurSize({ lens: 24, focus: 2, blur: 1 })).toBeLessThan(portrait / 5);
    expect(blurSize({ lens: 85, focus: 20, blur: 1 })).toBeLessThan(portrait / 5);
    expect(blurSize({ lens: 85, focus: 2, blur: 0.3 })).toBeLessThan(portrait / 3);
    expect(blurSize({ lens: 85, focus: 2, blur: 0 })).toBe(0);
    // A focus closer than the lens can reach stays finite.
    expect(Number.isFinite(blurSize({ lens: 200, focus: 0.1, blur: 1 }))).toBe(true);
  });

  it("fits a photo of any shape into 4K", () => {
    expect(photoSize(16 / 9)).toEqual([3840, 2160]);
    expect(photoSize(21 / 9)).toEqual([3840, 1646]);
    const [width, height] = photoSize(4 / 3);
    expect(height).toBe(2160);
    expect(width).toBe(2880);
  });
});

describe("photo mode's camera", () => {
  const camera = () => { const it = new THREE.PerspectiveCamera(); it.position.set(0, 2, 0); return it; };
  it("flies where it looks, faster with Shift and high up, and stands still without keys", () => {
    const still = drift(camera(), new Set(), 0.5, 0);
    expect(still.length()).toBe(0);
    const ahead = drift(camera(), new Set(["w"]), 0.5, 0);
    expect(ahead.z).toBeLessThan(-1);
    expect(drift(camera(), new Set(["w", "shift"]), 0.5, 0).length()).toBeCloseTo(ahead.length() * 4);
    const high = camera();
    high.position.y = 60;
    expect(drift(high, new Set(["w"]), 0.5, 0).length()).toBeGreaterThan(ahead.length() * 3);
    // Both ways at once are not faster than one.
    expect(drift(camera(), new Set(["w", "d"]), 0.5, 0).length()).toBeCloseTo(ahead.length());
    expect(drift(camera(), new Set(["e"]), 0.5, 0).y).toBeGreaterThan(1);
  });

  it("keeps its height, and stays above the ground and inside the world", () => {
    const hill = (x: number) => x > 5 ? 10 : 0, it = camera();
    fly(it, new Set(), 0.5, hill, 100, 200);
    expect(it.position.toArray()).toEqual([0, 2, 0]);
    it.position.x = 20;
    fly(it, new Set(), 0.5, hill, 100, 200);
    expect(it.position.y).toBeCloseTo(10.12);
    it.position.set(500, 900, 0);
    fly(it, new Set(), 0.5, hill, 100, 200);
    expect(it.position.toArray()).toEqual([100, 200, 0]);
  });
});
