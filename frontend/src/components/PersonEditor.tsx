import type { PersonLook, SceneObject, Preview } from "../types";
import { useEffect, useState } from "react";
import type { EditScene } from "../lib/edits";
import type { WorldBrush } from "./Viewport";
import { groundHeight } from "../viewport/playWorld";
import { BEARDS, CARRIES, DOINGS, ENDS, HAIR, HATS, LONGEST_ROUTE, SHOES, SKINS, surprise, TOPS } from "../lib/people";
import { useDraft } from "../lib/useDraft";
import { sayAloud, stopTalking, watchVoices } from "../lib/voices";
import { Button, IconButton } from "../ui/Button";
import { ColorField, FieldGroup, Select, TextField } from "../ui/Field";
import { Trash } from "./Icons";
import "./Editor.css";
import "./PersonEditor.css";

const TELLS = [
  { part: "about", label: "About them", hint: "Keeps the mill with her brother", longest: 500 },
  { part: "wants", label: "What they want", hint: "To see the sea once", longest: 240 },
  { part: "manner", label: "How they talk", hint: "Dry and short", longest: 160 },
] as const;

/** What someone looks like and wears. Colours show while they are picked and are saved when let go. */
export function PersonEditor({ object, person, terrain, busy, edit, onTry, onBrush }: {
  object: SceneObject; person: PersonLook; terrain: Preview["terrain"]; busy: boolean; edit: EditScene; onTry: (object: SceneObject | null) => void;
  onBrush: (brush: WorldBrush | null) => void;
}) {
  const save = (look: PersonLook) => edit({ type: "update_object", object_id: object.id, person: look });
  const draft = useDraft(person, (look) => onTry(look && { ...object, color: look.jacket, person: look }), save);
  const look = draft.value;
  const wear = (change: Partial<PersonLook>) => {
    draft.change({ ...look, ...change });
    void draft.commit();
  };
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  useEffect(() => watchVoices(setVoices), []);
  useEffect(() => stopTalking, [object.id]);
  const tell = (change: Partial<NonNullable<PersonLook["persona"]>>) => ({ ...look, persona: { about: "", wants: "", manner: "", ...look.persona, ...change } });
  const [drawing, setDrawing] = useState(false), route = look.route ?? [];
  useEffect(() => {
    if (!drawing) return;
    onBrush({
      kind: "points", radius: 0.6, spots: route.map(([x, z]) => [x, groundHeight(terrain, x, z), z]),
      onStroke: ([[x, z]]) => {
        if (route.length < LONGEST_ROUTE) draft.change({ ...look, route: [...route, [Number(x.toFixed(2)), Number(z.toFixed(2))]] });
      },
    });
  });
  useEffect(() => {
    if (drawing) return () => onBrush(null);
  }, [drawing, onBrush]);
  const color = (label: string, name: "hair" | "jacket" | "trim" | "trousers" | "boots" | "hatColor") => (
    <ColorField label={label} value={look[name]} disabled={busy} onCommit={() => void draft.commit()}
      onChange={(value) => draft.change({ ...look, [name]: value, ...(name === "jacket" && look.shirt === look.jacket ? { shirt: value } : {}) })} />
  );
  return (<>
    <FieldGroup title="Doing">
      <Select label="Now" value={look.doing ?? "stand"} options={DOINGS} disabled={busy} onChange={(doing) => {
        setDrawing(false);
        wear({ doing });
        // Someone without a route gets one drawn at once.
        if (doing === "walk" && !route.length) setDrawing(true);
      }} />
      {look.doing === "stroll" && <p className="editor__note">Walks here and there around this place in Play.</p>}
      {look.doing === "walk" && <>
        <p className="editor__note">{drawing ? "Click the ground where they should go, one stop after another. The right button turns the view."
          : route.length ? "Walks this route in Play, round whatever is in the way." : "They have nowhere to go yet."}</p>
        {route.map(([x, z], i) => <div className="route" key={i}>
          <span>Stop {i + 1}</span><span className="route__place">{x.toFixed(1)}, {z.toFixed(1)} m</span>
          <IconButton label={`Remove stop ${i + 1}`} tip="left" disabled={busy} onClick={() => wear({ route: route.filter((_, j) => i !== j) })}><Trash size={14} /></IconButton>
        </div>)}
        <div className="editor__actions">
          {drawing ? <Button kind="main" disabled={busy} onClick={() => { setDrawing(false); void draft.commit(); }}>Done</Button>
            : <Button disabled={busy || route.length >= LONGEST_ROUTE} onClick={() => setDrawing(true)}>Add stops</Button>}
        </div>
        <Select label="At the last stop" value={look.route_ends ?? "back"} options={ENDS} disabled={busy} onChange={(route_ends) => wear({ route_ends })} />
      </>}
    </FieldGroup>
    <FieldGroup title="Character">
      <p className="editor__note">Walk up to them in Play and press E to talk. What you leave empty, they make up from where they live.</p>
      {TELLS.map(({ part, label, hint, longest }) => (
        <TextField key={part} label={label} placeholder={hint} maxLength={longest} disabled={busy} value={look.persona?.[part] ?? ""}
          onChange={(text) => draft.change(tell({ [part]: text }))}
          onBlur={() => void draft.commit()} onKeyDown={(event) => { if (event.key === "Enter") void draft.commit(); }} />
      ))}
      {voices.length ? <>
        <Select label="Voice" value={look.persona?.voice ?? ""} disabled={busy} onChange={(voice) => {
          wear(tell({ voice }));
          sayAloud(`Hello! I'm ${object.label}.`, object.id, tell({ voice }), () => {});
        }} options={[{ value: "", label: "One that suits them" }, ...voices.map(({ name }) => ({ value: name, label: name.replace(/^Microsoft /, "") }))]} />
        <Button onClick={() => sayAloud(`Hello! I'm ${object.label}.`, object.id, look, () => {})}>Hear them</Button>
      </> : <p className="editor__note">This PC has no voices that work without the internet, so they answer in writing.</p>}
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
