import { describe, expect, it } from "vitest";
import type { AtmosphereSettings, AtmosphereTrack } from "../types";
import { interpolateAtmosphere, resolvedLighting, sampleAtmosphere, solarElevation } from "./atmosphere";

const a: AtmosphereSettings = {
  hour: 6, azimuth: 350, elevation: null, sun_intensity: 2, sky_intensity: 1, exposure: 1,
  fog: 0.2, rain: 0, snow: 0, cloud: 0.3, sky_top: "#102030", horizon: "#405060", fog_color: "#607080",
  sun_color: "#ffffff", wind: { direction: 350, strength: 0.2, speed: 1, time: 0 },
};
describe("atmosphere tracks", () => {
  it("interpolates time, colors, wind and the shortest angular path", () => {
    const b = { ...a, hour: 18, azimuth: 10, rain: 1, sky_top: "#304050",
      wind: { ...a.wind, direction: 10, strength: 1 } };
    const mid = interpolateAtmosphere(a, b, 0.5);
    expect(mid.hour).toBe(12);
    expect(mid.azimuth % 360).toBe(0);
    expect(mid.wind.direction % 360).toBe(0);
    expect(mid.sky_top).toBe("#203040");
    expect(mid.rain).toBe(0.5);
    const track: AtmosphereTrack = { settings: a, keyframes: [{ time: 0, settings: a }, { time: 1, settings: b }],
      duration: 60, cursor: 0.5, playing: false };
    expect(sampleAtmosphere(track, 0.5)).toEqual(mid);
  });
  it("resolves solar elevation and weather into lighting", () => {
    expect(solarElevation(12)).toBeCloseTo(65);
    const base = { direction: [1, 1, 1], neon: false } as Parameters<typeof resolvedLighting>[0];
    const lighting = resolvedLighting(base, { ...a, hour: 12, rain: 0.8 });
    expect(lighting.rain).toBe(true);
    expect(lighting.direction[1]).toBeGreaterThan(0.8);
  });
});
