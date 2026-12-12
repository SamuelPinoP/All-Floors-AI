export interface PromptPreset {
  title: string;
  tag: string;
  text: string;
}

export const PRESETS: PromptPreset[] = [
  {
    title: "Mountain island",
    tag: "Natural",
    text: "Generate a mountainous island with a central lake, three rivers, dense pine forests and a small coastal village.",
  },
  {
    title: "Neon waterfront",
    tag: "Urban",
    text: "Create an 800m × 800m cyberpunk city at night with an interconnected road network, 14 futuristic buildings, a river, neon signs, vehicles, streetlights and vending machines.",
  },
  {
    title: "Canyon outpost",
    tag: "Industrial",
    text: "Generate a desert canyon outpost at dusk with a winding access road, six industrial buildings, antenna towers, crates and a few vehicles.",
  },
  {
    title: "Foggy pine valley",
    tag: "Atmosphere",
    text: "Generate a foggy pine valley at dawn with a river through the middle, rolling hills, a small research station and 200 trees.",
  },
];
