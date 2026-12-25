import type { AtmosphereSettings, AtmosphereTrack, Preview } from "../types";

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const angle = (a: number, b: number, t: number) => a + ((((b - a) % 360) + 540) % 360 - 180) * t;
export const solarElevation = (hour: number) => Math.sin((hour - 6) * Math.PI / 12) * 65;
// The colours the studio fills in by itself. They mean "follow the sun"; any other colour is a choice.
const STOCK = new Set([
  "#5d8fca", "#c7dcef", "#b9cfe6", "#fff2d8", "#2e2c4f", "#e09a6a", "#7a6474", "#ffd3ad", "#0a1830", "#24405c", "#14283c",
  "#9cc0ff", "#3b466c", "#e7a79e", "#b79aa2", "#ffd0ae", "#6f7c8c", "#2a3446", "#1a2433", "#aab6c4", "#c9a9a8", "#2b3a4d",
  "#9aa3b0", "#536779", "#9aabb6", "#8397a1", "#d5e5f2",
]);
export const isStockColour = (hex: string) => STOCK.has(hex.toLowerCase());

function mixColor(a: string, b: string, t: number) {
  const channel = (s: string, i: number) => parseInt(s.slice(i, i + 2), 16);
  return "#" + [1, 3, 5].map((i) => Math.round(mix(channel(a, i), channel(b, i), t)).toString(16).padStart(2, "0")).join("");
}
export function interpolateAtmosphere(a: AtmosphereSettings, b: AtmosphereSettings, t: number): AtmosphereSettings {
  const result = { ...a, hour: mix(a.hour, b.hour, t), azimuth: angle(a.azimuth, b.azimuth, t),
    elevation: a.elevation === null && b.elevation === null ? null :
      mix(a.elevation ?? solarElevation(a.hour), b.elevation ?? solarElevation(b.hour), t),
    wind: { direction: angle(a.wind.direction, b.wind.direction, t), strength: mix(a.wind.strength, b.wind.strength, t),
      speed: mix(a.wind.speed, b.wind.speed, t), time: mix(a.wind.time, b.wind.time, t) } };
  for (const key of ["sun_intensity", "sky_intensity", "exposure", "fog", "rain", "snow", "cloud"] as const)
    result[key] = mix(a[key], b[key], t);
  for (const key of ["sky_top", "horizon", "fog_color", "sun_color"] as const) {
    // Two stock colours both mean "follow the sun", so the blend does too.
    result[key] = isStockColour(a[key]) && isStockColour(b[key]) ? a[key] : mixColor(a[key], b[key], t);
  }
  return result;
}
export function sampleAtmosphere(track: AtmosphereTrack, cursor: number): AtmosphereSettings {
  const frames = track.keyframes;
  if (!frames.length) return track.settings;
  if (cursor <= frames[0].time) return frames[0].settings;
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1], b = frames[i];
    if (cursor <= b.time) return interpolateAtmosphere(a.settings, b.settings, (cursor - a.time) / (b.time - a.time));
  }
  return frames[frames.length - 1].settings;
}
/** The hour each time of day opens on, chosen for its light. */
export const OPENING_HOUR: Record<string, number> = { night: 0, dawn: 6.9, day: 10.2, dusk: 17.2 };

/** How much rain, snow and cloud each kind of weather has. The backend's own (services/atmosphere.py) match these. */
export const WEATHERS: Record<string, readonly [rain: number, snow: number, cloud: number]> = {
  clear: [0, 0, 0.38], overcast: [0, 0, 0.9], foggy: [0, 0, 0.9], rain: [0.8, 0, 0.9], storm: [1, 0, 1], snow: [0, 0.8, 0.85],
};

/** Settings that show a generated scene as it is, ready to edit. Stock colours follow the sun. */
export function atmosphereFromLighting(l: Preview["lighting"], wind?: AtmosphereSettings["wind"]): AtmosphereSettings {
  const hour = OPENING_HOUR[l.time_of_day] ?? OPENING_HOUR.day;
  const [rain, snow, cloud] = WEATHERS[l.weather] ?? WEATHERS.clear;
  return { hour, azimuth: Math.atan2(l.direction[2], l.direction[0]) * 180 / Math.PI - (hour - 12) * 15, elevation: null,
    sun_intensity: 2.8, sky_intensity: 0.85, exposure: 1, fog: l.fog_density,
    rain, snow, cloud, sky_top: "#5d8fca",
    horizon: "#c7dcef", fog_color: "#b9cfe6", sun_color: "#fff2d8",
    wind: wind ?? { direction: 35, strength: l.weather === "storm" ? 0.95 : 0.35, speed: 1, time: 0 } };
}
export function resolvedLighting(base: Preview["lighting"], s: AtmosphereSettings): Preview["lighting"] {
  const elevation = (s.elevation ?? solarElevation(s.hour)) * Math.PI / 180;
  const azimuth = (s.azimuth + (s.hour - 12) * 15) * Math.PI / 180;
  const day = Math.max(0, Math.min(1, (elevation * 180 / Math.PI + 8) / 16));
  const night = 1 - day * day * (3 - 2 * day);
  return { ...base, sky_top: mixColor(s.sky_top, "#101b32", night * 0.85),
    sky_horizon: mixColor(s.horizon, "#263a59", night * 0.8), fog_color: s.fog_color,
    sun: s.sun_color, sun_intensity: s.sun_intensity * (1 - night * 0.93),
    ambient_intensity: s.sky_intensity * (1 - night * 0.35), exposure: s.exposure,
    direction: [Math.cos(elevation) * Math.cos(azimuth), Math.sin(elevation), Math.cos(elevation) * Math.sin(azimuth)],
    time_of_day: s.hour < 5 || s.hour >= 20 ? "night" : s.hour < 8 ? "dawn" : s.hour >= 17 ? "dusk" : "day",
    weather: s.snow > 0.05 ? "snow" : s.rain > 0.95 ? "storm" : s.rain > 0.05 ? "rain" : s.cloud > 0.65 ? "overcast" : "clear", rain: s.rain > 0.05, fog_density: s.fog };
}
