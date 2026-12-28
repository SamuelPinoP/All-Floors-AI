import type { PersonLook, SceneObject, Preview } from "../types";
import { useEffect, useState } from "react";
import type { EditScene } from "../lib/edits";
import type { WorldBrush } from "./Viewport";
import { groundHeight } from "../viewport/playWorld";
import { DOINGS, ENDS, LONGEST_ROUTE } from "../lib/people";
import { useDraft } from "../lib/useDraft";
import { sayAloud, stopTalking, watchVoices } from "../lib/voices";
import { Button, IconButton } from "../ui/Button";
import { FieldGroup, Select, Slider, TextField } from "../ui/Field";
import { Tabs } from "../ui/Panel";
import { faceOf } from "../viewport/people/crowd";
import { BodyTab, ClothesTab, FaceTab, HairTab, SkinTab, type Draft } from "./person/FigureTabs";
import { Trash } from "./Icons";
import "./Editor.css";
import "./PersonEditor.css";

const TELLS = [
  { part: "about", label: "About them", hint: "Keeps the mill with her brother", longest: 500 },
  { part: "wants", label: "What they want", hint: "To see the sea once", longest: 240 },
  { part: "manner", label: "How they talk", hint: "Dry and short", longest: 160 },
] as const;

type Tab = "body" | "face" | "hair" | "clothes" | "skin" | "life";
const TABS: readonly { id: Tab; label: string; near: "face" | "body" | null }[] = [
  { id: "body", label: "Body", near: "body" }, { id: "face", label: "Face", near: "face" }, { id: "hair", label: "Hair", near: "face" },
  { id: "clothes", label: "Clothes", near: "body" }, { id: "skin", label: "Skin", near: "face" }, { id: "life", label: "Life", near: null },
];

const SIDES = [{ value: "none", label: "Stays out of it" }, { value: "follow", label: "Follows you and fights" }, { value: "guard", label: "Guards this place" }] as const;

/** Whether somebody fights at the player's side, and how well. */
function SideEditor({ object, busy, edit }: { object: SceneObject; busy: boolean; edit: EditScene }) {
  const { ally: saved, ...others } = object.parts ?? {};
  const draft = useDraft(saved ?? null, () => {}, (ally) => edit({ type: "set_parts", object_ids: [object.id], parts: ally ? { ...others, ally } : Object.keys(others).length ? others : null })), ally = draft.value;
  return <FieldGroup title="In a fight" hint={ally ? "They go for enemies near you or near their place, and enemies may go for them. Spells for allies help them." : undefined}>
    <Select label="At your side" value={ally ? ally.stays ?? "follow" : "none"} options={SIDES} disabled={busy} onChange={(stays) => void draft.choose(stays === "none" ? null : { ...ally, stays })} />
    {ally && <>
      <Slider label="Health" min={10} max={1000} step={10} value={ally.health ?? 100} onChange={(health) => draft.change({ ...ally, health })} onCommit={() => void draft.commit()} />
      <Slider label="Health a blow takes" min={0} max={200} step={1} value={ally.strength ?? 12} onChange={(strength) => draft.change({ ...ally, strength })} onCommit={() => void draft.commit()} />
    </>}
  </FieldGroup>;
}

/** Everything about somebody: say it in words, or shape it by hand. It shows while it changes and is saved when let go. */
export function PersonEditor({ object, person, terrain, busy, edit, onTry, onBrush, onRegard, onSay }: {
  object: SceneObject; person: PersonLook; terrain: Preview["terrain"]; busy: boolean; edit: EditScene; onTry: (object: SceneObject | null) => void;
  onBrush: (brush: WorldBrush | null) => void;
  /** Goes in front of their face, or of all of them. */
  onRegard: (part: "face" | "body") => void;
  /** Says something about them in the chat. */
  onSay: (message: string) => void | Promise<void>;
}) {
  const [width, height, depth] = object.size;
  const draft = useDraft<Draft>({ ...person, tall: height }, (now) => {
    if (!now) return onTry(null);
    const { tall, ...look } = now;
    onTry({ ...object, color: look.jacket, person: look, size: [width, tall, depth] });
  }, ({ tall, ...look }) => edit({ type: "update_object", object_id: object.id, person: look, ...(tall !== height ? { size: [width, tall, depth] as [number, number, number] } : {}) }));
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
  const [tab, setTab] = useState<Tab>("body"), [words, setWords] = useState("");
  const ask = () => {
    if (!words.trim() || busy) return;
    void onSay(words.trim());
    setWords("");
  };
  const shaping = { look, face: faceOf({ id: object.id, person: look }), busy, change: draft.change, commit: () => void draft.commit() };
  const life = <>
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
    <SideEditor key={object.id} object={object} busy={busy} edit={edit} />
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
  </>;
  return (<>
    <FieldGroup title="Describe a change">
      <TextField label="In your own words" placeholder="Older, with a big nose and a red coat" maxLength={600} disabled={busy} value={words} onChange={setWords}
        onKeyDown={(event) => { if (event.key === "Enter") ask(); }} />
      <div className="editor__actions">
        <Button kind="main" disabled={busy || !words.trim()} onClick={ask}>Change them</Button>
        <Button disabled={busy} title="Makes another person from the same words" onClick={() => void onSay("Make a different one")}>Somebody else</Button>
      </div>
      {person.described && <p className="editor__note">Made from: {person.described}</p>}
    </FieldGroup>
    <Tabs label="What to change" value={tab} tabs={TABS} onChange={(next) => {
      setTab(next);
      setDrawing(false);
      const near = TABS.find(({ id }) => id === next)?.near;
      if (near) onRegard(near);
    }} />
    {tab === "body" && <BodyTab {...shaping} />}
    {tab === "face" && <FaceTab {...shaping} onAnother={() => wear({ face: 1 + Math.floor(Math.random() * 999_999) })} />}
    {tab === "hair" && <HairTab {...shaping} />}
    {tab === "clothes" && <ClothesTab {...shaping} />}
    {tab === "skin" && <SkinTab {...shaping} />}
    {tab === "life" && life}
  </>);
}
