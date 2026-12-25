import coast from "../assets/starts/coast.jpg";
import island from "../assets/starts/island.jpg";
import neon from "../assets/starts/neon.jpg";
import village from "../assets/starts/village.jpg";

export interface PromptPreset {
  title: string;
  tag: string;
  text: string;
  /** What the prompt really makes, drawn by the studio itself. */
  picture: string;
}

export const PRESETS: PromptPreset[] = [
  {
    title: "Coastal town",
    tag: "Palms and roads at sunset",
    text: "Create a 600m coastal town at sunset with 12 residential buildings, a river, roads, streetlights, palm trees and vehicles.",
    picture: coast,
  },
  {
    title: "Mountain island",
    tag: "Snowy peaks around a lake",
    text: "Generate a mountainous island with a central lake, three rivers, dense pine forests and a small coastal village.",
    picture: island,
  },
  {
    title: "Village in the hills",
    tag: "Cottages on a clear morning",
    text: "Create a small village in green hills on a clear morning with 8 cottages, a forest of broadleaf trees, a lake, benches and a road.",
    picture: village,
  },
  {
    title: "Neon waterfront",
    tag: "A glowing city at night",
    text: "Create an 800m × 800m cyberpunk city at night with an interconnected road network, 14 futuristic buildings, a river, neon signs, vehicles, streetlights and vending machines.",
    picture: neon,
  },
];
