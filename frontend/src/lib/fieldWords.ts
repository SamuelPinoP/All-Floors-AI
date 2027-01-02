import { SIZES, type FieldShape, type Outline } from "../engine/fields";
import type { Element } from "../engine/spells";

/** What can fill a space, and what it's called there. `backend/app/services/spell_fields.py` has the same. */
export const FILLS = { dark: "dark glass", ice: "ice", fire: "fire", lightning: "lightning", mist: "mist" } as const;
export type Fill = keyof typeof FILLS;
export const fills = (element: Element): element is Fill => element in FILLS;
/** Dark glass and mist always fill a space. The others can fly as well. */
export const onlyFills = (element: Element) => element === "dark" || element === "mist";

/** Each outline: its name in a list, what it is in a sentence, and what its length and its width are called. Without a width it has none of its own. */
export const OUTLINE_WORDS: Record<Outline, { name: string; one: string; long: string; wide: string | null; far: string }> = {
  line: { name: "A line ahead", one: "line", long: "Length", wide: "Width", far: "long" },
  wall: { name: "A wall across", one: "wall", long: "Length", wide: "Thickness", far: "long" },
  ring: { name: "A ring", one: "ring", long: "From side to side", wide: "Thickness", far: "across" },
  dome: { name: "A dome", one: "dome", long: "From side to side", wide: null, far: "across" },
  cone: { name: "A cone ahead", one: "cone", long: "Length", wide: "Width at its end", far: "long" },
  path: { name: "A path where you walk", one: "path", long: "Length", wide: "Width", far: "long" },
};

/** "Dark glass, 200 m long", or "A ring of fire, 12 m across". */
export function fieldInWords(element: Element, { long, outline = "line" }: Pick<FieldShape, "long" | "outline">): string {
  const made = FILLS[fills(element) ? element : "dark"], { one, far } = OUTLINE_WORDS[outline];
  return `${outline === "line" ? made[0].toUpperCase() + made.slice(1) : `A ${one} of ${made}`}, ${Number(long.toFixed(1))} m ${far}`;
}

/** Health that a field of ice, fire or lightning takes each second until somebody changes it. */
export const A_SECOND = 15;
/** A field as it is until somebody changes it. Another outline keeps what isn't its size. */
export function usualField(element: Element, outline: Outline, old?: FieldShape): FieldShape {
  const { long: [, , long], wide: [, , wide], high: [, , high] } = SIZES[outline], stood = outline === "wall" || outline === "ring" || outline === "dome";
  // A ring that becomes a dome, or the other way, is as far across as it was, and a dome as high as one of that size is.
  const round = old && (outline === "dome" ? old.outline === "ring" : outline === "ring" && old.outline === "dome"), [least, most] = SIZES[outline].high;
  return {
    // A line of dark glass is a hall to walk through. Of anything else it's a strip on the ground.
    ...(round ? { long: old.long, wide, high: outline === "dome" ? Math.round(Math.min(most, Math.max(least, high * old.long / long)) * 10) / 10 : high }
      : outline === "line" && !onlyFills(element) ? { long: 18, wide: 2.5, high: 3 } : outline === "dome" && element === "mist" ? { long: 16, wide, high: 5 } : { long, wide, high }),
    darkness: old?.darkness ?? 0.7, stays: old?.stays ?? 12, blinds: old?.blinds ?? true,
    ...(old?.form && (outline === "line" || outline === "wall") ? { form: old.form } : {}), ...(outline === "line" ? {} : { outline }), ...(stood && old?.at ? { at: old.at } : {}),
  };
}
