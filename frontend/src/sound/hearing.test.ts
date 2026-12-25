import { describe, expect, it } from "vitest";
import type { Preview, SceneObject } from "../types";
import { Hearing, stuffOf, underfoot, type Ear } from "./hearing";

const N = 21, SIZE = 400;
/** Flat land with a hill in the east, a river along x = 0 and a lake in the south-west. */
function world(change: Partial<Preview> = {}): Preview {
  const heights = Array.from({ length: N * N }, (_, i) => ((i % N) > 15 ? 40 : Math.floor(i / N) > 13 && i % N < 6 ? -3 : 0));
  return {
    terrain: { size_m: SIZE, resolution: N, heights, water_level_m: -50, relief_m: 40, preset: "hills", seed: 1 },
    water: { visible: true, level_m: -1, kind: "lake", coverage: 0.1, bodies: [{ kind: "lake", level_m: -1, center: [-150, 150], radius_m: 45 }] },
    rivers: [{ id: "river-1", label: "River", width_m: 6, points: [[0, 0, -200], [0, 0, 60]] }],
    objects: Array.from({ length: 14 }, (_, i) => ({ id: `t${i}`, kind: "tree", position: [40 + i, 0, -100], size: [4, 8, 4], rotation_y: 0 })),
    ...change,
  } as unknown as Preview;
}
const ear = (change: Partial<Ear> = {}): Ear => ({ x: 40, z: -100, yaw: 0, hour: 12, wind: 0.35, rain: 0, ...change });

describe("what is heard in a world", () => {
  const here = new Hearing(world());

  it("a river is loud beside it and gone far away", () => {
    const near = here.at(ear({ x: 5 })).stream.volume, further = here.at(ear({ x: 30 })).stream.volume;
    expect(near).toBeGreaterThan(0.6);
    expect(further).toBeLessThan(near / 2);
    expect(here.at(ear({ x: 180 })).stream.volume).toBe(0);
  });

  it("comes from the side it's on, whichever way the player looks", () => {
    expect(here.at(ear({ x: 12 })).stream.side).toBeLessThan(-0.5);
    expect(here.at(ear({ x: -12 })).stream.side).toBeGreaterThan(0.5);
    expect(here.at(ear({ x: 12, yaw: Math.PI })).stream.side).toBeGreaterThan(0.5);
    expect(Math.abs(here.at(ear({ x: 12, yaw: Math.PI / 2 })).stream.side)).toBeLessThan(0.3);
  });

  it("a lake laps at its shore, and hidden water is silent", () => {
    expect(here.at(ear({ x: -120, z: 120 })).shore.volume).toBeGreaterThan(0.2);
    expect(new Hearing(world({ hidden_water_ids: ["river-1"] })).at(ear({ x: 5 })).stream.volume).toBe(0);
    expect(new Hearing(world({ water: { visible: false, level_m: -1, kind: "none", coverage: 0 } })).at(ear({ x: -150, z: 150 })).shore.volume).toBe(0);
  });

  it("birds sing by day and crickets chirp at night, both where plants grow", () => {
    const day = here.at(ear()), night = here.at(ear({ hour: 23.5 })), bare = here.at(ear({ x: -190, z: 0 }));
    expect(day.birds).toBeGreaterThan(5);
    expect(day.crickets.volume).toBe(0);
    expect(night.birds).toBe(0);
    expect(night.crickets.volume).toBeGreaterThan(0.3);
    expect(bare.birds).toBe(0);
  });

  it("rain is heard and hushes the birds", () => {
    const wet = here.at(ear({ rain: 1 }));
    expect(wet.rain.volume).toBe(1);
    expect(wet.birds).toBe(0);
  });

  it("wind grows with the weather and with height", () => {
    const calm = here.at(ear({ x: 100, wind: 0.1 })).wind.volume, storm = here.at(ear({ x: 100, wind: 1 })).wind.volume, hill = here.at(ear({ x: 190, wind: 0.1 })).wind.volume;
    expect(storm).toBeGreaterThan(calm * 2);
    expect(hill).toBeGreaterThan(calm);
  });
});

describe("leaves", () => {
  it("rustle beside trees, more in a stronger wind, and not in the open", () => {
    const here = new Hearing(world()), rustle = (change: Partial<Ear>) => here.at(ear(change)).leaves.volume;
    expect(rustle({ wind: 0.1 })).toBeGreaterThan(0.1);
    expect(rustle({ wind: 0.8 })).toBeGreaterThan(rustle({ wind: 0.1 }) * 2);
    expect(rustle({ x: -190, z: 0 })).toBe(0);
  });
});

describe("what a foot comes down on", () => {
  const land = world(), cover = { grass: new Uint8Array(N * N).fill(90), sand: new Uint8Array(N * N), rock: new Uint8Array(N * N), snow: null };
  cover.sand[0] = 200;
  cover.rock[N - 1] = 220;
  const step = (x: number, z: number, on: Partial<SceneObject> | null = null, street = false) => underfoot(land, cover, { x, z }, on as SceneObject | null, street);

  it("goes by the ground, the water and what is stood on", () => {
    expect(step(100, 0)).toBe("grass");
    expect(step(-200, -200)).toBe("sand");
    expect(step(200, -200)).toBe("stone");
    expect(step(0, 0)).toBe("water");
    expect(step(100, 0, null, true)).toBe("stone");
    expect(underfoot(land, cover, { x: 100, z: 0 }, null, true, true)).toBe("snow");
    expect(underfoot(land, cover, { x: 0, z: 0 }, null, false, true)).toBe("water");
    expect(step(0, 0, { kind: "prop", label: "Bridge" })).toBe("wood");
    expect(step(0, 0, { kind: "prop", label: "Stone bridge" })).toBe("stone");
    expect(step(0, 0, { kind: "building", label: "Cottage", size: [2, 1, 2], color: "#ffffff" })).toBe("stone");
    // Homes have floors of wood.
    expect(step(0, 0, { kind: "building", label: "Cottage", size: [10, 5, 8], color: "#ffffff" })).toBe("wood");
  });
});

describe("what things are made of", () => {
  it("is heard when they fall", () => {
    const thing = (label: string, kind = "prop") => stuffOf({ kind, label } as SceneObject);
    expect(["Loose crate", "Barrel", "Bench"].map((label) => thing(label))).toEqual(["wood", "wood", "wood"]);
    expect(["Boulder", "Stone block", "Garden statue"].map((label) => thing(label))).toEqual(["stone", "stone", "stone"]);
    expect([thing("Ball"), thing("Hay bale"), thing("Oak", "tree")]).toEqual(["soft", "soft", "soft"]);
    expect([thing("Sedan", "vehicle"), thing("Litter bin"), thing("Fire hydrant")]).toEqual(["metal", "metal", "metal"]);
  });
});
