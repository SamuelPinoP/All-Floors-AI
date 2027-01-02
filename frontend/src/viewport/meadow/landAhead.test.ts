import { describe, expect, it } from "vitest";
import { LandAhead } from "./landAhead";

const hill = (x: number, z: number) => x * 0.1 + z * 0.02;

describe("the land around somebody who walked far out", () => {
  const at = (land: LandAhead, x: number, z: number) => {
    const { x: left, y: top, z: cell, w: side } = land.map.value, i = Math.round((x - left) / cell), k = Math.round((z - top) / cell);
    return i < 0 || k < 0 || i >= side || k >= side ? null : (land.texture.image.data as Float32Array)[k * side + i];
  };

  it("costs nothing inside the world", () => {
    let asked = 0;
    const land = new LandAhead(() => asked++, 500);
    for (let x = 0; x < 360; x += 3) land.update({ x, z: 0 }, 90);
    expect(asked).toBe(0);
    expect(land.map.value.w).toBe(0);
  });

  it("is known wherever plants can grow, every step of the way, and measured a little at a time", () => {
    let asked = 0, most = 0;
    const land = new LandAhead((x, z) => { asked++; return hill(x, z); }, 500), reach = 90;
    land.update({ x: 385, z: 40 }, reach);
    for (let x = 385; x < 900; x += 0.12) {
      asked = 0;
      land.update({ x, z: 40 }, reach);
      most = Math.max(most, asked);
      if (Math.round(x * 100) % 500 > 12) continue;
      for (const [dx, dz] of [[0, 0], [reach, 0], [-reach, 0], [0, reach], [0, -reach]]) expect(at(land, x + dx, 40 + dz), `${x}`).toBeCloseTo(hill(x + dx, 40 + dz), 0);
    }
    expect(most).toBeLessThan(1000);
  });

  it("is there at once for a saved game that starts out there, and gone again after the way back", () => {
    const land = new LandAhead(hill, 500);
    land.update({ x: 1100, z: -700 }, 90);
    expect(at(land, 1180, -780)).toBeCloseTo(hill(1180, -780), 0);
    const heights = [...land.over(1110, -690, 10)];
    expect(Math.min(...heights)).toBeLessThanOrEqual(hill(1110, -690));
    expect(Math.max(...heights)).toBeGreaterThanOrEqual(hill(1120, -680));
    land.update({ x: 0, z: 0 }, 90);
    expect(land.map.value.w).toBe(0);
    expect([...land.over(0, 0, 10)]).toEqual([]);
  });
});
