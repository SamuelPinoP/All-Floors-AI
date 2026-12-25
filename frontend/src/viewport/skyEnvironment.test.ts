import { DataUtils, EquirectangularReflectionMapping, HalfFloatType } from "three";
import { describe, expect, it } from "vitest";
import type { AtmosphereSettings, Preview } from "../types";
import { atmosphereFromLighting, interpolateAtmosphere } from "./atmosphere";
import { createReflectionSky } from "./skyEnvironment";
import { luminance, skyColour, skyState } from "./skyModel";

const lighting = (time_of_day: string, weather = "clear") => ({
  time_of_day, weather, rain: weather === "rain", fog_density: 0.2, direction: [0.8, 0.22, 0.25],
}) as Preview["lighting"];
const at = (time_of_day: string, weather = "clear", change: Partial<AtmosphereSettings> = {}) =>
  skyState({ ...atmosphereFromLighting(lighting(time_of_day, weather)), ...change }, 800);

describe("sky model", () => {
  it("keeps the generated scene's sun in the direction the planner chose", () => {
    const { sunDirection } = at("dusk");
    expect(Math.atan2(sunDirection[2], sunDirection[0])).toBeCloseTo(Math.atan2(0.25, 0.8));
    expect(sunDirection[1]).toBeGreaterThan(0.1);
  });

  it("has a usable light at every hour and never jumps between two minutes", () => {
    let last = at("day", "clear", { hour: 0 });
    for (let minute = 2; minute <= 24 * 60; minute += 2) {
      const next = at("day", "clear", { hour: minute / 60 });
      expect(next.lightDirection[1]).toBeGreaterThan(0.03);
      expect(next.lightIntensity).toBeGreaterThan(0.05);
      expect(Math.abs(luminance(next.horizon) - luminance(last.horizon))).toBeLessThan(0.05);
      expect(Math.abs(next.lightIntensity - last.lightIntensity)).toBeLessThan(0.3);
      last = next;
    }
  });

  it("warms the sky beside a low sun and greys it under cloud", () => {
    const dusk = at("dusk"), toSun = skyColour(dusk, dusk.sunDirection);
    const away = skyColour(dusk, [-dusk.sunDirection[0], dusk.sunDirection[1], -dusk.sunDirection[2]]);
    expect(toSun[0] / toSun[2]).toBeGreaterThan(away[0] / away[2]);
    const spread = (c: number[]) => (Math.max(...c) - Math.min(...c)) / Math.max(...c);
    expect(spread(at("day", "rain").zenith)).toBeLessThan(spread(at("day").zenith));
    expect(at("day", "rain").lightIntensity).toBeLessThan(at("day").lightIntensity);
  });

  it("follows a colour someone picked, and only then", () => {
    const plain = at("day"), red = at("day", "clear", { sky_top: "#c03020" });
    expect(red.zenith[0] / red.zenith[2]).toBeGreaterThan(2 * plain.zenith[0] / plain.zenith[2]);
    const a = atmosphereFromLighting(lighting("day")), b = { ...a, hour: 18, sky_top: "#2e2c4f" };
    expect(interpolateAtmosphere(a, b, 0.5).sky_top).toBe(a.sky_top);
  });
});

describe("procedural reflection sky", () => {
  it("creates a linear HDR environment with distinct sky and ground", () => {
    const texture = createReflectionSky(at("dusk"));
    expect(texture.mapping).toBe(EquirectangularReflectionMapping);
    expect(texture.type).toBe(HalfFloatType);
    const pixels = texture.image.data as Uint16Array;
    expect(pixels.length).toBe(128 * 64 * 4);
    expect(DataUtils.fromHalfFloat(pixels[2])).toBeLessThan(DataUtils.fromHalfFloat(pixels[pixels.length - 2]));
    texture.dispose();
  });
  it("changes reflections with the lighting", () => {
    const day = createReflectionSky(at("day")), night = createReflectionSky(at("night"));
    expect(day.image.data).not.toEqual(night.image.data);
    day.dispose();
    night.dispose();
  });
});
