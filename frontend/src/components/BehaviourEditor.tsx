import { useCallback, useState } from "react";
import type { Action, Parts, Rule } from "../engine/parts";
import type { EditScene } from "../lib/edits";
import type { Preview, SceneObject } from "../types";
import { soundsLike } from "../engine/foes";
import { listen } from "../sound/listen";
import { FoeEditor } from "./FoeEditor";
import { PracticeGround, type Shows } from "./PracticeGround";
import { ACTS, behaviourOf, behavioursOf, fitting, LASTING, NOISES, needsDistance, needsObject, needsText, readyRule, stays, WHENS, type Behaviour } from "../lib/behaviours";
import { Button, IconButton } from "../ui/Button";
import { ColorField, NumberField, Select, TextField, VectorField } from "../ui/Field";
import { Play, Plus, Trash } from "./Icons";
import "./BehaviourEditor.css";

const SELF = "";

/** A number that is saved when the person leaves it, and goes back to what was there when it isn't one. */
function Amount({ label, unit, value, min = 0, max, disabled, onSave }: {
  label: string; unit?: string; value: number; min?: number; max: number; disabled?: boolean; onSave: (value: number) => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  return <NumberField label={label} unit={unit} step="any" value={typed ?? String(Number(value.toFixed(2)))} disabled={disabled} onChange={setTyped}
    onCommit={() => {
      const next = Number(typed);
      setTyped(null);
      if (typed !== null && typed.trim() && Number.isFinite(next) && next !== value) onSave(Math.min(max, Math.max(min, next)));
    }} />;
}

function Words({ label, value, max = 240, disabled, onSave }: { label: string; value: string; max?: number; disabled?: boolean; onSave: (value: string) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  const commit = () => {
    const next = typed?.trim();
    setTyped(null);
    if (next && next !== value) onSave(next);
  };
  return <TextField label={label} value={typed ?? value} maxLength={max} readOnly={disabled} onChange={setTyped} onBlur={commit}
    onKeyDown={(event) => { if (event.key === "Enter") commit(); }} />;
}

/** What trying an enemy beside its settings takes: the world it is in, how loud that is, and its model as a file. */
export interface Trial { preview: Preview; volume: number; file: (thing: SceneObject) => Promise<Blob>; /** Plays the world, and begins in front of it. */ meet: (id: string) => void }

/** An enemy that fights beside its settings, once somebody wants to see it. Drawing it takes the graphics card's time, so it doesn't start by itself. */
function TryFoe({ object, trial: { preview, volume, file, meet }, busy }: { object: SceneObject; trial: Trial; busy: boolean }) {
  const [open, setOpen] = useState(false), shows = useCallback<Shows>((ground) => ground.fight(object, file), [object, file]);
  return <>
    {open && <PracticeGround shows={shows} label={`${object.label} fights, again and again`} preview={preview} volume={volume} />}
    <div className="editor__actions">
      <Button aria-pressed={open} onClick={() => setOpen(!open)}>{open ? "Stop trying it" : "Try it here"}</Button>
      <Button disabled={busy} onClick={() => meet(object.id)}>Meet it in Play</Button>
    </div>
  </>;
}

/** What an object does in Play: a ready-made behaviour, its numbers, and rules of one's own. */
export function BehaviourEditor({ object, objects, busy, edit, trial }: { object: SceneObject; objects: SceneObject[]; busy: boolean; edit: EditScene; trial?: Trial }) {
  const parts: Parts = object.parts ?? {}, now = behaviourOf(object.parts), { motion, light, item, body, sound, foe, rules = [] } = parts;
  const [vector, setVector] = useState<string[] | null>(null);
  const [colour, setColour] = useState<string | null>(null);
  const others = objects.filter(({ id }) => id !== object.id);
  const save = (next: Parts) => void edit({ type: "set_parts", object_ids: [object.id], parts: next });
  const setMotion = (change: Partial<NonNullable<Parts["motion"]>>) => save({ ...parts, motion: { ...motion!, ...change } });
  const setLight = (change: Partial<NonNullable<Parts["light"]>>) => save({ ...parts, light: { ...light, ...change } });
  const setItem = (change: Partial<NonNullable<Parts["item"]>>) => save({ ...parts, item: { ...item, ...change } });
  const setBody = (change: Partial<NonNullable<Parts["body"]>>) => save({ ...parts, body: { ...body, ...change } });
  const setSound = (change: Partial<NonNullable<Parts["sound"]>>) => save({ ...parts, sound: { ...sound, ...change } });
  const setFoe = (change: Partial<NonNullable<Parts["foe"]>>) => save({ ...parts, foe: { ...foe, ...change } });
  const setRules = (next: Rule[]) => save({ ...parts, rules: next.map(readyRule) });

  function choose(behaviour: Behaviour) {
    if (behaviour === "own" || behaviour === now) return;
    void edit({ type: "give_behaviour", object_ids: [object.id], behaviour });
  }

  return <>
    <Select label="What it does" value={now} disabled={busy} onChange={choose}
      options={[...behavioursOf(object), ...(now === "own" ? [{ value: "own" as const, label: "What its rules say" }] : [])]} />

    {motion?.way === "slide" && (
      <VectorField label="Goes this far (m)" values={vector ?? (motion.by ?? [0, 0, 0]).map(String)} disabled={busy}
        onChange={(index, value) => setVector((vector ?? (motion.by ?? [0, 0, 0]).map(String)).map((old, i) => (i === index ? value : old)))}
        onCommit={() => {
          const by = vector?.map(Number) as [number, number, number] | undefined;
          setVector(null);
          if (by?.every(Number.isFinite) && by.some(Boolean) && String(by) !== String(motion.by)) setMotion({ by });
        }} />
    )}
    {motion && (
      <div className="rule__pair">
        {motion.way === "swing" && <Amount label="Opens" unit="°" value={motion.angle ?? 100} min={-180} max={180} disabled={busy} onSave={(angle) => setMotion({ angle })} />}
        <Amount label={motion.way === "spin" ? "One turn" : "Takes"} unit="s" value={motion.seconds ?? 1} min={0.1} max={600} disabled={busy} onSave={(seconds) => setMotion({ seconds })} />
        {motion.way === "slide" && motion.always && <Amount label="Waits" unit="s" value={motion.wait ?? 0} max={600} disabled={busy} onSave={(wait) => setMotion({ wait })} />}
      </div>
    )}
    {motion?.way === "swing" && (
      <Select label="Hinges" value={motion.hinge ?? "left"} disabled={busy} onChange={(hinge) => setMotion({ hinge })}
        options={[{ value: "left", label: "On its left" }, { value: "right", label: "On its right" }]} />
    )}
    {light && <>
      <ColorField label="Light" value={colour ?? light.color ?? "#ffd49a"} onChange={setColour} onCommit={() => { if (colour) setLight({ color: colour }); setColour(null); }} />
      <div className="rule__pair">
        <Amount label="Shines" unit="m" value={light.reach ?? 12} min={1} max={60} disabled={busy} onSave={(reach) => setLight({ reach })} />
        <Amount label="Brightness" value={light.power ?? 1} min={0.05} max={10} disabled={busy} onSave={(power) => setLight({ power })} />
      </div>
    </>}
    {body && <>
      <div className="rule__pair">
        <Amount label="Weighs" unit="kg" value={body.weight ?? 20} min={0.05} max={100000} disabled={busy} onSave={(weight) => setBody({ weight })} />
        <Amount label="Bounces" unit="%" value={(body.bounce ?? 0.05) * 100} max={95} disabled={busy} onSave={(bounce) => setBody({ bounce: bounce / 100 })} />
      </div>
      <Select label="Rolls like" value={body.shape ?? "box"} disabled={busy} onChange={(shape) => setBody({ shape })}
        options={[{ value: "box", label: "A box: it doesn't roll" }, { value: "barrel", label: "A barrel" }, { value: "ball", label: "A ball" }]} />
    </>}
    {foe && <>
      {trial && <TryFoe object={object} trial={trial} busy={busy} />}
      <div className="rule__pair">
        <Amount label="Health" value={foe.health ?? 300} min={1} max={100000} disabled={busy} onSave={(health) => setFoe({ health })} />
        <Amount label="A blow takes" unit="%" value={foe.strength ?? 18} max={1000} disabled={busy} onSave={(strength) => setFoe({ strength })} />
      </div>
      <div className="rule__pair">
        <Amount label="Its speed" unit="m/s" value={foe.speed ?? 1.7} max={8} disabled={busy} onSave={(speed) => setFoe({ speed })} />
        <Amount label="Sees you from" unit="m" value={foe.notice ?? 22} max={200} disabled={busy} onSave={(notice) => setFoe({ notice })} />
      </div>
      <Amount label="Stays this far away (0 comes close)" unit="m" value={foe.keeps ?? 0} max={40} disabled={busy} onSave={(keeps) => setFoe({ keeps })} />
      <Amount label="Hears you walk from" unit="m" value={foe.hears ?? 0} max={200} disabled={busy} onSave={(hears) => setFoe({ hears })} />
      <FoeEditor foe={foe} sounds={soundsLike(object)} busy={busy} onChange={setFoe} />
    </>}
    {item && (
      <div className="rule__pair">
        <Words label="Name" value={item.name ?? "Coin"} max={40} disabled={busy} onSave={(name) => setItem({ name })} />
        <Amount label="Worth" value={item.worth ?? 1} min={1} max={1000} disabled={busy} onSave={(worth) => setItem({ worth: Math.round(worth) })} />
      </div>
    )}

    {sound && <>
      <div className="rule__row">
        <Select label="Sounds like" value={sound.name ?? "fire"} disabled={busy} onChange={(name) => (name === "none" ? save({ ...parts, sound: undefined }) : setSound({ name }))}
          options={[...LASTING, { value: "none", label: "No sound" }]} />
        <IconButton label="Listen" onClick={() => listen(sound.name ?? "fire")}><Play size={14} /></IconButton>
      </div>
      <div className="rule__pair">
        <Amount label="Volume" unit="%" value={(sound.volume ?? 1) * 100} min={5} max={200} disabled={busy} onSave={(volume) => setSound({ volume: volume / 100 })} />
        <Amount label="Heard up to" unit="m" value={sound.reach ?? 20} min={1} max={200} disabled={busy} onSave={(reach) => setSound({ reach })} />
      </div>
    </>}

    {rules.map((rule, index) => (
      <RuleCard key={index} rule={rule} number={index + 1} object={object} others={others} busy={busy}
        onSave={(next) => setRules(next ? rules.map((old, i) => (i === index ? next : old)) : rules.filter((_, i) => i !== index))} />
    ))}
    <Button disabled={busy || rules.length >= 24} onClick={() => setRules([...rules, { when: "near", within: 3, do: [{ act: "say", text: "Hello!" }] }])}>
      <Plus size={14} /> Add a rule
    </Button>
    {!stays(object) && !light && (
      <Button disabled={busy} onClick={() => setLight({ on: rules.every(({ do: acts }) => acts.every(({ act }) => act !== "light_on")) })}><Plus size={14} /> Add a light</Button>
    )}
    {!sound && <Button disabled={busy} onClick={() => setSound({ name: "fire" })}><Plus size={14} /> Add a sound</Button>}
  </>;
}

/** One rule: when something happens, do these things. */
function RuleCard({ rule, number, object, others, busy, onSave }: {
  rule: Rule; number: number; object: SceneObject; others: SceneObject[]; busy: boolean; onSave: (rule: Rule | null) => void;
}) {
  const setAct = (index: number, next: Action | null) => onSave({ ...rule, do: next ? rule.do.map((old, i) => (i === index ? next : old)) : rule.do.filter((_, i) => i !== index) });
  return (
    <div className="rule" role="group" aria-label={`Rule ${number}`}>
      <div className="rule__head">Rule {number}<IconButton label={`Remove rule ${number}`} disabled={busy} onClick={() => onSave(null)}><Trash size={14} /></IconButton></div>
      <Select label="When" value={rule.when} options={WHENS} disabled={busy} onChange={(when) => onSave({ ...rule, when })} />
      {rule.when === "signal" && <Words label="Signal" value={rule.signal ?? ""} max={40} disabled={busy} onSave={(signal) => onSave({ ...rule, signal })} />}
      <div className="rule__pair">
        {needsDistance(rule.when) && <Amount label="Closer than" unit="m" value={rule.within ?? 3} min={0.2} max={200} disabled={busy} onSave={(within) => onSave({ ...rule, within })} />}
        {rule.when === "every" && <Amount label="Every" unit="s" value={rule.seconds ?? 5} min={0.1} max={600} disabled={busy} onSave={(seconds) => onSave({ ...rule, seconds })} />}
        <Amount label="Needs picked up" value={rule.needs ?? 0} max={100000} disabled={busy} onSave={(needs) => onSave({ ...rule, needs: Math.round(needs) })} />
      </div>
      <Select label="How often" value={rule.once ? "once" : "each"} disabled={busy} onChange={(value) => onSave({ ...rule, once: value === "once" })}
        options={[{ value: "each", label: "Every time" }, { value: "once", label: "Only the first time" }]} />
      {rule.do.map((action, index) => {
        const targets = needsObject(action.act) ? fitting(action.act, others) : [];
        return (
          <div className="rule__act" key={index}>
            <div className="rule__row">
              <Select label={index ? "And then" : "Do this"} value={action.act} options={ACTS} disabled={busy} onChange={(act) => setAct(index, { ...action, act, object: undefined })} />
              {rule.do.length > 1 && <IconButton label="Remove this step" disabled={busy} onClick={() => setAct(index, null)}><Trash size={14} /></IconButton>}
            </div>
            {needsObject(action.act) && (
              <Select label={action.act === "play" ? "Heard from" : "Which one"} value={action.object ?? SELF} disabled={busy} onChange={(id) => setAct(index, { ...action, object: id || undefined })}
                options={[{ value: SELF, label: `${object.label} (this one)` }, ...targets.map(({ id, label }) => ({ value: id, label }))]} />
            )}
            {action.act === "play" && (
              <div className="rule__row">
                <Select label="Which sound" value={action.sound ?? "bell"} options={NOISES} disabled={busy} onChange={(sound) => setAct(index, { ...action, sound })} />
                <IconButton label="Listen" onClick={() => listen(action.sound ?? "bell")}><Play size={14} /></IconButton>
              </div>
            )}
            {needsText(action.act) && <Words label={action.act === "signal" ? "Signal" : "Words"} value={action.text ?? ""} max={action.act === "signal" ? 40 : 240} disabled={busy} onSave={(text) => setAct(index, { ...action, text })} />}
            <Amount label="After" unit="s" value={action.after ?? 0} max={600} disabled={busy} onSave={(after) => setAct(index, { ...action, after })} />
          </div>
        );
      })}
      <Button kind="quiet" disabled={busy || rule.do.length >= 12} onClick={() => onSave({ ...rule, do: [...rule.do, { act: "say", text: "Hello!" }] })}><Plus size={14} /> And then…</Button>
    </div>
  );
}
