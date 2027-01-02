import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { AtmosphereSettings, Preview } from "../types";
import { Air, mistField, mistiness } from "./air";
import { skyState } from "./skyModel";

const clear = { fog: 0.2, rain: 0, cloud: 0.2 };
const world = (preset = "valley", sea: number | null = null) => ({
  terrain: { size_m: 800, preset, water_level_m: sea ?? -50 }, water: { visible: sea !== null, kind: "sea", level_m: sea ?? -50 }, rivers: [], lighting: { neon: false },
}) as unknown as Preview;
/** A valley along x, 90 metres deep. */
const valley = (_: number, z: number) => Math.min(90, Math.abs(z) * 0.4);

describe("mist", () => {
  it("comes at dawn and after rain, and is gone on a dry afternoon", () => {
    const at = (hour: number, more = {}) => mistiness({ hour, ...clear, ...more });
    expect(at(6.5)).toBeGreaterThan(0.8);
    expect(at(14)).toBeLessThan(0.2);
    expect(at(14, { rain: 1 })).toBeGreaterThan(at(14) + 0.4);
    expect(at(23)).toBeGreaterThan(at(14));
    for (let hour = 0; hour < 24; hour += 0.25) expect(Math.abs(at(hour + 0.25) - at(hour))).toBeLessThan(0.2);
  });

  it("lies in the valley and not on the ridge", () => {
    const { level, amount, size } = mistField(world(), valley), side = Math.sqrt(level.length);
    const at = (x: number, z: number) => Math.floor((z / size + 0.5) * side) * side + Math.floor((x / size + 0.5) * side);
    expect(amount[at(0, 0)]).toBeGreaterThan(amount[at(0, 500)] * 3);
    expect(level[at(0, 0)]).toBeLessThan(15);
    // Its top follows the low ground, so halfway up a slope you stand above it.
    expect(valley(0, 120) - level[at(0, 120)]).toBeGreaterThan(8);
  });

  it("gathers over water, and hardly at all in a desert", () => {
    const lake = mistField(world("lake", 5), (x) => x < 0 ? 0 : 6), dry = mistField(world("canyon"), valley), damp = mistField(world(), valley);
    const row = lake.level.length / 2;
    expect(lake.amount[row + 20]).toBeGreaterThan(lake.amount[row + 80] * 3);
    expect(lake.level[row + 20]).toBeCloseTo(5, 0);
    expect(Math.max(...dry.amount)).toBeLessThan(Math.max(...damp.amount) * 0.2);
  });
});

describe("beams of light", () => {
  const air = new Air(new THREE.PerspectiveCamera(), { sun: [0, 1, 2].map(() => new THREE.DirectionalLight()), lamps: new THREE.SpotLight() }, 16);
  const { uniforms, fragmentShader, defines } = (air as unknown as { march: THREE.ShaderMaterial }).march;
  const at = (hour: number, more: Partial<AtmosphereSettings> = {}, sunk = false) => {
    const settings = { hour, azimuth: 200, elevation: null, sun_intensity: 2.8, sky_intensity: 0.85, exposure: 1, snow: 0, ...clear,
      sky_top: "#3b82c4", horizon: "#c7dcea", fog_color: "#b7c9d3", sun_color: "#fff1d6", ...more } as AtmosphereSettings, state = skyState(settings, 800);
    air.apply(state, settings, sunk);
    return uniforms.beam.value * uniforms.sunLight.value.g;
  };

  it("have the most body in the misty air of a morning, and little under clouds", () => {
    expect(at(7)).toBeGreaterThan(at(13) * 2);
    expect(at(13)).toBeGreaterThan(0);
    expect(at(7, { cloud: 1 })).toBeLessThan(at(7) * 0.5);
    expect(at(0)).toBeLessThan(at(7) * 0.2);
  });

  it("stay out of the water, where the air steps have nothing to light", () => {
    expect(at(7, {}, true)).toBe(0);
  });

  it("ask every shadow map, so they move with the leaves that the maps are drawn from", () => {
    expect(defines?.BEAMS).toBe(12);
    for (const layer of [0, 1, 2]) expect(fragmentShader).toContain(`texture(shadow${layer}`);
    expect(fragmentShader.split("sunlit(p)").length - 1).toBe(2);
  });
});
