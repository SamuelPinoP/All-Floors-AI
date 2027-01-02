import type { Effect, Helper } from "../engine/spells";
import { bodyOf, OTHERS } from "../engine/allies";
import { KIND_NAMES } from "../lib/creatures";
import type { SceneObject } from "../types";
import { ColorField, FieldGroup, Select, Slider } from "../ui/Field";
import { CreatureEditor } from "./CreatureEditor";

/** How many a spell can call at once. `backend/app/services/spell_helpers.py` has the same. */
export const MOST_HELPERS = 4;
const KINDS = [...KIND_NAMES, { value: "golem", label: "Stone golem" }, { value: "wraith", label: "Wraith" }].sort((a, b) => a.label.localeCompare(b.label));
const FIGHTS: { value: Helper["fights"]; label: string }[] = [
  { value: "close", label: "Runs up and strikes" }, { value: "arrows", label: "Shoots arrows" }, { value: "fire", label: "Casts fire" }, { value: "ice", label: "Casts ice" },
  { value: "lightning", label: "Casts lightning" }, { value: "stone", label: "Throws rocks" },
];

/** A helper with the looks of a creature that was changed by hand. */
const lookingLike = (helper: Helper, { asset }: SceneObject): Helper => {
  const { params, materials: { body, trim, glass, glow } } = asset!;
  return { ...helper, color: body, look: { ...params as unknown as Helper["look"], belly: trim, marks: glass, iris: glow } };
};

/** Who a spell calls: what they are, how many come, and how they fight. */
export function HelperEditor({ effect, helper, busy, onChange, onCommit, onChoose }: {
  effect: Effect; helper: Helper; busy: boolean; onChange: (effect: Effect) => void; onCommit: () => void; onChoose: (effect: Effect) => void;
}) {
  const { look: { kind }, size, count, strength, speed, fights, color } = helper, put = (values: Partial<Helper>): Effect => ({ ...effect, helper: { ...helper, ...values } });
  // Another kind comes with its own size, colours, health and ways. The server knows them.
  const turn = (next: string) => onChoose({ ...effect, much: 0, helper: { look: { kind: next }, count } as Helper });
  const tall = (height: number) => size.map((each) => Number((each * height / size[1]).toFixed(2))) as Helper["size"];
  const made = !OTHERS.includes(kind);
  return <div className="spells__helper">
    <FieldGroup title="Who comes">
      <Slider label="How many" min={1} max={MOST_HELPERS} step={1} value={count} disabled={busy} onChange={(many) => onChange(put({ count: many }))} onCommit={onCommit} />
      <Slider label="Height" unit="m" min={0.3} max={Math.max(12, size[1])} step={0.05} value={size[1]} disabled={busy} onChange={(height) => onChange(put({ size: tall(height) }))} onCommit={onCommit} />
      <Select label="Fights" value={fights} options={FIGHTS} disabled={busy} onChange={(how) => onChoose(put({ fights: how }))} />
      <Slider label="Health each blow takes" min={0} max={Math.max(200, strength)} step={1} value={strength} disabled={busy} onChange={(harm) => onChange(put({ strength: harm }))} onCommit={onCommit} />
      <Slider label="Speed" unit="m/s" min={0.5} max={8} step={0.1} value={speed} disabled={busy} onChange={(pace) => onChange(put({ speed: pace }))} onCommit={onCommit} />
      {!made && <Select label="Kind" value={kind} options={KINDS} disabled={busy} onChange={turn} />}
      {!made && <ColorField label="Color" value={color} disabled={busy} onChange={(value) => onChange(put({ color: value }))} onCommit={onCommit} />}
      {!made && <ColorField label="What glows in it" value={helper.look.iris} disabled={busy} onChange={(iris) => onChange(put({ look: { ...helper.look, iris, belly: iris } }))} onCommit={onCommit} />}
    </FieldGroup>
    {made && <CreatureEditor key={kind} object={bodyOf(helper)} busy={busy} onTry={() => {}} own={{ kinds: KINDS, turn, keep: (object) => onChoose({ ...effect, helper: lookingLike(helper, object) }) }} />}
  </div>;
}
