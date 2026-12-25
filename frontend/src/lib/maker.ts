import type { LocalAi } from "./localAi";

/** One object that is being made, or the last one that was. */
export interface MakerJob {
  id: string;
  project: string;
  label: string;
  words: string;
  state: "working" | "done" | "failed" | "stopped";
  message: string;
  /** How many of its stages are behind it. */
  stage: number;
  stages: number;
  seconds: number;
  /** There is a picture to look at meanwhile. */
  picture: boolean;
  /** What it is called in the library, once it is there. */
  asset: string | null;
}

export interface Maker {
  /** Why this PC can't make objects, or null when it can. */
  problem: string | null;
  parts: { objects: LocalAi; words: LocalAi };
  job: MakerJob | null;
}

export const MOST_PICTURE = 20_000_000;
const PICTURES = ["image/png", "image/jpeg", "image/webp"];

/** What is wrong with a picture before it is sent, or null. */
export function pictureProblem({ type, size }: { type: string; size: number }): string | null {
  if (!PICTURES.includes(type)) return "Choose a PNG, JPEG or WebP picture.";
  return size > MOST_PICTURE ? "Choose a picture up to 20 MB." : null;
}

/** A name for something new, from its picture's file or the words for it. */
export function nameFor(from: string): string {
  const words = from.replace(/\.(png|jpe?g|webp)$/i, "").replace(/[_-]+/g, " ").replace(/^(an?|the)\s+/i, "").trim().split(/[,.;]/)[0].split(/\s+/).slice(0, 5).join(" ").slice(0, 60);
  return words ? words[0].toUpperCase() + words.slice(1) : "";
}

/** Whether a download is under way, so its numbers change by themselves. */
export const fetching = (part: LocalAi) => part.state === "downloading" || part.state === "pausing";

/** How long something has taken, as people say it. */
export function spent(seconds: number): string {
  const minutes = Math.floor(seconds / 60), rest = Math.round(seconds % 60);
  return minutes ? `${minutes} min ${rest} s` : `${rest} s`;
}
