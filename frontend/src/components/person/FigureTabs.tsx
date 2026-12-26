import type { ReactNode } from "react";
import type { PersonLook } from "../../types";
import { BEARDS, CARRIES, HATS, SKINS, surprise } from "../../lib/people";
import { BROWS, CUTS, tallAt, dyes, FEATURE_NAMES, FEATURES, FOOTWEAR, GLASSES, OUTFITS, ROOTS, styleOf, topOf, type Cut, type Feature, type FeatureGroup, type Figure, type Marks, type OutfitName } from "../../viewport/people/figure";
import { chosen, shapeNow } from "../../viewport/people/recipe";
import { Button } from "../../ui/Button";
import { ColorField, FieldGroup, Select, Slider, Switch } from "../../ui/Field";

/** How somebody looks while they are changed, and how tall they are. */
export type Draft = PersonLook & { tall: number };
export interface Shaping {
  look: Draft;
  /** What the dice of the face are thrown by. */
  face: string;
  busy: boolean;
  /** Shows a look that isn't saved yet. */
  change: (look: Draft) => void;
  /** Saves what is shown. */
  commit: () => void;
}

const percent = (value: number) => Math.round(value * 100);

/** Shared by all tabs: how each of them changes a figure. */
function useShaping({ look, face, busy, change, commit }: Shaping) {
  const now = shapeNow(look, face), figure = look.figure ?? {};
  const put = (next: Partial<Figure>, more: Partial<Draft> = {}) => change({ ...look, ...more, figure: { ...figure, ...next } });
  const pick = (next: Partial<Figure>, more: Partial<Draft> = {}) => { put(next, more); commit(); };
  const marks = (next: Partial<Marks>) => put({ marks: { ...figure.marks, ...next } });
  const feature = (name: Feature) => {
    const { label, ends: [less, more] } = FEATURES[name], value = percent(now.shape[name]);
    return <Slider key={name} label={label} min={name === "earPoint" ? 0 : -100} max={100} step={1} value={value} disabled={busy}
      format={(at) => (at === 0 ? "As usual" : `${Math.abs(at)}% ${at < 0 ? less.toLowerCase() : more.toLowerCase()}`)}
      onChange={(next) => put({ shape: { ...figure.shape, [name]: next / 100 } })} onCommit={commit} />;
  };
  const color = (label: string, name: "hair" | "jacket" | "trim" | "shirt" | "trousers" | "boots" | "hatColor" | "pack" | "skin" | "eyes") => (
    <ColorField key={name} label={label} value={look[name]} disabled={busy} onCommit={commit}
      onChange={(value) => change({ ...look, [name]: value, ...(name === "jacket" && look.shirt === look.jacket ? { shirt: value } : {}) })} />
  );
  return { now, figure, put, pick, marks, feature, color };
}

const group = (name: FeatureGroup) => FEATURE_NAMES.filter((feature) => FEATURES[feature].group === name);

export function BodyTab(props: Shaping) {
  const { look, busy, commit } = props, { now, put, pick, feature } = useShaping(props);
  return <>
    <FieldGroup title="Body">
      <Select label="Sex" value={look.body} options={[{ value: "woman", label: "Woman" }, { value: "man", label: "Man" }]} disabled={busy}
        onChange={(body) => pick({}, { body, ...(body === "woman" ? { beard: "none" } : {}) })} />
      <Slider label="Age" unit="years" min={4} max={100} step={1} value={now.years} disabled={busy} onCommit={commit}
        onChange={(years) => put({ years }, { age: years < 14 ? "child" : years > 64 ? "elder" : "adult", tall: tallAt(years, look.body, look.tall), ...(years < 14 ? { beard: "none" } : {}) })} />
      <Slider label="Height" unit="m" min={0.9} max={2.3} step={0.01} value={look.tall} disabled={busy} onCommit={commit} onChange={(tall) => put({}, { tall })} />
      <Slider label="Weight" min={-100} max={100} step={1} value={percent(now.weight)} disabled={busy} onCommit={commit} format={(at) => (at < 0 ? `${-at}% thinner` : `${at}% heavier`)}
        onChange={(at) => put({ weight: at / 100 })} />
      <Slider label="Muscle" min={0} max={100} step={1} value={percent(now.muscle)} disabled={busy} onCommit={commit} onChange={(at) => put({ muscle: at / 100 })} />
    </FieldGroup>
    <FieldGroup title="Shape">{group("Body").map(feature)}</FieldGroup>
  </>;
}

export function FaceTab(props: Shaping & { onAnother: () => void }) {
  const { busy, onAnother } = props, { figure, pick, feature } = useShaping(props);
  const shaped = Object.keys(figure.shape ?? {}).some((name) => FEATURES[name as Feature].group !== "Body");
  const part = (name: FeatureGroup, title: string = name) => <FieldGroup folded title={title}>{group(name).map(feature)}</FieldGroup>;
  return <>
    <FieldGroup title="Face">
      <div className="editor__actions">
        <Button disabled={busy} onClick={onAnother}>Another face</Button>
        {shaped && <Button kind="quiet" disabled={busy} onClick={() => pick({ shape: Object.fromEntries(Object.entries(figure.shape ?? {}).filter(([name]) => FEATURES[name as Feature].group === "Body")) })}>Undo all shaping</Button>}
      </div>
      <Select label="Family from" value={figure.roots ?? "any"} options={[{ value: "any", label: "As the skin suggests" }, ...ROOTS]} disabled={busy}
        onChange={(roots) => pick({ roots: roots === "any" ? null : roots })} />
      {group("Head").map(feature)}
    </FieldGroup>
    {part("Eyes")}{part("Nose")}{part("Mouth and chin")}{part("Ears and neck")}
  </>;
}

export function HairTab(props: Shaping) {
  const { look, face, busy, commit } = props, { put, pick, color } = useShaping(props), { hair, brows } = chosen(look, face);
  return <FieldGroup title="Hair">
    <Select label="Haircut" value={hair ?? "bald"} options={[{ value: "bald", label: "Bald" }, ...CUTS]} disabled={busy}
      onChange={(cut) => pick({ cut: cut === "bald" ? null : cut as Cut }, { hairstyle: cut === "bald" ? "bald" : styleOf(cut as Cut) })} />
    {color("Hair color", "hair")}
    <Select label="Eyebrows" value={String(brows)} options={BROWS.map(({ value, label }) => ({ value: String(value), label }))} disabled={busy} onChange={(value) => pick({ brows: Number(value) as 1 })} />
    {look.body === "man" && look.age !== "child" && <Select label="Beard" value={look.beard} options={BEARDS} disabled={busy} onChange={(beard) => pick({}, { beard })} />}
    {look.beard === "full" && <Slider label="Beard length" min={0} max={100} step={5} value={percent(look.figure?.beardLength ?? 0)} disabled={busy} onCommit={commit}
      format={(at) => (at ? `${at}% of the way to the chest` : "Short")} onChange={(at) => put({ beardLength: at / 100 })} />}
    {look.beard !== "none" && <ColorField label="Beard color" value={look.figure?.beardColor ?? look.hair} disabled={busy} onCommit={commit} onChange={(beardColor) => put({ beardColor })} />}
  </FieldGroup>;
}

export function ClothesTab(props: Shaping) {
  const { look, face, busy, change, commit } = props, { pick, color } = useShaping(props), { outfit, shoes } = chosen(look, face);
  return <FieldGroup title="Clothes">
    <Select label="Outfit" value={outfit} options={OUTFITS} disabled={busy} onChange={(next: OutfitName) => pick({ outfit: next }, { top: topOf(next) })} />
    {dyes(outfit).map(([slot, label]) => color(`${label} color`, slot))}
    <Select label="Shoes" value={shoes} options={FOOTWEAR} disabled={busy} onChange={(footwear) => pick({ footwear }, { shoes: footwear === "hiking" ? "boots" : "shoes" })} />
    {!/trainers/.test(shoes) && color("Shoe color", "boots")}
    <Select label="Hat" value={look.hat} options={HATS} disabled={busy} onChange={(hat) => pick({}, { hat })} />
    {look.hat !== "none" && color("Hat color", "hatColor")}
    <Select label="Glasses" value={look.figure?.glasses ?? "none"} options={GLASSES} disabled={busy} onChange={(glasses) => pick({ glasses })} />
    <Select label="Carries" value={look.carries} options={CARRIES} disabled={busy} onChange={(carries) => pick({}, { carries })} />
    {look.carries === "pack" && color("Backpack color", "pack")}
    {look.carries === "scarf" && color("Scarf color", "trim")}
    <Button disabled={busy} onClick={() => { change({ ...surprise(look), tall: look.tall }); commit(); }}>Surprise me</Button>
  </FieldGroup>;
}

const SCARS = [{ value: "none", label: "None" }, { value: "cheek", label: "On the cheek" }, { value: "eye", label: "Over an eye" }, { value: "lip", label: "On the lip" }] as const;

export function SkinTab(props: Shaping) {
  const { look, busy, change, commit } = props, { figure, marks, color } = useShaping(props), on = figure.marks ?? {};
  const amount = (label: string, name: "freckles" | "wrinkles" | "stubble" | "dirt") => (
    <Slider key={name} label={label} min={0} max={100} step={5} value={percent(on[name] ?? 0)} disabled={busy} onChange={(at) => marks({ [name]: at / 100 })} onCommit={commit} />
  );
  const paint = (label: string, name: "lipstick" | "shadow" | "paint", first: string): ReactNode => <>
    <Switch label={label} checked={Boolean(on[name])} disabled={busy} onChange={(there) => { marks({ [name]: there ? first : null }); commit(); }} />
    {on[name] && <ColorField label={`${label} color`} value={on[name]} disabled={busy} onChange={(value) => marks({ [name]: value })} onCommit={commit} />}
  </>;
  return <>
    <FieldGroup title="Skin">
      <div className="skins" role="group" aria-label="Skin">
        {SKINS.map(({ skin, lips }, index) => (
          <button type="button" key={skin} className="skins__tone" style={{ background: skin }} aria-label={`Skin tone ${index + 1} of ${SKINS.length}`}
            aria-pressed={look.skin === skin} disabled={busy} onClick={() => { change({ ...look, skin, lips }); commit(); }} />
        ))}
      </div>
      {color("Any other skin color", "skin")}
      {color("Eye color", "eyes")}
      {amount("Freckles", "freckles")}
      {amount("Wrinkles", "wrinkles")}
      {look.body === "man" && look.age !== "child" && look.beard === "none" && amount("Stubble", "stubble")}
      {amount("Dirt", "dirt")}
      <Select label="Scar" value={on.scar ?? "none"} options={SCARS} disabled={busy} onChange={(scar) => { marks({ scar }); commit(); }} />
    </FieldGroup>
    <FieldGroup title="Make-up">
      {paint("Lipstick", "lipstick", "#a3162a")}
      {paint("Eye shadow", "shadow", "#4a3a5a")}
      {paint("Face paint", "paint", "#3978bd")}
    </FieldGroup>
  </>;
}
