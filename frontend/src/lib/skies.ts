import type { AtmosphereSettings, AtmosphereTrack, Preview } from "../types";
import { atmosphereFromLighting } from "../viewport/atmosphere";

export interface SkyLook {
  label: string;
  /** A small painted sky, as a CSS background. */
  picture: string;
  settings: Partial<AtmosphereSettings>;
}

/** The colours that follow the sun by themselves. */
const NATURAL = { sky_top: "#5d8fca", horizon: "#c7dcef", fog_color: "#b9cfe6", sun_color: "#fff2d8", elevation: null, sun_intensity: 2.8, sky_intensity: 0.85, exposure: 1 };
const sun = (x: number, y: number, colour: string, size = 9) => `radial-gradient(circle at ${x}% ${y}%, ${colour} 0 ${size}%, transparent ${size + 1}%), radial-gradient(circle at ${x}% ${y}%, ${colour}99, transparent 55%)`;
const cloud = (x: number, y: number, tone = "#ffffffd9") => `radial-gradient(28% 9% at ${x}% ${y}%, ${tone}, transparent), radial-gradient(16% 11% at ${x + 5}% ${y - 5}%, ${tone}, transparent)`;

export const SKIES: SkyLook[] = [
  { label: "Dawn", picture: `${sun(24, 74, "#ffe2b8", 7)}, linear-gradient(#6078a8, #d9a5a0 58%, #ffd3a3 80%, #6d6a72 81%)`,
    settings: { ...NATURAL, hour: 6.9, cloud: 0.35, fog: 0.22, rain: 0, snow: 0 } },
  { label: "Clear day", picture: `${sun(74, 26, "#fffbe8")}, ${cloud(30, 40)}, linear-gradient(#3f7fcb, #a9cff0 80%, #7f9f68 81%)`,
    settings: { ...NATURAL, hour: 11, cloud: 0.2, fog: 0.08, rain: 0, snow: 0 } },
  { label: "Golden hour", picture: `${sun(72, 66, "#fff0c4", 8)}, linear-gradient(#5c7fb0, #f0bf86 62%, #ffcf82 80%, #7a6244 81%)`,
    settings: { ...NATURAL, hour: 17.2, cloud: 0.3, fog: 0.14, rain: 0, snow: 0 } },
  { label: "Sunset", picture: `${sun(48, 78, "#ffd08a", 9)}, ${cloud(66, 44, "#f59a7acc")}, linear-gradient(#3b3f74, #c8616a 55%, #ff9b5c 80%, #3f2f38 81%)`,
    settings: { ...NATURAL, hour: 18, cloud: 0.45, fog: 0.16, rain: 0, snow: 0 } },
  { label: "Night", picture: `radial-gradient(circle at 74% 26%, #eef2ff 0 6%, transparent 7%), radial-gradient(circle at 20% 22%, #fff 0 1%, transparent 1.5%), radial-gradient(circle at 42% 38%, #fff 0 1%, transparent 1.5%), radial-gradient(circle at 56% 14%, #fff 0 1%, transparent 1.5%), radial-gradient(circle at 32% 56%, #fff 0 .8%, transparent 1.3%), linear-gradient(#0b1430, #22345e 80%, #0c121d 81%)`,
    settings: { ...NATURAL, hour: 0, cloud: 0.15, fog: 0.08, rain: 0, snow: 0 } },
  { label: "Overcast", picture: `${cloud(28, 30, "#eef1f4cc")}, ${cloud(62, 44, "#dfe4e8cc")}, ${cloud(78, 20, "#f4f6f8cc")}, linear-gradient(#8d99a6, #c3cbd2 80%, #69766a 81%)`,
    settings: { ...NATURAL, hour: 12, cloud: 0.92, fog: 0.2, rain: 0, snow: 0 } },
  { label: "Rain", picture: `repeating-linear-gradient(104deg, transparent 0 7px, #dbe8f280 7px 8px, transparent 8px 13px), ${cloud(34, 22, "#5d6873cc")}, ${cloud(70, 28, "#56616ccc")}, linear-gradient(#47525e, #87939d 80%, #3f4a44 81%)`,
    settings: { ...NATURAL, hour: 14, cloud: 1, fog: 0.34, rain: 0.8, snow: 0 } },
  { label: "Storm", picture: `linear-gradient(74deg, transparent 47.6%, #f4f0ffe6 48% 48.7%, transparent 49.1%), ${cloud(30, 22, "#2f3743e6")}, ${cloud(68, 30, "#39424ee6")}, linear-gradient(#262d38, #56626f 80%, #2b342f 81%)`,
    settings: { ...NATURAL, hour: 15, cloud: 1, fog: 0.3, rain: 1, snow: 0, wind: { direction: 35, strength: 0.95, speed: 1.4, time: 0 } } },
  { label: "Snow", picture: `radial-gradient(circle at 22% 30%, #fff 0 1.6%, transparent 2.2%), radial-gradient(circle at 46% 18%, #fff 0 1.3%, transparent 1.9%), radial-gradient(circle at 68% 42%, #fff 0 1.7%, transparent 2.3%), radial-gradient(circle at 84% 20%, #fff 0 1.2%, transparent 1.8%), radial-gradient(circle at 36% 58%, #fff 0 1.5%, transparent 2.1%), linear-gradient(#97a5b4, #d5dde4 78%, #f3f6f8 79%)`,
    settings: { ...NATURAL, hour: 11, cloud: 0.8, fog: 0.26, rain: 0, snow: 0.8 } },
  { label: "Mist", picture: "linear-gradient(#b8c4cd, #dfe5e8 55%, #cfd7da 70%, #b4c0bf 81%, #9dada6)",
    settings: { ...NATURAL, hour: 8, cloud: 0.6, fog: 0.72, rain: 0, snow: 0 } },
];

/** The world's sky as it is saved, or as its light makes it. */
export const skyOf = (preview: Preview): AtmosphereTrack => preview.atmosphere ?? {
  settings: atmosphereFromLighting(preview.lighting, preview.wind), keyframes: [], duration: 60, cursor: 0, playing: false,
};
