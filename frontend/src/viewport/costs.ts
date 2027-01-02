import type { SceneObject } from "../types";
import type { QualityLevel } from "./quality";

/** The parts of a picture that can be drawn with and without. */
export type PartName = "shadows" | "ground" | "rocks" | "wild" | "grass" | "trees" | "buildings" | "streets" | "things" | "life" | "people" | "water" | "mirror" | "finish" | "bounce";

export const PART_NAMES: Record<PartName | "work" | "rest", string> = {
  shadows: "Shadows", ground: "Ground and hills", rocks: "Rocks", wild: "Fallen trunks and reeds", grass: "Grass and stones", trees: "Trees", buildings: "Buildings", streets: "Streets",
  things: "Other things", life: "Leaves, seeds, butterflies and birds", people: "People", water: "Water", mirror: "Reflections", finish: "Shading and glow", bounce: "Bounced light",
  work: "Moving things", rest: "Sky and the rest",
};

/** One part, and how to change the picture to find out what it costs. */
export interface Part {
  name: PartName;
  /** Changes the picture and returns what puts it back. */
  change: () => () => void;
  /** True when the change adds the part to the picture instead of leaving it out. */
  adds?: boolean;
}

export interface DrawCost { ms: number; triangles: number; calls: number }

export interface PartCost extends DrawCost { name: PartName | "work" | "rest"; tip: string }
export interface ThingCost { ids: string[]; label: string; part: PartName; ms: number; triangles: number; tip: string }

export interface Costs {
  /** Milliseconds one whole picture takes, everything in it included. */
  frame: number;
  parts: PartCost[];
  /** The heaviest objects, those of a kind together. */
  things: ThingCost[];
  level: QualityLevel;
}

/** How many triangles one object brings to the picture. */
export interface Weight { id: string; part: PartName; triangles: number }

/** Every part is tried this often at most. A slow PC stops after these milliseconds, but not before the third try. */
const ROUNDS = 9;
const LEAST = 3;
const LONGEST = 10_000;
const MOST_THINGS = 10;
/** A share of the picture under which nothing is worth changing. */
const SMALL = 0.08;
const LIGHT = "Light. Nothing to gain here.";

const middle = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
const tenth = (value: number) => Math.round(value * 10) / 10;

/**
 * Finds out what each part of the picture costs: draws it with the part and without it, right after each other, and
 * takes the middle of several tries. Only one part is tried in a frame, so the studio keeps moving meanwhile.
 */
export class CostProbe {
  private tries = new Map<PartName, DrawCost[]>();
  private whole: DrawCost[] = [];
  private work: number[] = [];
  private at = 0;
  private spent = 0;
  private warm = false;

  constructor(private parts: Part[], private draw: () => DrawCost, private onDone: (result: Omit<Costs, "things" | "level"> | null) => void) {}

  /** Call once a frame, before the frame is drawn, with the milliseconds that went into moving things. False when it's finished. */
  step(work: number): boolean {
    // The first picture may still have to make shaders. It tells nothing.
    if (!this.warm) { this.warm = true; this.draw(); return true; }
    const part = this.parts[this.at % this.parts.length], round = Math.floor(this.at / this.parts.length);
    const changed = () => { const back = part.change(); try { return this.draw(); } finally { back(); } };
    // Taking turns at going first, so that neither always gets a warm graphics card.
    let one: DrawCost, other: DrawCost;
    if (round % 2) { other = changed(); one = this.draw(); } else { one = this.draw(); other = changed(); }
    this.whole.push(one);
    this.work.push(work);
    const [more, less] = part.adds ? [other, one] : [one, other];
    const tries = this.tries.get(part.name) ?? [];
    this.tries.set(part.name, tries);
    tries.push({ ms: more.ms - less.ms, triangles: more.triangles - less.triangles, calls: more.calls - less.calls });
    this.spent += one.ms + other.ms;
    this.at += 1;
    if (this.at % this.parts.length || round + 1 < LEAST || (round + 1 < ROUNDS && this.spent < LONGEST)) return true;
    this.onDone(this.result());
    return false;
  }

  cancel() { this.onDone(null); }

  private result(): Omit<Costs, "things" | "level"> {
    const of = (drawn: DrawCost[]): DrawCost => ({
      ms: Math.max(0, middle(drawn.map(({ ms }) => ms))), triangles: Math.max(0, middle(drawn.map(({ triangles }) => triangles))), calls: Math.max(0, middle(drawn.map(({ calls }) => calls))),
    });
    const found: Array<Omit<PartCost, "tip">> = this.parts.map(({ name }) => ({ name, ...of(this.tries.get(name) ?? []) }));
    const picture = of(this.whole), extra = this.parts.filter(({ adds }) => adds).map(({ name }) => name);
    // What no part explains: the sky, and clearing and showing the picture itself.
    const known = found.filter(({ name }) => !extra.includes(name as PartName)).reduce((sum, { ms }) => sum + ms, 0);
    const added = found.reduce((sum, { ms }) => sum + ms, 0) - known, work = middle(this.work);
    found.push({ name: "work", ms: work, triangles: 0, calls: 0 }, { name: "rest", ms: Math.max(0, picture.ms - known), triangles: 0, calls: 0 });
    return {
      frame: tenth(picture.ms + added + work),
      parts: found.filter(({ ms, triangles }) => ms >= 0.05 || triangles > 0).map((part) => ({ ...part, ms: tenth(part.ms), tip: "" })).sort((a, b) => b.ms - a.ms),
    };
  }
}

/** The heaviest objects: each part's time, shared out by how many triangles an object brings. */
export function heaviest(weights: Weight[], objects: Map<string, SceneObject>, parts: PartCost[], frame: number): ThingCost[] {
  const total = new Map<PartName, number>(), kinds = new Map<string, ThingCost>();
  for (const { part, triangles } of weights) total.set(part, (total.get(part) ?? 0) + triangles);
  for (const { id, part, triangles } of weights) {
    const object = objects.get(id);
    if (!object || !triangles) continue;
    // "Residence 01" and "Residence 02" are of a kind, and so are all people, whatever their names.
    const label = part === "people" ? "People" : object.label.replace(/\s+\d+$/, ""), key = `${part}:${label}`, ms = (parts.find(({ name }) => name === part)?.ms ?? 0) * triangles / total.get(part)!;
    const kind = kinds.get(key) ?? { ids: [], label, part, ms: 0, triangles: 0, tip: "" };
    kinds.set(key, kind);
    // An object of several materials brings several weights.
    if (kind.ids.at(-1) !== id && !kind.ids.includes(id)) kind.ids.push(id);
    kind.ms += ms;
    kind.triangles += triangles;
  }
  return [...kinds.values()].sort((a, b) => b.ms - a.ms || b.triangles - a.triangles).slice(0, MOST_THINGS)
    .map((kind) => ({ ...kind, label: kind.ids.length === 1 ? objects.get(kind.ids[0])!.label : kind.label, ms: tenth(kind.ms), tip: frame && kind.ms / frame < SMALL ? LIGHT : thingTip(kind) }));
}


const LOWER: Partial<Record<PartCost["name"], string>> = {
  ground: "A lower picture quality paints the ground more simply.",
  wild: "A lower picture quality leaves the small ones out sooner.",
  grass: "A lower picture quality grows less grass, and not as far out.",
  life: "A lower picture quality has fewer of them.",
  mirror: "A lower picture quality mirrors the world in a smaller picture.",
  finish: "A lower picture quality shades corners more simply.",
  bounce: "A lower picture quality leaves out the light that walls throw on each other.",
};

/** What to do about a part of the picture. */
export function partTip(name: PartCost["name"], share: number, level: QualityLevel): string {
  if (share < SMALL) return LIGHT;
  if (name === "shadows") return `Everything that casts a shadow is drawn once more for it, so fewer things help${level === "low" ? "." : ", and so does a lower picture quality."}`;
  if (name === "trees") return `Take some trees away${level === "low" ? "." : ", or pick a lower picture quality, which keeps all the leaves only on trees nearby."}`;
  if (name === "buildings") return `Take some buildings away${level === "low" ? "." : ", or pick a lower picture quality, which leaves out their small parts."}`;
  if (name === "rocks") return level === "low" ? "Rocks lie on steep land. A gentler land has fewer." : "Rocks lie on steep land. A lower picture quality draws them more simply, without the small ones.";
  if (name === "people") return "Take some people away, or spread them out: people nearby are drawn most finely.";
  if (name === "things") return "Take away the heaviest things in the list below, or use fewer copies.";
  if (name === "streets") return "Shorter or fewer streets are lighter.";
  if (name === "water") return "A smaller lake or fewer rivers are lighter.";
  if (name === "work") return "People, water and wind keep moving. Fewer people make this lighter.";
  if (name === "rest") return "This is there in every world.";
  return level === "low" ? "This is already as light as it gets." : LOWER[name]!;
}

function thingTip({ ids, part, triangles }: Omit<ThingCost, "tip">): string {
  const each = triangles / ids.length;
  if (part === "people") return ids.length > 8 ? "Take some away, or spread them out." : "Move them farther from where you play, where people are drawn more simply.";
  if (ids.length > 20) return "One is light, but there are many. Take some away.";
  if (each > 60_000) return "Very finely made. A simpler model, or none, helps most.";
  if (ids.length > 3) return "Use fewer copies.";
  return each > 15_000 ? "Finely made. Keep it where people will see it up close." : "Light by itself. Leave it.";
}

/** The answer in a sentence: what to change first. */
export function verdictOf({ frame, parts, things = [] }: Pick<Costs, "frame" | "parts"> & Partial<Costs>): string {
  const room = Math.round(1000 / Math.max(1, frame)), [first] = parts.filter(({ name }) => name !== "rest");
  const speed = `One picture takes ${frame} ms here, room for about ${room} a second.`;
  const thing = things[0] && things[0].ms / frame >= SMALL ? ` The heaviest thing is ${things[0].label}${things[0].ids.length > 1 ? ` × ${things[0].ids.length}` : ""}.` : "";
  return first ? `${speed} ${PART_NAMES[first.name]} ${first.name === "water" || first.name === "work" ? "takes" : "take"} the most: ${first.ms} ms.${thing}` : speed;
}

/** Fills in what to do about each part. */
export const withTips = (parts: PartCost[], frame: number, level: QualityLevel): PartCost[] =>
  parts.map((part) => ({ ...part, tip: partTip(part.name, frame ? part.ms / frame : 0, level) }));
