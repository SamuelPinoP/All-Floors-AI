import clearDay from "../assets/tiles/clear-day.jpg";
import dawn from "../assets/tiles/dawn.jpg";
import goldenHour from "../assets/tiles/golden-hour.jpg";
import mist from "../assets/tiles/mist.jpg";
import night from "../assets/tiles/night.jpg";
import overcast from "../assets/tiles/overcast.jpg";
import rain from "../assets/tiles/rain.jpg";
import snow from "../assets/tiles/snow.jpg";
import storm from "../assets/tiles/storm.jpg";
import sunset from "../assets/tiles/sunset.jpg";
import type { AtmosphereSettings, AtmosphereTrack, Preview } from "../types";
import { atmosphereFromLighting } from "../viewport/atmosphere";

export interface SkyLook {
  label: string;
  /** The same village under this sky. */
  picture: string;
  settings: Partial<AtmosphereSettings>;
}

/** The colours that follow the sun by themselves. */
const NATURAL = { sky_top: "#5d8fca", horizon: "#c7dcef", fog_color: "#b9cfe6", sun_color: "#fff2d8", elevation: null, sun_intensity: 2.8, sky_intensity: 0.85, exposure: 1, wind: { direction: 35, strength: 0.35, speed: 1, time: 0 } };

export const SKIES: SkyLook[] = [
  { label: "Dawn", picture: dawn, settings: { ...NATURAL, hour: 6.9, cloud: 0.35, fog: 0.22, rain: 0, snow: 0 } },
  { label: "Clear day", picture: clearDay, settings: { ...NATURAL, hour: 11, cloud: 0.2, fog: 0.08, rain: 0, snow: 0 } },
  { label: "Golden hour", picture: goldenHour, settings: { ...NATURAL, hour: 17.2, cloud: 0.3, fog: 0.14, rain: 0, snow: 0 } },
  { label: "Sunset", picture: sunset, settings: { ...NATURAL, hour: 18, cloud: 0.45, fog: 0.16, rain: 0, snow: 0 } },
  { label: "Night", picture: night, settings: { ...NATURAL, hour: 0, cloud: 0.15, fog: 0.08, rain: 0, snow: 0 } },
  { label: "Overcast", picture: overcast, settings: { ...NATURAL, hour: 12, cloud: 0.92, fog: 0.2, rain: 0, snow: 0 } },
  { label: "Rain", picture: rain, settings: { ...NATURAL, hour: 14, cloud: 1, fog: 0.34, rain: 0.8, snow: 0 } },
  { label: "Storm", picture: storm, settings: { ...NATURAL, hour: 15, cloud: 1, fog: 0.3, rain: 1, snow: 0, wind: { direction: 35, strength: 0.95, speed: 1.4, time: 0 } } },
  { label: "Snow", picture: snow, settings: { ...NATURAL, hour: 11, cloud: 0.8, fog: 0.26, rain: 0, snow: 0.8 } },
  { label: "Mist", picture: mist, settings: { ...NATURAL, hour: 8, cloud: 0.6, fog: 0.72, rain: 0, snow: 0 } },
];

/** The world's sky as it is saved, or as its light makes it. */
export const skyOf = (preview: Preview): AtmosphereTrack => preview.atmosphere ?? {
  settings: atmosphereFromLighting(preview.lighting, preview.wind), keyframes: [], duration: 60, cursor: 0, playing: false,
};
