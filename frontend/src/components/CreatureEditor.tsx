import { useEffect, useRef } from "react";
import { canHave, creatureAs, creatureEdit, creatureOf, KIND_NAMES, type CreatureShape } from "../lib/creatures";
import type { EditScene } from "../lib/edits";
import { percent } from "../lib/format";
import { useDraft } from "../lib/useDraft";
import type { SceneObject } from "../types";
import type { CreatureLook } from "../viewport/creatures/kinds";
import { ColorField, FieldGroup, Select, Slider, Switch } from "../ui/Field";

type Look = CreatureShape["look"];
const named = <T extends string>(names: Record<T, string>) => (Object.keys(names) as T[]).map((value) => ({ value, label: names[value] }));
const COATS = named<Look["coat"]>({ fur: "Fur", hide: "Bare hide", scales: "Scales", shell: "Shell", bone: "Bone", metal: "Metal", stone: "Stone", bark: "Bark", jelly: "Jelly", ice: "Ice or crystal" });
const PATTERNS = named<Look["pattern"]>({ plain: "None", saddle: "Dark back", stripes: "Stripes", spots: "Spots", patches: "Patches" });
const HORNS = named<Look["horns"]>({ none: "None", short: "Short", curved: "Curved", long: "Long and straight", ram: "Like a ram's", antlers: "Antlers", crown: "A crown of them", nose: "One on the nose" });
const WINGS = named<Look["wings"]>({ none: "None", skin: "Skin, like a bat's", feathers: "Feathers" });
const SPIKES = named<Look["spikes"]>({ none: "Nothing", spikes: "Spikes", plates: "Plates" });
const WEAPONS = named<Look["weapon"]>({ none: "Nothing", club: "Club", sword: "Sword", axe: "Axe", hammer: "Hammer", spear: "Spear", dagger: "Dagger", bow: "Bow", staff: "Staff", scythe: "Scythe" });
/** Parts that can be larger or smaller, where 1 is as its kind usually has them. */
const PARTS: ReadonlyArray<[keyof CreatureLook, string, number, number]> = [
  ["bulk", "Build", 0.4, 2.5], ["head", "Head", 0.4, 2.5], ["neck", "Neck", 0.4, 2.5], ["legs", "Legs", 0.4, 2], ["arms", "Arms", 0.5, 2], ["tail", "Tail", 0, 2.5], ["hair", "Hair", 0, 3],
];
/** Milliseconds without a change until another body is modelled. */
const IDLE = 220;

/** What a creature is: its kind, its parts, what it wears and its colors. Each change models it anew, which takes a moment. */
export function CreatureEditor({ object, busy, edit, onTry, own: mine }: {
  object: SceneObject; busy: boolean; edit?: EditScene; onTry: (object: SceneObject | null) => void;
  /** For one that isn't in the world: the kinds it can be, if it can be another, and what to do with another kind and with a changed look. */
  own?: { kinds: typeof KIND_NAMES; turn: (kind: string) => void; keep: (object: SceneObject) => void };
}) {
  const wait = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(wait.current), []);
  const draft = useDraft(creatureOf(object), (shape) => {
    window.clearTimeout(wait.current);
    if (shape) wait.current = window.setTimeout(() => onTry(creatureAs(object, shape)), IDLE); else onTry(null);
  }, async (shape) => { if (!mine) return edit?.(creatureEdit(object, shape)); mine.keep(creatureAs(object, shape)); return true; });
  const shape = draft.value, { look } = shape, { kind } = look, commit = () => void draft.commit();
  const put = (change: Partial<Look>) => ({ ...shape, look: { ...look, ...change } }), choose = (change: Partial<Look>) => void draft.choose(put(change));
  const slider = (name: keyof CreatureLook, label: string, min: number, max: number) => (
    <Slider key={name} label={label} min={min} max={max} step={0.05} value={Number(look[name])} disabled={busy} format={percent} onChange={(value) => draft.change(put({ [name]: value }))} onCommit={commit} />
  );
  const tint = (name: "color" | "belly" | "marks" | "iris", label: string) => <ColorField key={name} label={label} value={shape[name]} disabled={busy} onChange={(value) => draft.change({ ...shape, [name]: value })} onCommit={commit} />;
  const own = (name: "cloth" | "metal" | "horn_color" | "wing_color", label: string, usual: string) => <ColorField key={name} label={label} value={look[name] ?? usual} disabled={busy} onChange={(value) => draft.change(put({ [name]: value }))} onCommit={commit} />;
  const has = (what: keyof CreatureLook) => canHave(kind, what), metal = look.coat === "metal" || (has("armor") && (look.armor > 0 || look.shield || !["none", "club", "bow", "staff"].includes(look.weapon)));

  return <>
    <FieldGroup title="Creature" hint="100% is as its kind usually is.">
      {(!mine || mine.kinds.length > 0) && <Select label="Kind" value={kind} options={mine?.kinds ?? KIND_NAMES} disabled={busy} onChange={(value) => (mine ? mine.turn(value) : void edit?.({ type: "update_object", object_id: object.id, creature: { kind: value } }))} />}
      <Select label="Covered in" value={look.coat} options={COATS} disabled={busy} onChange={(coat) => choose({ coat })} />
      <Select label="Pattern" value={look.pattern} options={PATTERNS} disabled={busy} onChange={(pattern) => choose({ pattern })} />
      {PARTS.filter(([name]) => has(name) && (name !== "hair" || look.coat === "fur")).map(([name, label, min, max]) => slider(name, label, min, max))}
      {has("horns") && <Select label="Horns" value={look.horns} options={HORNS} disabled={busy} onChange={(horns) => choose({ horns })} />}
      {has("horns") && look.horns !== "none" && slider("horn_size", "Size of the horns", 0.3, 3)}
      {has("wings") && <Select label="Wings" value={look.wings} options={WINGS} disabled={busy} onChange={(wings) => choose({ wings })} />}
      {has("wings") && look.wings !== "none" && slider("wing_size", "Size of the wings", 0.4, 2.5)}
      {has("spikes") && <Select label="Along its back" value={look.spikes} options={SPIKES} disabled={busy} onChange={(spikes) => choose({ spikes })} />}
      {has("weapon") && <Select label="In its hand" value={look.weapon} options={WEAPONS} disabled={busy} onChange={(weapon) => choose({ weapon })} />}
      {has("weapon") && look.weapon !== "none" && slider("weapon_size", "Size of what it holds", 0.5, 2)}
      {has("shield") && look.weapon !== "bow" && <Switch label="Carries a shield" checked={look.shield} disabled={busy} onChange={(shield) => choose({ shield })} />}
      {has("armor") && slider("armor", "Armor", 0, 1)}
      {metal && slider("rust", "Rust", 0, 1)}
    </FieldGroup>
    <FieldGroup title="Look">
      {tint("color", "Color")}
      {tint("belly", "Belly")}
      {look.pattern !== "plain" && tint("marks", "Marks")}
      {tint("iris", "Eyes")}
      <Switch label="Its eyes glow" checked={look.eyes === "glow"} disabled={busy} onChange={(on) => choose({ eyes: on ? "glow" : "calm" })} />
      {has("weapon") && own("cloth", "Cloth", "#6e2a22")}
      {metal && look.coat !== "metal" && own("metal", "Metal", "#8f9297")}
      {has("horns") && own("horn_color", "Horns and claws", "#2f2a25")}
      {has("wings") && look.wings !== "none" && own("wing_color", "Wings", shape.color)}
    </FieldGroup>
  </>;
}
