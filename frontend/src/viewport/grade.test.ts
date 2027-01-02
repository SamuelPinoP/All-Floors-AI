import { describe, expect, it } from "vitest";
import type { AtmosphereSettings } from "../types";
import { GradePass, gradeOf, sunShare, type Grade } from "./grade";
import { skyState } from "./skyModel";

const settings = (hour: number, more: Partial<AtmosphereSettings> = {}) => ({
  hour, azimuth: 200, elevation: null, sun_intensity: 2.8, sky_intensity: 0.85, exposure: 1, fog: 0.2, rain: 0, snow: 0, cloud: 0.2,
  sky_top: "#3b82c4", horizon: "#c7dcea", fog_color: "#b7c9d3", sun_color: "#fff1d6", ...more,
}) as AtmosphereSettings;
const at = (hour: number, more = {}) => gradeOf(skyState(settings(hour, more), 800), hour);
const numbers = ({ black, shade, bright, contrast, colour }: Grade) => [...black, ...shade, ...bright, contrast, colour];
const apart = (a: Grade, b: Grade) => Math.max(...numbers(a).map((value, i) => Math.abs(value - numbers(b)[i])));

/** What the shader does to one brightness of grey, channel by channel. */
function graded(value: number, { black, shade, bright, contrast, colour }: Grade) {
  const t = Math.max(0, Math.min(1, (value - 0.12) / 0.66)), s = t * t * (3 - 2 * t);
  let seen = shade.map((dark, i) => value * (dark + (bright[i] - dark) * s));
  const grey = 0.2126 * seen[0] + 0.7152 * seen[1] + 0.0722 * seen[2], most = Math.max(...seen), strong = most ? (most - Math.min(...seen)) / most : 0;
  seen = seen.map((one) => grey + (one - grey) * (1 + (colour - 1) * (colour > 1 ? 1.4 - strong : 1)));
  return seen.map((one, i) => {
    const whole = Math.max(0, Math.min(1, one)), bent = Math.max(0, one) + (contrast - 1) * 4 * whole * (1 - whole) * (whole - 0.45), up = black[i] + bent * (1 - black[i]);
    return up > 0.86 ? 0.86 + 0.13 * (1 - Math.exp(-(up - 0.86) / 0.13)) : up;
  });
}

describe("the colours of an hour", () => {
  it("gives dawn, noon, sunset, clouds and the night a look each", () => {
    const looks = [at(6.8), at(12.5), at(18.2), at(12.5, { cloud: 1 }), at(0)];
    looks.forEach((one, i) => looks.slice(i + 1).forEach((other) => expect(apart(one, other)).toBeGreaterThan(0.03)));
    const [dawn, noon, sunset, cloudy] = looks;
    // Warm where the sun is and cool where it isn't, most of all in the evening.
    for (const { shade, bright } of [dawn, noon, sunset]) { expect(bright[0]).toBeGreaterThan(bright[2]); expect(shade[2]).toBeGreaterThan(shade[0]); }
    expect(sunset.bright[0] - sunset.bright[2]).toBeGreaterThan(noon.bright[0] - noon.bright[2]);
    expect(cloudy.colour).toBeLessThan(1);
    expect(cloudy.contrast).toBeLessThan(noon.contrast);
  });

  it("goes from one to the next without a jump, all day and while clouds draw in", () => {
    for (let hour = 0; hour < 24; hour += 0.1) expect(apart(at(hour), at(hour + 0.1)), `${hour}`).toBeLessThan(0.045);
    for (let cloud = 0; cloud < 1; cloud += 0.02) expect(apart(at(14, { cloud }), at(14, { cloud: cloud + 0.02 }))).toBeLessThan(0.02);
  });

  it("crushes no black and blows out no white: what was brighter stays brighter, and there is room at both ends", () => {
    for (const look of [at(6.8), at(9), at(12.5), at(18.2), at(12.5, { cloud: 1 }), at(0)]) {
      let before = graded(0, look);
      expect(Math.min(...before)).toBeGreaterThan(0.003);
      for (let value = 1 / 64; value <= 1; value += 1 / 64) {
        const now = graded(value, look);
        now.forEach((one, i) => expect(one).toBeGreaterThan(before[i]));
        before = now;
      }
      expect(Math.max(...before)).toBeLessThan(0.995);
      expect(Math.min(...before)).toBeGreaterThan(0.8);
    }
  });

  it("is told to the last step, which still turns light into what a screen shows", () => {
    const pass = new GradePass() as unknown as { uniforms: Record<string, { value: number }>; material: { fragmentShader: string }; set(grade: Grade): void };
    pass.set(at(18.2));
    expect(pass.uniforms.gradeContrast.value).toBe(at(18.2).contrast);
    const code = pass.material.fragmentShader;
    expect(code.indexOf("graded( gl_FragColor.rgb )")).toBeGreaterThan(code.indexOf("ACESFilmicToneMapping( gl_FragColor.rgb )"));
    expect(code.indexOf("graded( gl_FragColor.rgb )")).toBeLessThan(code.indexOf("sRGBTransferOETF( gl_FragColor )"));
  });

  it("knows how much of the light is the sun's own", () => {
    const share = (hour: number, more = {}) => sunShare(skyState(settings(hour, more), 800));
    expect(share(12)).toBeGreaterThan(0.9);
    expect(share(12, { cloud: 1 })).toBeLessThan(0.5);
    expect(share(0)).toBe(0);
  });
});
