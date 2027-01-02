import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { GOES, living, objectOf, SHOWN, type Shown, type Thing } from "../engine/things";
import { isCreature } from "../lib/creatures";
import { addables, createdThings, type Addable } from "../lib/starters";
import { LEAST, MOST, painted, sendable, sized, takesColour, thingFrom } from "../lib/things";
import { usePortraits, type Portrait } from "../lib/usePortraits";
import type { LibraryAsset, SceneObject } from "../types";
import { Button } from "../ui/Button";
import { ColorField, FieldGroup, Select, Slider } from "../ui/Field";
import { CreatureEditor } from "./CreatureEditor";
import "./panels/LibraryPanel.css";

const WAYS: Record<Thing["goes"], string> = { throw: "From your hands, thrown", fall: "From the sky", rise: "Out of the ground", drive: "Over the ground, straight ahead" };
const STUFF: Record<Shown, string> = { itself: "What it is", ghost: "A ghost of it", ice: "Ice", fire: "Glowing coal, on fire", stone: "Stone" };
/** Pictures that are shown before somebody searches. */
const FEW = 9;
const HERE = "here:";

/** Which model a spell sends, how large it is, how it comes and what it's made of. */
export function ThingEditor({ thing, busy, objects, draw, onChange, onCommit, onChoose }: {
  thing: Thing; busy: boolean; objects: readonly SceneObject[];
  /** Draws something the way the world would show it. */
  draw: (thing: SceneObject) => Portrait;
  onChange: (thing: Thing) => void; onCommit: () => void; onChoose: (thing: Thing) => void;
}) {
  const [picks, setPicks] = useState(false), [query, setQuery] = useState(""), [offered, setOffered] = useState<{ starters: LibraryAsset[]; created: LibraryAsset[] } | null>(null), [trouble, setTrouble] = useState("");
  const wanted = picks && !offered;
  useEffect(() => {
    if (!wanted) return;
    let here = true;
    Promise.all([api.starters(), api.created()]).then(([{ starters }, { created }]) => { if (here) setOffered({ starters, created }); })
      .catch((cause: Error) => { if (here) setTrouble(cause.message); });
    return () => { here = false; };
  }, [wanted]);
  const all = useMemo<Addable[]>(() => !picks ? [] : [
    ...sendable(objects).map((object): Addable => ({ id: `${HERE}${object.id}`, label: object.label, group: "In this world", thing: { ...object, position: [0, 0, 0], rotation_y: 0, parts: undefined }, look: `${HERE}${JSON.stringify([object.size, object.color, object.asset?.params, object.asset?.materials])}` })),
    ...createdThings(offered?.created ?? []), ...addables(offered?.starters ?? [], [], []),
  ].filter(({ thing: shown }) => shown), [picks, objects, offered]);
  const found = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean), fit = all.filter(({ label, group }) => words.every((word) => `${label} ${group}`.toLowerCase().includes(word)));
    return words.length ? fit.slice(0, 30) : fit.slice(0, Math.max(FEW, fit.filter(({ group }) => group === "In this world").length > FEW ? FEW * 2 : FEW));
  }, [all, query]);
  const picture = usePortraits(found, draw), long = Math.max(...thing.size), home = objectOf(thing);

  return <>
    <FieldGroup title={thing.label} hint="The model that this spell sends.">
      {!picks && <Button disabled={busy} onClick={() => setPicks(true)}>Choose another model</Button>}
      {picks && <>
        <input className="field__input" type="search" aria-label="Search a model for this spell" placeholder="Search models" autoFocus value={query} onChange={(event) => setQuery(event.target.value)} />
        {trouble && <p className="editor__note" role="alert">{trouble}</p>}
        <div className="library__grid" role="group" aria-label="Models">
          {found.map((item) => <div key={item.id} className="library__item"><button type="button" className="library__card" title={item.label} aria-label={`Send ${item.label}`} disabled={busy}
            onClick={() => { setPicks(false); setQuery(""); onChoose(thingFrom(item.thing!, thing)); }}>
            <span className="library__picture">{picture(item.id) && <img className="library__image" draggable={false} alt="" src={picture(item.id)} />}</span>
            <span className="library__name">{item.label}</span>
          </button></div>)}
        </div>
        {offered && !found.length && <p className="editor__note">Nothing found. Try another word, or make a model from a picture under Add.</p>}
        <Button kind="quiet" onClick={() => { setPicks(false); setQuery(""); }}>Keep {thing.label}</Button>
      </>}
      <Slider label="Longest side" unit="m" min={LEAST} max={MOST} step={0.1} value={Number(long.toFixed(2))} disabled={busy} onChange={(metres) => onChange(sized(thing, metres))} onCommit={onCommit} />
      <Select label="Comes" value={thing.goes} options={GOES.map((value) => ({ value, label: WAYS[value] }))} disabled={busy} onChange={(goes) => onChoose({ ...thing, goes })} />
      <Select label="Made of" value={thing.shown} options={SHOWN.map((value) => ({ value, label: STUFF[value] }))} disabled={busy} onChange={(shown) => onChoose({ ...thing, shown })} />
      {!isCreature(home) && takesColour(thing) && (thing.shown === "itself" || thing.shown === "ghost") && <ColorField label="Color" value={thing.body.color} disabled={busy} onChange={(color) => onChange(painted(thing, color))} onCommit={onCommit} />}
    </FieldGroup>
    {living(thing) && isCreature(home) && <CreatureEditor object={home} busy={busy} onTry={() => {}} own={{ kinds: [], turn: () => {}, keep: (object) => onChoose({ ...thing, body: { ...thing.body, color: object.color, asset: object.asset } }) }} />}
  </>;
}
