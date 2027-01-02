import { movesOf, type Moves, type Spell } from "../engine/spells";
import { fieldInWords } from "./fieldWords";
import { sent } from "./things";

/** The keys that can cast a spell, as they lie on the keyboard. */
export const KEY_ROWS = ["1234567890", "qwertyuiop", "asdfghjkl", "zxcvbnm"] as const;

/** Keys that already do something in Play. `backend/app/services/spells.py` holds the same list. */
const BUSY: Record<string, string> = {
  w: "Walks forward", a: "Walks to the left", s: "Walks back", d: "Walks to the right", e: "Uses what is near you", v: "Changes the view",
};

/** What a key does already, or null when this spell can have it. */
export function takenBy(key: string, spells: readonly Spell[], mine: string | null): string | null {
  return BUSY[key] ?? spells.find((spell) => spell.key === key && spell.id !== mine)?.name ?? null;
}

/** "Fireballs 2" for a copy of "Fireballs". `copied_name` in `backend/app/services/spells.py` does the same. */
export function copiedName(name: string, spells: readonly Spell[]): string {
  const bare = name.replace(/ \d+$/, "").slice(0, 55);
  let number = 2;
  while (spells.some((spell) => spell.name === `${bare} ${number}`)) number++;
  return `${bare} ${number}`;
}

const THINGS: Record<Spell["element"], [one: string, many: string]> = {
  ice: ["ice shard", "ice shards"], fire: ["fireball", "fireballs"], lightning: ["lightning bolt", "lightning bolts"], stone: ["rock", "rocks"], dark: ["field of dark glass", "fields of dark glass"], mist: ["bank of mist", "banks of mist"], ghost: ["ghost ship", "ghost ships"], thing: ["model", "models"],
};

/** How they get there, after "12 ice shards". */
const GOING: Record<Moves, string> = {
  stream: "one after the other", drill: "winding around one line", lob: "in a high arc", swarm: "in wide curves", around: "from all around the enemy", rise: "out of the ground", row: "side by side",
};
/** "20 ice shards from your hands", or "12 fireballs out of the ground". */
export const inWords = ({ element, count, way, moves, field, tall, thing }: Pick<Spell, "element" | "count" | "way" | "moves" | "field" | "tall" | "thing">) => thing ? sent(thing, count) : field ? fieldInWords(element, field) : element === "ghost" ? `A ship ${Number((tall ?? 6).toFixed(1))} m tall` :
  `${count} ${THINGS[element][count === 1 ? 0 : 1]} ${placeOf({ way, moves })}`;
function placeOf(part: Pick<Spell, "way" | "moves">): string {
  const moves = movesOf(part), from = `from ${part.way === "fall" ? "the sky" : "your hands"}`;
  return !moves ? from : moves === "around" || moves === "rise" ? GOING[moves] : `${from}, ${GOING[moves]}`;
}

/** How many casts bring down somebody with this much health, when every one of them lands. */
export const castsFor = ({ count, damage }: Pick<Spell, "count" | "damage">, health: number) => (count * damage > 0 ? Math.ceil(health / (count * damage) - 1e-9) : Infinity);
