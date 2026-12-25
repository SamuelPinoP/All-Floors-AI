import type { FoliageSettings } from "../types";

export interface PlantKind {
  value: FoliageSettings["species"];
  label: string;
  /** Usual height and width, in metres. */
  size: [height: number, width: number];
  /** How many to plant with one touch of the brush. */
  count: number;
  color: string;
  picture: string;
}

/** A small drawing on a strip of grass under a pale sky. */
const drawn = (shapes: string) => `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><defs><linearGradient id="s" x2="0" y2="1"><stop stop-color="#8fb7d8"/><stop offset="1" stop-color="#dfeaf0"/></linearGradient></defs><path fill="url(#s)" d="M0 0h96v96H0z"/><path fill="#7d9a58" d="M0 76q48-9 96 0v20H0z"/>${shapes}</svg>`)}`;
const tuft = (x: number, tall: number, tone: string) =>
  `<path fill="none" stroke="${tone}" stroke-width="3" stroke-linecap="round" d="M${x} 84q-1-${tall * 0.6}-${tall * 0.3}-${tall}M${x} 84q0-${tall * 0.7} 1-${tall * 1.15}M${x} 84q2-${tall * 0.6} ${tall * 0.32}-${tall * 0.95}"/>`;

export const PLANTS: readonly PlantKind[] = [
  { value: "broadleaf", label: "Broadleaf", size: [6, 4], count: 4, color: "#598342",
    picture: drawn('<path fill="#5d4330" d="M45 84l1-34h5l1 34z"/><circle cx="48" cy="34" r="20" fill="#4c7a38"/><circle cx="34" cy="42" r="14" fill="#5a8a42"/><circle cx="62" cy="42" r="15" fill="#446f33"/><circle cx="42" cy="28" r="11" fill="#74a354"/>') },
  { value: "pine", label: "Pine", size: [9, 3], count: 5, color: "#3f6b3c",
    picture: drawn('<path fill="#5b4231" d="M45 86V66h6v20z"/><path fill="#2f5a37" d="M48 8l15 26H33z"/><path fill="#376640" d="M48 22l19 27H29z"/><path fill="#3f7148" d="M48 38l23 33H25z"/><path fill="#5b8d5c" opacity=".55" d="M48 8L33 34h9zM48 22L29 49h11zM48 38L25 71h13z"/>') },
  { value: "shrub", label: "Shrub", size: [1.2, 1.8], count: 8, color: "#6a8f45",
    picture: drawn('<ellipse cx="48" cy="68" rx="30" ry="18" fill="#4f7a37"/><ellipse cx="34" cy="62" rx="16" ry="13" fill="#638f45"/><ellipse cx="62" cy="60" rx="17" ry="14" fill="#5a853f"/><ellipse cx="44" cy="55" rx="13" ry="10" fill="#7eab57"/>') },
  { value: "grass", label: "Grass", size: [0.6, 0.8], count: 16, color: "#7c9b4a",
    picture: drawn(tuft(24, 30, "#5f8a3a") + tuft(42, 44, "#74a146") + tuft(58, 36, "#5b8436") + tuft(76, 42, "#82b053")) },
  { value: "moss", label: "Moss", size: [0.2, 1.2], count: 12, color: "#6f8f3f",
    picture: drawn('<path fill="#8c877c" d="M10 82q6-26 30-27 30-2 46 27z"/><path fill="#77933d" d="M14 70q12-16 30-15 14 0 22 8-14 2-20 8-8-6-16-1-8-3-16 0z"/><path fill="#94b254" d="M24 61q12-7 24-5-10 2-14 7z"/>') },
];
