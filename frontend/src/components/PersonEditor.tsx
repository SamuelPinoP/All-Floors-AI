import type { PersonLook, SceneObject } from "../types";
import type { EditScene } from "../lib/edits";
import { BEARDS, CARRIES, DOINGS, HAIR, HATS, SHOES, SKINS, surprise, TOPS } from "../lib/people";
import { useDraft } from "../lib/useDraft";
import { Button } from "../ui/Button";
import { ColorField, FieldGroup, Select } from "../ui/Field";
import "./PersonEditor.css";

/** What someone looks like and wears. Colours show while they are picked and are saved when let go. */
export function PersonEditor({ object, person, busy, edit, onTry }: {
  object: SceneObject; person: PersonLook; busy: boolean; edit: EditScene; onTry: (object: SceneObject | null) => void;
}) {
  const save = (look: PersonLook) => edit({ type: "update_object", object_id: object.id, person: look });
  const draft = useDraft(person, (look) => onTry(look && { ...object, color: look.jacket, person: look }), save);
  const look = draft.value;
  const wear = (change: Partial<PersonLook>) => {
    draft.change({ ...look, ...change });
    void draft.commit();
  };
  const color = (label: string, name: "hair" | "jacket" | "trim" | "trousers" | "boots" | "hatColor") => (
    <ColorField label={label} value={look[name]} disabled={busy} onCommit={() => void draft.commit()}
      onChange={(value) => draft.change({ ...look, [name]: value, ...(name === "jacket" && look.shirt === look.jacket ? { shirt: value } : {}) })} />
  );
  return (<>
    <FieldGroup title="Doing">
      <Select label="Now" value={look.doing ?? "stand"} options={DOINGS} disabled={busy} onChange={(doing) => wear({ doing })} />
    </FieldGroup>
    <FieldGroup title="Looks">
      <div className="skins" role="group" aria-label="Skin">
        {SKINS.map(({ skin, lips }, index) => (
          <button type="button" key={skin} className="skins__tone" style={{ background: skin }} aria-label={`Skin tone ${index + 1} of ${SKINS.length}`}
            aria-pressed={look.skin === skin} disabled={busy} onClick={() => wear({ skin, lips })} />
        ))}
      </div>
      <Button disabled={busy} onClick={() => wear({ face: 1 + Math.floor(Math.random() * 999_999) })}>Another face</Button>
      <Select label="Hair" value={look.hairstyle} options={HAIR[look.body]} disabled={busy} onChange={(hairstyle) => wear({ hairstyle })} />
      {look.hairstyle !== "bald" && color("Hair color", "hair")}
      {look.body === "man" && look.age !== "child" && (
        <Select label="Beard" value={look.beard} options={BEARDS} disabled={busy} onChange={(beard) => wear({ beard })} />
      )}
    </FieldGroup>
    <FieldGroup title="Clothes">
      <Select label="Top" value={look.top} options={TOPS} disabled={busy} onChange={(top) => wear({ top, ...(top === "dress" ? { shoes: "shoes" } : {}) })} />
      {color("Top color", "jacket")}
      {color("Details", "trim")}
      {look.top !== "dress" && color("Trousers", "trousers")}
      {look.top !== "dress" && <Select label="Shoes" value={look.shoes} options={SHOES} disabled={busy} onChange={(shoes) => wear({ shoes })} />}
      {color("Shoe color", "boots")}
      <Select label="Hat" value={look.hat} options={HATS} disabled={busy} onChange={(hat) => wear({ hat })} />
      {look.hat !== "none" && color("Hat color", "hatColor")}
      <Select label="Carries" value={look.carries} options={CARRIES} disabled={busy} onChange={(carries) => wear({ carries })} />
      <Button disabled={busy} onClick={() => wear(surprise(look))}>Surprise me</Button>
    </FieldGroup>
  </>);
}
