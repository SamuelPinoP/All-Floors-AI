import type { AtmosphereSettings } from "../types";
import { isStockColour, solarElevation } from "./atmosphere";

export type RGB = [number, number, number];
export type Direction = [number, number, number];

/** Everything the sky, the lights and the haze need for one moment. Colours are linear. */
export interface SkyState {
  zenith: RGB;
  horizon: RGB;
  /** The warm light that hangs around a low sun. */
  glow: RGB;
  haze: RGB;
  sunDirection: Direction;
  moonDirection: Direction;
  /** The sun by day and the moon by night. */
  lightDirection: Direction;
  light: RGB;
  lightIntensity: number;
  skyIntensity: number;
  exposure: number;
  /** 0 by day, 1 when it is dark enough for stars. */
  night: number;
  /** 0 in full daylight, 1 when lamps and windows should shine. */
  lamps: number;
  cloud: number;
  rain: number;
  /** Share of a view that haze hides in one metre at ground level. */
  hazeDensity: number;
}

const linear = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
export function rgb(hex: string, scale = 1): RGB {
  return [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16) / 255) * scale) as RGB;
}
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const mixRgb = (a: RGB, b: RGB, t: number): RGB => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
export const smooth = (low: number, high: number, value: number) => {
  const t = Math.max(0, Math.min(1, (value - low) / (high - low)));
  return t * t * (3 - 2 * t);
};
export const luminance = (c: RGB) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

interface Hour { at: number; zenith: RGB; horizon: RGB; glow: RGB; light: RGB; sun: number; sky: number; exposure: number }

// The look of a clear sky at each height of the sun, in degrees above the horizon.
const HOURS: Hour[] = [
  { at: -14, zenith: rgb("#171f42", 0.62), horizon: rgb("#3b4566", 0.62), glow: rgb("#2c3c60", 0.3), light: rgb("#a9c0ff"), sun: 1.15, sky: 2.5, exposure: 1.75 },
  { at: -6, zenith: rgb("#26397a", 0.8), horizon: rgb("#8a6c98", 0.9), glow: rgb("#e0785a", 0.9), light: rgb("#a8b4ee"), sun: 0.8, sky: 2.0, exposure: 1.6 },
  { at: 0, zenith: rgb("#3f5fa4", 0.85), horizon: rgb("#f0a27c", 1.0), glow: rgb("#ff7632", 1.7), light: rgb("#ff9f66"), sun: 2.05, sky: 1.65, exposure: 1.35 },
  { at: 11, zenith: rgb("#4676ba", 0.9), horizon: rgb("#f6c398", 1.0), glow: rgb("#ff9a48", 1.6), light: rgb("#ffc895"), sun: 4.2, sky: 1.5, exposure: 1.15 },
  { at: 30, zenith: rgb("#2466c6", 0.95), horizon: rgb("#b9daf2", 1.0), glow: rgb("#ffe9c4", 0.8), light: rgb("#ffecd0"), sun: 4.7, sky: 1.4, exposure: 0.98 },
  { at: 60, zenith: rgb("#1c5cc2", 0.95), horizon: rgb("#b4d8f4", 1.0), glow: rgb("#fff6e2", 0.5), light: rgb("#fff6e8"), sun: 4.9, sky: 1.4, exposure: 0.92 },
];

const direction = (elevation: number, azimuth: number): Direction => {
  const e = elevation * Math.PI / 180, a = azimuth * Math.PI / 180;
  return [Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a)];
};

export function skyState(settings: AtmosphereSettings, worldSize: number): SkyState {
  const elevation = settings.elevation ?? solarElevation(settings.hour);
  const azimuth = settings.azimuth + (settings.hour - 12) * 15;
  let index = HOURS.findIndex((hour) => hour.at > elevation);
  if (index < 0) index = HOURS.length - 1;
  const b = HOURS[Math.max(1, index)], a = HOURS[Math.max(1, index) - 1];
  const t = smooth(a.at, b.at, elevation);
  let zenith = mixRgb(a.zenith, b.zenith, t), horizon = mixRgb(a.horizon, b.horizon, t);
  let glow = mixRgb(a.glow, b.glow, t), light = mixRgb(a.light, b.light, t);
  // Mornings are a little pinker than evenings.
  if (settings.hour < 12) glow = [glow[0], glow[1] * 1.04, glow[2] * (1 + 0.7 * smooth(16, 2, elevation))];
  const chosen = (hex: string, computed: RGB, share: number): RGB => {
    if (isStockColour(hex)) return computed;
    const wanted = rgb(hex), scale = luminance(computed) / Math.max(0.02, luminance(wanted));
    return mixRgb(computed, wanted.map((v) => v * mix(1, scale, 0.6)) as RGB, share);
  };
  zenith = chosen(settings.sky_top, zenith, 0.85);
  horizon = chosen(settings.horizon, horizon, 0.85);
  light = chosen(settings.sun_color, light, 0.85);

  const grey = smooth(0.45, 0.95, Math.max(settings.cloud, settings.rain * 1.1, settings.snow * 0.95));
  const overcast = mix(luminance(zenith), luminance(horizon), 0.55);
  zenith = mixRgb(zenith, [overcast * 0.62, overcast * 0.69, overcast * 0.78], grey * 0.88);
  horizon = mixRgb(horizon, [overcast * 0.98, overcast * 1.03, overcast * 1.08], grey * 0.8);
  glow = mixRgb(glow, [0, 0, 0], grey * 0.85);
  light = mixRgb(light, [0.86, 0.92, 1], grey * 0.7);
  // Low sun warms the haze in front of it; the rest of the horizon stays cool.
  let haze = mixRgb(horizon, zenith, mix(0.45, 0.2, smooth(6, 28, elevation)));
  haze = chosen(settings.fog_color, haze, 0.6);

  const sunDirection = direction(elevation, azimuth);
  const moonDirection = direction(Math.max(32, Math.min(62, -elevation)), azimuth + 155);
  const night = smooth(-3, -11, elevation);
    // The sun hands over to the moon 3 degrees below the horizon, when the light comes from the sky alone.
  const handover = smooth(0, 6, Math.abs(elevation + 3));
  return {
    zenith, horizon, glow, haze, sunDirection, moonDirection,
    lightDirection: elevation < -3 ? moonDirection : direction(Math.max(2.5, elevation), azimuth),
    light, lightIntensity: mix(a.sun, b.sun, t) * (settings.sun_intensity / 2.8) * (1 - grey * 0.72) * (0.06 + 0.94 * handover),
    skyIntensity: mix(a.sky, b.sky, t) * (settings.sky_intensity / 0.85) * (1 + grey * 0.25),
    exposure: mix(a.exposure, b.exposure, t) * settings.exposure,
    night, lamps: Math.max(smooth(9, -5, elevation), grey * 0.35), cloud: settings.cloud, rain: settings.rain,
    hazeDensity: (0.13 + 0.25 * settings.fog + 6.5 * settings.fog ** 2.6 + settings.rain * 0.5 + settings.snow * 0.9) / Math.max(200, worldSize),
  };
}

/** The clear sky's colour in one direction, without clouds, sun disc or stars. skyDome.ts draws the same. */
export function skyColour(state: SkyState, ray: Direction): RGB {
  const up = Math.max(0, ray[1]);
  const toSun = ray[0] * state.sunDirection[0] + ray[1] * state.sunDirection[1] + ray[2] * state.sunDirection[2];
  const flat = Math.hypot(ray[0], ray[2]) * Math.hypot(state.sunDirection[0], state.sunDirection[2]) || 1;
  const side = (ray[0] * state.sunDirection[0] + ray[2] * state.sunDirection[2]) / flat * 0.5 + 0.5;
  const base = mixRgb(state.horizon, state.zenith, 1 - Math.exp(-up * 3.6));
  const band = Math.exp(-up * 4.5) * side ** 2 * 0.6 + Math.max(0, toSun) ** 10 * 0.35;
  return [base[0] + state.glow[0] * band, base[1] + state.glow[1] * band, base[2] + state.glow[2] * band];
}
