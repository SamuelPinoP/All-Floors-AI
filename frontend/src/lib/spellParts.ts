import { actsAs } from "../engine/things";
import { BURN, BURNS, FROZEN, KNOCK, SLEEPS, STUNNED } from "../engine/fight";
import type { Effect, Spell, SpellPart } from "../engine/spells";
import { PLAIN_LOOK } from "../engine/spells";

/** How many things one press can send out, and how many effects each can have. `backend/app/services/spells.py` has the same. */
export const MOST_PARTS = 4, MOST_EFFECTS = 6;

type What = Effect["what"];
/** What an effect can do, in the order it is offered: its name, whether how much and how long can be set, and where it begins. */
export const EFFECTS: Record<What, { name: string; much?: [label: string, unit: string, most: number]; lasts?: boolean; starts: Effect }> = {
  damage: { name: "Takes health", much: ["Health", "", 300], starts: { what: "damage", whom: "enemies", much: 20, lasts: 0 } },
  burn: { name: "Burns on", much: ["Health each second", "", 100], lasts: true, starts: { what: "burn", whom: "enemies", much: 5, lasts: BURNS } },
  slow: { name: "Slows down", much: ["How much slower", "%", 100], starts: { what: "slow", whom: "enemies", much: 0.5, lasts: 0 } },
  freeze: { name: "Freezes", lasts: true, starts: { what: "freeze", whom: "enemies", much: 0, lasts: FROZEN } },
  stop: { name: "Stops for a moment", lasts: true, starts: { what: "stop", whom: "enemies", much: 0, lasts: STUNNED } },
  blind: { name: "Blinds", lasts: true, starts: { what: "blind", whom: "enemies", much: 0, lasts: 4 } },
  push: { name: "Pushes away", much: ["How hard", "m/s", 40], starts: { what: "push", whom: "enemies", much: 8, lasts: 0 } },
  pull: { name: "Pulls closer", much: ["How hard", "m/s", 40], starts: { what: "pull", whom: "enemies", much: 14, lasts: 0 } },
  sleep: { name: "Puts to sleep", lasts: true, starts: { what: "sleep", whom: "enemies", much: 0, lasts: SLEEPS } },
  heal: { name: "Heals", much: ["Health", "", 300], starts: { what: "heal", whom: "you", much: 20, lasts: 0 } },
  shield: { name: "Shields", much: ["Health it holds back", "", 300], lasts: true, starts: { what: "shield", whom: "you", much: 40, lasts: 8 } },
  summon: { name: "Calls a helper", much: ["Health of each", "", 2000], lasts: true, starts: { what: "summon", whom: "you", much: 0, lasts: 20 } },
  jump: { name: "Takes you there", much: ["How far at most", "m", 100], starts: { what: "jump", whom: "you", much: 15, lasts: 0 } },
};

/** Whom an effect can touch. A player can't be slowed or blinded yet, and nobody shields an enemy. */
export const whomFor = (what: What): Effect["whom"][] => what === "summon" || what === "jump" ? ["you"] : [
  ...(what === "shield" ? [] : ["enemies" as const]), ...(["damage", "push", "heal", "shield"].includes(what) ? ["you" as const] : []), "everyone", "allies",
];

/** Dark glass goes on for a long way, so there is no one place in it where somebody could come or go. */
export const canDo = (what: What, { field }: Pick<SpellPart, "field">) => !(field && (what === "summon" || what === "jump"));

/** An effect that does something else now. It keeps whom it touches where that still goes. */
export const doing = (old: Effect, what: What): Effect => ({ ...EFFECTS[what].starts, whom: whomFor(what).includes(old.whom) ? old.whom : EFFECTS[what].starts.whom });

/** What a kind does by itself, as effects that can be changed one by one. `usual_effects` in `backend/app/services/spells.py` does the same. */
export function usualEffects({ element: kind, damage, field, thing }: Pick<SpellPart, "element" | "damage" | "field" | "thing">): Effect[] {
  const element = kind === "thing" && thing ? actsAs(thing) : kind;
  if (element === "dark" || element === "mist") return field?.blinds === false ? [] : [{ ...EFFECTS.blind.starts, lasts: 0 }];
  const hits: Effect = { ...EFFECTS.damage.starts, much: damage };
  if (element === "ice") return [hits, { ...EFFECTS.slow.starts }];
  if (element === "fire") return [hits, { ...EFFECTS.burn.starts, much: Number((damage * BURN).toFixed(2)) }];
  if (element === "stone") return [hits, { ...EFFECTS.push.starts, much: KNOCK }];
  return element === "lightning" ? [hits, { ...EFFECTS.stop.starts }] : [hits];
}

/** The spell with something changed about one of the things it sends out. The first is the spell itself. */
export const withPart = (spell: Spell, at: number, values: Partial<SpellPart>): Spell =>
  at === 0 ? { ...spell, ...values } : { ...spell, more: spell.more?.map((part, i) => (i === at - 1 ? { ...part, ...values } : part)) };

/** The spell without one of the things it sends out. When the first goes, the next one takes its place. */
export function withoutPart(spell: Spell, at: number): Spell {
  const more = spell.more ?? [];
  if (at > 0 || !more.length) return { ...spell, more: more.filter((_, i) => i !== at - 1) };
  const { id, name, key, aim, reach, cooldown } = spell, [next, ...others] = more;
  return { id, name, key, aim, reach, cooldown, ...next, look: next.look ?? PLAIN_LOOK, does: next.does ?? [], after: 0, more: others };
}
