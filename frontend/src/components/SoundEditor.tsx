import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { hearCut, hushListening } from "../sound/listen";
import { peaksOf } from "../sound/wave";
import type { SoundFile, Take } from "../types";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Slider, TextField } from "../ui/Field";
import { Play } from "./Icons";
import "./SoundEditor.css";

const COLUMNS = 300, TALL = 100;

/** Choose which part of a recording is heard, and how it begins and ends. The file itself stays as it is. */
export function SoundEditor({ what, sound, take, about, isNew, round, volume, onSave, onClose }: {
  /** What it will be heard as, such as "steps on grass". */
  what: string; sound: AudioBuffer; take: Omit<Take, "file">; about: SoundFile; isNew: boolean;
  /** Seconds over which its end runs into its beginning, for what goes on and on. */
  round?: number; volume: number;
  onSave: (take: Omit<Take, "file">, about: SoundFile) => Promise<unknown>; onClose: () => void;
}) {
  const long = Math.round(sound.duration * 100) / 100, step = long > 30 ? 0.1 : 0.01, least = Math.min(0.05, long);
  const [start, setStart] = useState(take.start ?? 0), [end, setEnd] = useState(Math.min(long, take.end));
  const [rise, setRise] = useState(take.fade_in ?? 0), [fall, setFall] = useState(take.fade_out ?? 0);
  const [name, setName] = useState(about.name), [license, setLicense] = useState(about.license ?? ""), [source, setSource] = useState(about.source ?? "");
  const [saving, setSaving] = useState(false), held = useRef<"start" | "end" | null>(null);
  const peaks = useMemo(() => peaksOf(sound, COLUMNS), [sound]), loudest = Math.max(0.05, ...peaks);
  useEffect(() => hushListening, []);

  const x = (seconds: number) => seconds / long * COLUMNS;
  const wave = useMemo(() => peaks.map((peak, i) => `M${i + 0.5} ${TALL / 2 - Math.max(0.5, peak / loudest * 46)}V${TALL / 2 + Math.max(0.5, peak / loudest * 46)}`).join(""), [peaks, loudest]);
  const setPlace = (which: "start" | "end", seconds: number) => which === "start" ? setStart(Math.max(0, Math.min(end - least, seconds))) : setEnd(Math.min(long, Math.max(start + least, seconds)));
  const drag = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect(), at = Math.round((event.clientX - box.left) / box.width * long / step) * step;
    if (event.type === "pointerdown") {
      held.current = Math.abs(at - start) < Math.abs(at - end) ? "start" : "end";
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    if (held.current) setPlace(held.current, at);
  };
  const cut = { start, end, fadeIn: round ? 0 : rise, fadeOut: round ? 0 : fall, loud: 1, pitch: 1 }, length = end - start;
  const save = async () => {
    setSaving(true);
    const kept = round ? {} : { fade_in: Math.min(rise, length), fade_out: Math.min(fall, length) };
    await onSave({ start, end, ...kept }, { ...about, name: name.trim() || about.name, license: license.trim(), source: source.trim() || "Your own file", seconds: long }).finally(() => setSaving(false));
  };

  return <Dialog title={isNew ? `A recording for ${what}` : `Edit the recording for ${what}`} onClose={onClose} actions={<>
    <Button onClick={onClose}>Cancel</Button>
    <Button kind="main" disabled={saving} onClick={() => void save()}>{isNew ? "Use it" : "Save"}</Button>
  </>}>
    <div className="wave">
      <svg className="wave__picture" viewBox={`0 0 ${COLUMNS} ${TALL}`} preserveAspectRatio="none" aria-hidden="true"
        onPointerDown={drag} onPointerMove={drag} onPointerUp={() => { held.current = null; }}>
        <path className="wave__sound" d={wave} />
        <rect className="wave__left-out" x={0} y={0} width={x(start)} height={TALL} />
        <rect className="wave__left-out" x={x(end)} y={0} width={COLUMNS - x(end)} height={TALL} />
        {!round && <path className="wave__fade" d={`M${x(start)} ${TALL}L${x(Math.min(end, start + rise))} 2L${x(Math.max(start, end - fall))} 2L${x(end)} ${TALL}`} />}
        <path className="wave__edge" d={`M${x(start)} 0V${TALL}M${x(end)} 0V${TALL}`} />
      </svg>
      <div className="wave__row">
        <Button onClick={() => hearCut(sound, cut, volume)}><Play size={14} />Listen</Button>
        {round !== undefined && <Button onClick={() => hearCut(sound, cut, volume, round)}><Play size={14} />Where it starts again</Button>}
        <span className="wave__length">{length.toFixed(2)} s of {long.toFixed(2)} s</span>
      </div>
      <div className="wave__pair">
        <Slider label="Start" unit="s" min={0} max={long} step={step} value={start} onChange={(value) => setPlace("start", value)} />
        <Slider label="End" unit="s" min={0} max={long} step={step} value={end} onChange={(value) => setPlace("end", value)} />
        {round === undefined && <>
          <Slider label="Fade in" unit="s" min={0} max={Math.min(5, long)} step={0.01} value={rise} onChange={setRise} />
          <Slider label="Fade out" unit="s" min={0} max={Math.min(5, long)} step={0.01} value={fall} onChange={setFall} />
        </>}
      </div>
      <div className="wave__pair">
        <TextField label="Name" value={name} maxLength={80} onChange={setName} />
        <TextField label="License" value={license} maxLength={100} placeholder="CC0, my own, bought…" onChange={setLicense} />
      </div>
      <TextField label="Where it comes from" value={source} maxLength={200} placeholder="Your own file" onChange={setSource} />
      <p className="wave__note">The file stays on this PC. Games that you make from this world take it along, so use only what you may.</p>
    </div>
  </Dialog>;
}
