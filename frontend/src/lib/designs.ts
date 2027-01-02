import type { Spell } from "../engine/spells";
import type { ChatTurn, DesignOffer, Project, SceneObject } from "../types";

/** One thing on a stand, drawn by the world's own renderer: a browser drops the oldest 3D view when a page opens many. */
export interface Stand {
  /** `turn` in radians. `near` goes from all of it, 0, to the part people look at first, 1. */
  draw: (view: { turn: number; near: number }, wide: number, tall: number) => HTMLCanvasElement;
  dispose: () => void;
}

/** A model that came back from another program, as the studio takes it. */
export interface CameBack {
  file: Blob; open: () => Promise<Stand | null>;
  /** What that program lost and the studio put back, and what it couldn't, each as a sentence. */
  mended: string[]; lost: string[];
}

/** How far models are turned. Those that share one turn together, however one of them is dragged. */
export class Turning {
  at = 0.45;
  private all = new Set<() => void>();

  /** `draw` is called whenever it turns, until what comes back is called. */
  join(draw: () => void) { this.all.add(draw); return () => { this.all.delete(draw); }; }
  by(angle: number) { this.at += angle; for (const draw of this.all) draw(); }
}

/** How a design is shown before it is picked. */
export type Preview =
  | { kind: "model"; open: () => Promise<Stand | null> }
  /** Draws itself on a page until what comes back is called. */
  | { kind: "moving"; play: (page: HTMLCanvasElement) => () => void }
  | { kind: "picture" | "sound" | "loop"; url: string };

export interface Design {
  id: string;
  /** Two or three words: "Lean fisherman". */
  name: string;
  /** One line that says how it differs from the others. */
  differs: string;
  state: "making" | "ready" | "failed";
  preview?: Preview;
}
export interface Round { title: string; designs: Design[] }
export interface StyleQuestion { text: string; answers: Array<{ id: string; label: string }> }

/** The newest round is shown first. Whoever looks at an earlier one is taken to the next that comes. */
export const roundAfter = (seen: number, before: number, now: number): number => (now > before ? now - 1 : Math.min(seen, now - 1));

/** The design an arrow key goes to from `at`, in rows of `across`. */
export function neighbour(key: string, at: number, count: number, across: number): number | null {
  const next = key === "ArrowRight" ? at + 1 : key === "ArrowLeft" ? at - 1 : key === "ArrowDown" ? at + across : key === "ArrowUp" ? at - across : null;
  return next === null || next < 0 || next >= count ? null : next;
}

/** The message whose designs somebody may still pick from. */
export const designsOf = (project: Project | null, turn: string | null): ChatTurn | null =>
  project?.chat_messages?.find((each) => each.id === turn && each.designs) ?? null;

/** A design as a spell to cast. It has no place among the world's own spells yet. */
export const spellOf = ({ id, spell }: DesignOffer): Spell | null => (spell ? { ...spell, id: `design-${id}`, key: spell.key ?? "q" } : null);

/** How the designs of a message were made, as plainly as in the chat. */
export function madeHow({ kind, by }: NonNullable<ChatTurn["designs"]>): string {
  if ((kind === "spell" || kind === "enemy") && by === "ai") return "The local AI read your words, and rules put the designs together. Everything can be changed after you pick.";
  return "Put together by rules, not drawn by the local AI. Everything can be changed after you pick.";
}

/** A design as an object to draw. It isn't in the world. */
export function shownOf({ id, name, person, height = 1.75, thing }: DesignOffer): SceneObject {
  if (thing) return { ...thing, id: `design-${id}`, position: [0, 0, 0], rotation_y: 0 };
  return {
    id: `design-${id}`, kind: "person", label: name, person: { ...person, doing: "stand" }, size: [0.55, height, 0.4], position: [0, 0, 0], rotation_y: 0,
  } as unknown as SceneObject;
}
