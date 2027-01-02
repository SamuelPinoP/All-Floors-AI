import { useEffect, useState, type ReactNode } from "react";
import { api, type Handover } from "../../api";
import type { EditCommand, EditScene } from "../../lib/edits";
import { fileName, saveFile } from "../../lib/saveFile";
import { MUSIC } from "../../lib/music";
import type { Settings } from "../../lib/settings";
import { readSound } from "../../sound/files";
import { withVersion, type Of } from "../../sound/further";
import { decode, hear, hushListening, taste } from "../../sound/listen";
import { isSilent, KIND_LABELS, KINDS, NATURE, SET_LABELS, SETS_OF, SOUNDS, type Kind, type SoundName } from "../../sound/mix";
import { ownFile } from "../../sound/ownFile";
import { LOOPS, SETS, type SoundSet } from "../../sound/recordings";
import { musicPiece, piecesOf, soundFile } from "../../sound/saveSounds";
import { MUSIC_SEAM, SEAM } from "../../sound/worldSound";
import type { ChatTurn, Preview, SoundFile, SoundVersion, Take } from "../../types";
import { Button, IconButton } from "../../ui/Button";
import { FieldGroup, FileButton, Select, Slider, Switch } from "../../ui/Field";
import { Pencil, Play, Trash } from "../Icons";
import { SoundEditor } from "../SoundEditor";
import { SoundVersions } from "../SoundVersions";
import { TakeFurther } from "../TakeFurther";
import "../Editor.css";

/** A slider that saves when you let go, and then plays what it changed. */
function Level({ label, value, min = 0, max = 200, unit = "%", busy, save, children }: {
  label: string; value: number; min?: number; max?: number; unit?: string; busy: boolean; save: (value: number) => Promise<unknown>; children?: ReactNode;
}) {
  const [held, hold] = useState<number | null>(null);
  return <div className="editor__row">
    <Slider label={label} unit={unit} min={min} max={max} step={5} value={held ?? value} disabled={busy} onChange={hold}
      onCommit={() => { if (held !== null && held !== value) void save(held).finally(() => hold(null)); else hold(null); }} />
    {children}
  </div>;
}

const percent = (value = 1) => Math.round(value * 100);
const Listen = ({ what, onClick }: { what: string; onClick: () => void }) => <IconButton label={`Listen to ${what}`} onClick={onClick}><Play size={14} /></IconButton>;

/** What a browser can play, and minutes that still fit its memory. */
const READS = ".wav,.mp3,.ogg,.flac,.m4a,audio/*", MOST = 15 * 60;
const SEVERAL = 16;

/** A recording that is open for editing: a file from this PC, or one that the world has. */
interface Open { of: SoundName | "music"; sound: AudioBuffer; about: SoundFile; take: Take; file: File | null; at: number }

/** How loud everything is in Play and in games, one sound at a time if need be, and which music plays. */
export function SoundPanel({ projectId, preview, busy, edit, volumes, asked, onAnswered }: {
  projectId: string; preview: Preview; busy: boolean; edit: EditScene; volumes: Pick<Settings, "sound" | "music">;
  /** What the chat was asked to take to another program. */
  asked?: ChatTurn["further"] | null; onAnswered?: () => void;
}) {
  const [one, choose] = useState<SoundName>("step-grass");
  const [open, setOpen] = useState<Open | null>(null), [trouble, setTrouble] = useState("");
  const { music, sound = {}, sound_files: files = {} } = preview, fights = preview.objects.some(({ parts }) => parts?.foe) || Boolean(preview.spells?.length);
  // With the sound of Play turned off, Listen would seem broken.
  const loud = (volumes.sound || 70) / 100, tune = (volumes.music || 70) / 100;
  useEffect(() => hushListening, []);
  // What is on its way to another program and back, and what somebody just edited and may want to take there.
  const [away, setAway] = useState<Handover[] | null>(null), [chosen, take] = useState<Of | null>(null), [edited, setEdited] = useState<Of | null>(null);
  useEffect(() => {
    if (chosen) return;
    let here = true;
    api.sentFurther(projectId).then(({ sent }) => { if (here) setAway(sent); }, () => { if (here) setAway((was) => was ?? []); });
    return () => { here = false; };
  }, [projectId, chosen, asked]);
  // The window has to know what is out already, so it waits for that.
  const further = chosen ?? (away && asked ? asked.of as Of : null);

  const kinds = KINDS.filter((kind) => kind !== "fights" || fights), names = (Object.keys(SOUNDS) as SoundName[]).filter((name) => kinds.includes(SOUNDS[name].kind));
  const sets = one in SETS ? { label: SETS_OF[one as keyof typeof SETS], of: SETS[one as keyof typeof SETS] as readonly SoundSet[] } : null;
  const own = sound[one], touched = own && ((own.volume ?? 1) !== 1 || (own.pitch ?? 1) !== 1 || Boolean(own.takes?.length) || Boolean(own.set));
  const change = async (of: Kind | SoundName, part: { volume?: number; pitch?: number; set?: SoundSet }) => {
    await edit({ type: "set_sound", of, ...part });
    void taste(of, { ...preview, sound: { ...sound, [of]: { ...sound[of], ...part } } }, loud, true);
  };
  const still = isSilent(sound);
  /** Turns a sound of nature on or off. One that comes back is as loud as it was made. */
  const turn = async (of: SoundName, on: boolean) => {
    await edit({ type: "set_sound", of, ...(on ? { on } : { volume: 0 }) });
    if (on) void taste(of, { ...preview, sound: { ...sound, nature: { volume: sound.nature?.volume || 1 }, [of]: { ...sound[of], volume: 1 } } }, loud, true);
  };
  const takes = own?.takes ?? [], goesOn = SOUNDS[one].heard.some((heard) => (LOOPS as readonly string[]).includes(heard));
  const labelOf = (of: SoundName | "music") => (of === "music" ? "the music" : SOUNDS[of].label.toLowerCase());

  /** Opens a file from this PC to choose what is heard of it. */
  async function bring(of: SoundName | "music", file: File) {
    setTrouble("");
    try {
      const sound = await decode(await file.arrayBuffer());
      if (sound.duration > MOST) return setTrouble("Choose a recording of up to 15 minutes.");
      setOpen({ of, sound, file, at: -1, about: { name: file.name.replace(/\.[^.]+$/, ""), seconds: sound.duration }, take: { file: "", end: sound.duration } });
    } catch {
      setTrouble(`${file.name} can't be played. Save it as WAV or MP3, then try again.`);
    }
  }
  /** Opens a recording that the world has. */
  async function reopen(of: SoundName | "music", take: Take, at: number) {
    setTrouble("");
    try {
      setOpen({ of, sound: await decode(await readSound(ownFile(take.file))), file: null, at, about: files[take.file] ?? { name: "Recording", seconds: take.end }, take });
    } catch {
      setTrouble("This recording is no longer on this PC. Bring it in again.");
    }
  }
  const put = (of: SoundName | "music", take: Take, at: number): EditCommand => of === "music" ? { type: "set_music", piece: "own", take }
    : { type: "set_sound", of, takes: at < 0 ? [...goesOn ? [] : takes, take] : takes.map((other, i) => (i === at ? take : other)) };
  async function save({ of, file, at, take }: Open, part: Omit<Take, "file">, about: SoundFile) {
    try {
      const kept = file ? (await api.keepSound(file)).file : take.file;
      if (await edit({ type: "add_sound_file", file: kept, about: { source: "Your own file", ...about } }, put(of, { file: kept, ...part, ...(take.heard ? { heard: take.heard } : {}) }, at))) {
        setOpen(null);
        setEdited(of);
      }
    } catch (error) {
      setOpen(null);
      setTrouble(error instanceof Error ? error.message : "The recording couldn't be kept.");
    }
  }
  async function download(of: SoundName | "music") {
    setTrouble("");
    try {
      const { name, file } = await soundFile(of === "music" ? [musicPiece(music!)] : piecesOf(of, preview), decode);
      saveFile(file, `${fileName(name, "sound")}.${file.type === "audio/wav" ? "wav" : "zip"}`);
    } catch {
      setTrouble("The sound couldn't be saved. Try again.");
    }
  }

  async function back() {
    if (await edit({ type: "set_sound", of: one, volume: 1, pitch: 1, takes: [], ...(sets ? { set: sets.of[0] } : {}) })) void taste(one, { ...preview, sound: { ...sound, [one]: undefined } }, loud, true);
  }
  const setMusic = async (piece: string, volume?: number) => {
    await edit({ type: "set_music", piece: piece === "none" ? null : piece, ...(volume === undefined ? {} : { volume }) });
    if (piece === "none") hushListening();
    else hear({ piece, volume: volume ?? music?.volume }, tune, true);
  };

  const onward = (of: Of) => {
    const out = away?.some((sent) => sent.of === of);
    return <Button onClick={() => take(of)}>{out ? "Bring it back" : "Take it further"}</Button>;
  };
  const offer = (of: Of) => edited === of && !away?.some((sent) => sent.of === of) && <p className="editor__note">Want more from it? Other programs can clean it, mix it or add effects. Press <b>Take it further</b> to see which ones, and it comes back as a new version.</p>;
  const listenTo = (of: Of, version: SoundVersion) => {
    const world = withVersion(of, preview, version);
    if (of === "music") hear(world.music!, tune, true); else void taste(of, world, loud, true);
  };

  return <div className="editor editor--panel">
    <FieldGroup title="What you hear of nature" hint={still ? "A new world is quiet but for steps. Turn on what you want to hear, or say \"Add birds\" in the chat." : "In Play, where there is something to hear: waves by the sea, crickets at night."}>
      <div className="editor__two">
        {NATURE.map((name) => <Switch key={name} label={SOUNDS[name].label} disabled={busy} checked={(sound[name]?.volume ?? 1) > 0 && (sound.nature?.volume ?? 1) > 0} onChange={(on) => void turn(name, on)} />)}
      </div>
    </FieldGroup>
    <FieldGroup title="How loud" hint="In Play and in the games you make from this world.">
      {kinds.map((kind) => <Level key={kind} label={KIND_LABELS[kind]} value={kind === "nature" && still ? 0 : percent(sound[kind]?.volume)} busy={busy} save={(value) => change(kind, { volume: value / 100 })}>
        <Listen what={KIND_LABELS[kind].toLowerCase()} onClick={() => void taste(kind, preview, loud)} />
      </Level>)}
      {music && <Level label="Music" value={percent(music.volume)} busy={busy} save={(value) => setMusic(music.piece, value / 100)}>
        <Listen what="the music" onClick={() => hear(music, tune)} />
      </Level>}
    </FieldGroup>
    <FieldGroup title="Music">
      <Select label="Piece" value={music?.piece ?? "none"} disabled={busy} options={music?.take ? [...MUSIC, { value: "own", label: files[music.take.file]?.name ?? "Your own piece" }] : MUSIC} onChange={(piece) => { if (piece !== "own") void setMusic(piece); }} />
      <div className="editor__actions">
        {music?.take && <Button disabled={busy} onClick={() => void reopen("music", music.take!, 0)}><Pencil size={14} />Edit</Button>}
        {music && <Button onClick={() => void download("music")}>Save as a file</Button>}
        <FileButton label="Bring in music" accept={READS} onFile={(file) => void bring("music", file)} />
        {music && onward("music")}
      </div>
      {offer("music")}
      <SoundVersions of="music" preview={preview} busy={busy} edit={edit} onListen={(version) => listenTo("music", version)} />
    </FieldGroup>
    <FieldGroup title="One sound" hint="Its volume counts on top of the one above.">
      <div className="editor__row">
        <Select label="Sound" value={one} options={names.map((name) => ({ value: name, label: SOUNDS[name].label }))} onChange={(name) => choose(name as SoundName)} />
        <Listen what={SOUNDS[one].label.toLowerCase()} onClick={() => void taste(one, preview, loud)} />
      </div>
      {sets && <Select label={sets.label} value={own?.set ?? sets.of[0]} disabled={busy} options={sets.of.map((set) => ({ value: set, label: SET_LABELS[set] }))} onChange={(set) => void change(one, { set: set as SoundSet })} />}
      <Level key={`${one}-volume`} label="Volume" value={percent(own?.volume)} busy={busy} save={(value) => change(one, { volume: value / 100 })} />
      <Level key={`${one}-pitch`} label="Pitch" min={50} value={percent(own?.pitch)} busy={busy} save={(value) => change(one, { pitch: value / 100 })} />
      {takes.map((take, i) => {
        const name = files[take.file]?.name ?? "Recording";
        return <div key={`${take.file}-${i}`} className="editor__row">
          <span className="editor__note">{name}, {(take.end - (take.start ?? 0)).toFixed(2)} s</span>
          <IconButton label={`Edit ${name}`} disabled={busy} onClick={() => void reopen(one, take, i)}><Pencil size={14} /></IconButton>
          <IconButton label={`Take ${name} away`} disabled={busy} onClick={() => void edit({ type: "set_sound", of: one, takes: takes.filter((_, k) => k !== i) })}><Trash size={14} /></IconButton>
        </div>;
      })}
      <div className="editor__actions">
        {takes.length < SEVERAL && <FileButton label={!takes.length ? "Use a recording" : goesOn ? "Use another" : "Add one to take turns"} accept={READS} onFile={(file) => void bring(one, file)} />}
        <Button onClick={() => void download(one)}>Save as a file</Button>
        {onward(one)}
      </div>
      {offer(one)}
      <SoundVersions of={one} preview={preview} busy={busy} edit={edit} onListen={(version) => listenTo(one, version)} />
      {touched && <Button disabled={busy} onClick={() => void back()}>Back to how it came</Button>}
    </FieldGroup>
    {trouble && <p className="editor__note" role="alert">{trouble}</p>}
    {open && <SoundEditor what={labelOf(open.of)} sound={open.sound} take={open.take} about={open.about} isNew={open.file !== null} volume={open.of === "music" ? tune : loud}
      round={open.of === "music" ? MUSIC_SEAM : goesOn ? SEAM : undefined} onSave={(part, about) => save(open, part, about)} onClose={() => setOpen(null)} />}
    {further && <TakeFurther of={further} label={further === "music" ? "The music" : SOUNDS[further].label} preview={preview} projectId={projectId} volume={further === "music" ? tune : loud}
      program={chosen ? null : asked?.program} sent={away?.find((sent) => sent.of === further) ?? null} edit={edit} onClose={() => { take(null); onAnswered?.(); }} />}
  </div>;
}
