import coast from "../assets/starts/coast.jpg";
import island from "../assets/starts/island.jpg";
import neon from "../assets/starts/neon.jpg";
import village from "../assets/starts/village.jpg";

export interface PromptPreset {
  title: string;
  tag: string;
  text: string;
  /** What the prompt really makes: scripts/capture_look.py takes it in Chrome for every change. */
  picture: string;
}

export const PRESETS: PromptPreset[] = [
  {
    title: "Coastal city",
    tag: "Palms and roads at sunset",
    text: "Create a 600m modern coastal city at sunset with 12 residential buildings, a river, roads, streetlights, palm trees and vehicles.",
    picture: coast,
  },
  {
    title: "Tropical island",
    tag: "Palms, beaches and a hidden lake",
    text: "Generate a tropical island with a central freshwater lake, a river, sandy beaches, palm trees and no buildings or roads.",
    picture: island,
  },
  {
    title: "Village in the hills",
    tag: "Cottages by a lake",
    text: "Create a small village in green hills on a clear day with 8 cottages, a forest of broadleaf trees, a lake, benches and a road.",
    picture: village,
  },
  {
    title: "Neon city",
    tag: "Lit towers under the stars",
    text: "Create an 800m cyberpunk city at night with a river, 12 futuristic buildings, magenta and cyan neon signs, 8 vehicles, 24 streetlights, vending machines and trees.",
    picture: neon,
  },
];
