import type { FoeAttack, FoeMoves, FoePart, FoeVoice } from "../engine/parts";
import { ELEMENTS, type Element } from "../engine/spells";
import { onlyFills } from "../lib/fieldWords";
import { Select, Switch } from "../ui/Field";

const MOVES: Array<{ value: FoeMoves; label: string }> = [
  { value: "walk", label: "Walks, or hops without legs" }, { value: "crawl", label: "Crawls" }, { value: "float", label: "Floats over the ground" }, { value: "fly", label: "Flies" },
];
type How = FoeAttack["how"];
const ATTACKS: Array<{ how: How; label: string }> = [
  { how: "strike", label: "Strikes close by" }, { how: "charge", label: "Runs at you" }, { how: "throw", label: "Throws or shoots from afar" }, { how: "cast", label: "Casts a spell" },
];
const SPELLS = [{ value: "fire", label: "Fire" }, { value: "ice", label: "Ice" }, { value: "lightning", label: "Lightning" }, { value: "stone", label: "Rocks" }] as const;
const NAMES: Record<Element, string> = { ice: "Ice", fire: "Fire", lightning: "Lightning", stone: "Stone", dark: "Dark glass", mist: "Mist", ghost: "Ghost ship", thing: "Models" };
/** Dark glass and mist take no health, so nobody is weak to them. A model hits like what it's made of. */
const HURTS = ELEMENTS.filter((element) => !onlyFills(element) && element !== "thing");
const THROWN = [{ value: "stone", label: "Stones" }, { value: "arrow", label: "Arrows" }] as const;
const VOICES: Array<{ value: FoeVoice; label: string }> = [
  { value: "beast", label: "Growls like a beast" }, { value: "hiss", label: "Hisses like a snake" }, { value: "bird", label: "Screams like a bird" }, { value: "dead", label: "Groans like the dead" }, { value: "slime", label: "Gurgles like slime" },
  { value: "metal", label: "Clanks like armor" }, { value: "wood", label: "Creaks like a tree" }, { value: "stone", label: "Like grinding stone" }, { value: "glass", label: "Like cold glass" }, { value: "none", label: "No sound" },
];
/** How high it sounds. 1 is as it was recorded. */
const PITCHES: ReadonlyArray<[number, string]> = [[0.6, "Very deep"], [0.8, "Deep"], [1, "As it is"], [1.3, "High"], [1.7, "Very high"]];
type Feels = "usual" | "weak" | "tough";

const nearest = (pitch: number) => PITCHES.reduce((best, [value]) => (Math.abs(value - pitch) < Math.abs(best - pitch) ? value : best), 1);

/** The attacks with one more or one less. Somebody without any would only stand there, so the last one stays. */
export function withAttack(all: readonly FoeAttack[], how: How, on: boolean): FoeAttack[] {
  const now = all.length ? all : [{ how: "strike" as const }];
  if (on) return now.some((each) => each.how === how) ? [...now] : [...now, how === "cast" ? { how, element: "fire" } : { how }];
  const left = now.filter((each) => each.how !== how);
  return left.length ? left : [...now];
}

/** The same enemy, hurt more or less by one kind of spell. */
export function feeling(foe: FoePart, element: Element, feels: Feels): Pick<FoePart, "weak" | "tough"> {
  const without = (list?: Element[]) => (list ?? []).filter((each) => each !== element), [weak, tough] = [without(foe.weak), without(foe.tough)];
  if (feels === "weak") weak.push(element);
  if (feels === "tough") tough.push(element);
  return { weak: weak.length ? weak : undefined, tough: tough.length ? tough : undefined };
}

/** How an enemy gets about, what it does to you, what hurts it and how it sounds. Its numbers are beside this. `sounds` is how its body sounds by itself. */
export function FoeEditor({ foe, sounds = "stone", busy, onChange }: { foe: FoePart; sounds?: FoeVoice; busy: boolean; onChange: (change: Partial<FoePart>) => void }) {
  const attacks = foe.attacks?.length ? foe.attacks : [{ how: "strike" as const }], cast = attacks.find(({ how }) => how === "cast"), throws = attacks.find(({ how }) => how === "throw");
  return <>
    <Select label="Gets about" value={foe.moves ?? "walk"} options={MOVES} disabled={busy} onChange={(moves) => onChange({ moves })} />
    <div role="group" aria-label="What it does to you">
      {ATTACKS.map(({ how, label }) => {
        const on = attacks.some((each) => each.how === how);
        return <Switch key={how} label={label} checked={on} disabled={busy || (on && attacks.length === 1)} onChange={(next) => onChange({ attacks: withAttack(attacks, how, next) })} />;
      })}
    </div>
    {throws && <Select label="What flies" value={throws.thrown ?? "stone"} options={THROWN} disabled={busy} onChange={(thrown) => onChange({ attacks: attacks.map((each) => (each === throws ? { how: each.how, ...(thrown === "arrow" ? { thrown } : {}) } : each)) })} />}
    {cast && <Select label="Its spell" value={cast.element ?? "fire"} options={SPELLS} disabled={busy} onChange={(element) => onChange({ attacks: attacks.map((each) => (each === cast ? { ...each, element } : each)) })} />}
    {HURTS.map((element) => <Select key={element} label={NAMES[element]} value={foe.weak?.includes(element) ? "weak" : foe.tough?.includes(element) ? "tough" : "usual"} disabled={busy}
      options={[{ value: "usual", label: "Hurts it as usual" }, { value: "weak", label: "Hurts it twice as much" }, { value: "tough", label: "Hardly hurts it" }]}
      onChange={(feels: Feels) => onChange(feeling(foe, element, feels))} />)}
    <Select label="Sounds" value={foe.voice ?? sounds} options={VOICES} disabled={busy} onChange={(voice) => onChange({ voice })} />
    {foe.voice !== "none" && <Select label="Its voice" value={String(nearest(foe.pitch ?? 1))} options={PITCHES.map(([value, label]) => ({ value: String(value), label }))} disabled={busy} onChange={(pitch) => onChange({ pitch: Number(pitch) })} />}
  </>;
}
