import type { AtmosphereSettings, AtmosphereTrack, Preview } from "../types";

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const angle = (a: number, b: number, t: number) => a + ((((b - a) % 360) + 540) % 360 - 180) * t;
export const solarElevation = (hour: number) => Math.sin((hour - 6) * Math.PI / 12) * 65;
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
  for (const key of ["sun_intensity", "sky_intensity", "exposure", "fog", "rain", "cloud"] as const)
    result[key] = mix(a[key], b[key], t);
  for (const key of ["sky_top", "horizon", "fog_color", "sun_color"] as const) result[key] = mixColor(a[key], b[key], t);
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
export function atmosphereFromLighting(l: Preview["lighting"], wind?: AtmosphereSettings["wind"]): AtmosphereSettings {
  return { hour: l.time_of_day === "night" ? 0 : l.time_of_day === "dusk" ? 18 : l.time_of_day === "dawn" ? 6 : 12,
    azimuth: Math.atan2(l.direction[2], l.direction[0]) * 180 / Math.PI, elevation: null,
    sun_intensity: l.sun_intensity, sky_intensity: l.ambient_intensity, exposure: l.exposure, fog: l.fog_density,
    rain: l.rain ? 0.8 : 0, cloud: l.weather === "clear" ? 0.38 : 0.9, sky_top: l.sky_top,
    horizon: l.sky_horizon, fog_color: l.fog_color, sun_color: l.sun,
    wind: wind ?? { direction: 35, strength: 0.35, speed: 1, time: 0 } };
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
    weather: s.rain > 0.05 ? "rain" : s.cloud > 0.65 ? "overcast" : "clear", rain: s.rain > 0.05, fog_density: s.fog };
}
