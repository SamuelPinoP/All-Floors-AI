import { DataUtils, EquirectangularReflectionMapping, HalfFloatType } from "three";
import { describe, expect, it } from "vitest";
import type { Preview } from "../types";
import { createReflectionSky } from "./skyEnvironment";

const lighting: Preview["lighting"] = {
  sky_top: "#527aaa", sky_horizon: "#e6a87f", fog_color: "#c5a493", sun: "#fff0cc",
  sun_intensity: 1, ambient: "#a1b2c3", ambient_intensity: 1, direction: [1, 1, 0],
  exposure: 1, time_of_day: "dusk", weather: "clear", fog_density: 0.1, neon: false, rain: false,
};

describe("procedural reflection sky", () => {
  it("creates a linear HDR environment with distinct sky and ground", () => {
    const texture = createReflectionSky(lighting);
    expect(texture.mapping).toBe(EquirectangularReflectionMapping);
    expect(texture.type).toBe(HalfFloatType);
    const pixels = texture.image.data as Uint16Array;
    expect(pixels.length).toBe(256 * 128 * 4);
    expect(DataUtils.fromHalfFloat(pixels[0])).not.toBe(DataUtils.fromHalfFloat(pixels[pixels.length - 4]));
    expect(Array.from(pixels).some((value) => DataUtils.fromHalfFloat(value) > 1)).toBe(true);
    texture.dispose();
  });
  it("changes reflections with the lighting", () => {
    const day = createReflectionSky(lighting);
    const night = createReflectionSky({ ...lighting, time_of_day: "night", sky_top: "#10162d" });
    expect(day.image.data).not.toEqual(night.image.data);
    day.dispose();
    night.dispose();
  });
});
