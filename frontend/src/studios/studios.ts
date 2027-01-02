import list from "./studios.json";

/** Kinds of things that can go to another program so far. */
export type Kind = "sound" | "music" | "model" | "surface";
export type Label = "recommended" | "popular";

/** What a program is good for, and why it's in the list. A label always has a reason that anybody can look up. */
export interface Use { kind: Kind; job: string; best: string; label?: Label; why?: string; source?: string }
export interface Studio {
  id: string; name: string; page: string;
  price: string; free: boolean; systems: string;
  /** It sends what it works on somewhere else. */
  online: boolean;
  reads: string[]; gives: string[];
  /** The day somebody looked all of this up. */
  checked: string;
  for: Use[];
}

export const STUDIOS = list as Studio[];
/** The jobs that a program can be the best at. */
export const JOBS: Record<string, string> = { clean: "cleaning up", shape: "shaping", mix: "mixing", reshape: "reshaping", paint: "painting", make: "making new ones" };
export const labelOf = ({ label, job }: Use) => (label === "recommended" ? `Recommended for ${JOBS[job]}` : label === "popular" ? "Popular" : "");
/** What the studio writes for each kind, and what it can read when it comes back. */
export const WRITES: Record<Kind, string> = { sound: "WAV", music: "WAV", model: "GLB", surface: "PNG" };
export const READS: Record<Kind, readonly string[]> = { sound: ["WAV", "FLAC", "MP3", "OGG", "M4A"], music: ["WAV", "FLAC", "MP3", "OGG", "M4A"], model: ["GLB"], surface: ["PNG", "JPG"] };

export interface Choice { studio: Studio; use: Use }
/** The programs for a kind of thing. What costs nothing comes first among equals, because it can be tried at once. */
export function studiosFor(kind: Kind): Choice[] {
  const rank = ({ studio, use }: Choice) => (use.label === "recommended" ? 0 : use.label === "popular" ? 2 : 4) + (studio.free ? 0 : 1);
  return STUDIOS.flatMap((studio) => studio.for.filter((use) => use.kind === kind).map((use) => ({ studio, use }))).sort((a, b) => rank(a) - rank(b));
}
