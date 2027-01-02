import { useEffect, useMemo, useState } from "react";
import { api, type Handover, type SentFile } from "../api";
import type { EditScene } from "../lib/edits";
import { readSound } from "../sound/files";
import { asVersion, goingOut, returned, type Kept, type Of } from "../sound/further";
import { decodeFine, hearOne, hushListening } from "../sound/listen";
import { fineWavOf, loudnessOf, shaped, type Samples } from "../sound/wave";
import { studiosFor, type Kind } from "../studios/studios";
import type { Preview } from "../types";
import { Button, ButtonLink } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { TextField } from "../ui/Field";
import { Notice } from "../ui/Panel";
import { useLook, words } from "../lib/useLook";
import { FolderPlace, Programs } from "./Handover";
import { Play } from "./Icons";
import "./TakeFurther.css";

const channelsOf = (sound: Samples) => Array.from({ length: sound.numberOfChannels }, (_, i) => sound.getChannelData(i));
/** How loud both are when they are compared, so that the louder one doesn't seem better for that alone. */
const EVEN = 0.12;

/** The files of a sound as another program gets them, and as it was before when it's back. */
async function madeOf(of: Of, preview: Preview, only?: string) {
  const read = new Map<string, Promise<AudioBuffer>>();
  return Promise.all(goingOut(of, preview).filter(({ name }) => !only || name === only).map(async ({ name, heard, file, cut }) => {
    if (!read.has(file)) read.set(file, readSound(file).then(decodeFine));
    const whole = await read.get(file)!, channels = shaped(whole, cut);
    return { name, heard, channels, rate: whole.sampleRate, loud: Math.min(10, loudnessOf(channels, whole.sampleRate)) };
  }));
}

/** Takes a sound to a program that can do more with it, and brings it back as a new version. */
export function TakeFurther({ of, label, preview, projectId, program: named, sent, volume, edit, onClose }: {
  of: Of; label: string; preview: Preview; projectId: string; volume: number; edit: EditScene;
  /** The program that somebody asked for by name. */
  program?: string | null;
  /** What went out earlier and isn't back. */
  sent: Handover | null;
  onClose: () => void;
}) {
  const kind: Kind = of === "music" ? "music" : "sound", choices = useMemo(() => studiosFor(kind), [kind]);
  const [picked, pick] = useState((choices.find(({ studio }) => studio.id === named) ?? choices[0]).studio.id), [out, setOut] = useState(sent);
  const [busy, setBusy] = useState(false), [trouble, setTrouble] = useState(""), [opened, setOpened] = useState(true);
  const [here, setHere] = useState<string[]>([]);
  useEffect(() => { api.programsHere().then(({ installed }) => setHere(installed), () => undefined); }, []);
  const program = out?.program ?? choices.find(({ studio }) => studio.id === picked)!.studio.name;
  const [name, setName] = useState<string | null>(null);
  const place = out?.id, called = name ?? `Improved in ${program || "another program"}`;
  const { back, strangers } = useMemo(() => (out ? returned(out) : { back: [], strangers: [] }), [out]);
  useEffect(() => hushListening, []);

  useLook(place, setOut, setTrouble);

  async function send() {
    setBusy(true);
    setTrouble("");
    let made: Handover | null = null;
    try {
      const files = await madeOf(of, preview);
      made = await api.sendFurther({ project: projectId, of, label, program, files: files.map(({ name: file, heard, loud }): SentFile => ({ name: file, loud, ...(heard ? { heard } : {}) })) });
      for (const { name: file, channels, rate } of files) await api.putFurther(made.id, file, new Blob([fineWavOf(channels, rate) as BlobPart]));
      setOpened((await api.showFurther(made.id).catch(() => ({ shown: false }))).shown);
      setOut(await api.lookFurther(made.id));
    } catch (error) {
      if (made) void api.endFurther(made.id).catch(() => undefined);
      setTrouble(words(error, "The files couldn't be made. Try again."));
    }
    setBusy(false);
  }
  async function start(id: string) {
    setTrouble("");
    const { started } = await api.startFurther(out!.id, id).catch(() => ({ started: false }));
    if (!started) setTrouble(`${program} didn't start. Open it yourself, and the files from the folder.`);
  }
  const bring = async (file: string) => {
    const raw = await api.fetchFurther(place!, file);
    try {
      return { raw, sound: await decodeFine(raw.slice(0)) };
    } catch (cause) {
      throw new Error(`${file} can't be played. Export it as WAV or FLAC, then try again.`, { cause });
    }
  };
  async function listen(which: "before" | "after", file: { sent: SentFile; name: string }) {
    setTrouble("");
    try {
      let sound: AudioBuffer;
      if (which === "after") sound = (await bring(file.name)).sound;
      else {
        const [was] = await madeOf(of, preview, file.sent.name);
        if (!was) throw new Error("The sound in your world was changed since. Listen to it in the panel.");
        sound = new AudioBuffer({ length: was.channels[0].length, numberOfChannels: was.channels.length, sampleRate: was.rate });
        was.channels.forEach((data, i) => sound.copyToChannel(data as Float32Array<ArrayBuffer>, i));
      }
      const loud = loudnessOf(channelsOf(sound), sound.sampleRate);
      void hearOne(`${which} ${file.sent.name}`, [{ buffer: sound, loud: loud ? Math.min(4, EVEN / loud) : 1 }], volume);
    } catch (error) {
      setTrouble(words(error, "This can't be played."));
    }
  }
  async function keep() {
    setBusy(true);
    setTrouble("");
    try {
      const recordings = new Set(back.map((item) => item.sent.heard)), kept: Kept[] = [];
      for (const item of out!.files) if (recordings.has(item.heard)) {
        const better = back.find((other) => other.sent.name === item.name), { raw, sound } = await bring(better?.name ?? item.name);
        kept.push({ sent: item, file: (await api.keepSound(new Blob([raw]))).file, sound, changed: Boolean(better) });
      }
      if (await edit(...asVersion(of, preview, kept, { name: called.trim() || "Improved", program }))) {
        await api.endFurther(place!).catch(() => undefined);
        onClose();
      } else setTrouble("This couldn't be kept. If you have the same version already, change the file first. If a sound has 12 versions, take one away.");
    } catch (error) {
      setTrouble(words(error, "The sound couldn't be brought back. Try again."));
    }
    setBusy(false);
  }
  async function stop() {
    await api.endFurther(place!).catch(() => undefined);
    onClose();
  }

  const used = choices.find(({ studio }) => studio.name === program)?.studio, ready = used && here.includes(used.id);
  const paid = !used?.free && !ready, free = choices.find(({ studio }) => studio.free)?.studio.name;
  if (!out) {
    return <Dialog title={`Take ${label.toLowerCase()} further`} onClose={onClose} actions={<>
      <Button onClick={onClose}>Cancel</Button>
      <Button kind="main" disabled={busy} onClick={() => void send()}>{busy ? "Getting the files ready…" : "Get the files ready"}</Button>
    </>}>
      <div className="further">
        <p>Another program can do more with this sound than the studio. It comes back as a new version, and the one you have stays.</p>
        <Programs choices={choices} here={here} picked={picked} onPick={pick} />
        {paid && free && <p className="further__note">{free} costs nothing and opens the same files.</p>}
        <p className="further__note">The files stay in a folder on this PC. Nobody pays to be in this list.</p>
        {trouble && <Notice tone="bad" role="alert">{trouble}</Notice>}
      </div>
    </Dialog>;
  }
  return <Dialog title={`${label} in ${program || "another program"}`} onClose={onClose} actions={<>
    <Button kind="quiet" onClick={() => void stop()}>Call it off</Button>
    {back.length ? <Button kind="main" disabled={busy} onClick={() => void keep()}>{busy ? "Bringing it back…" : "Keep as a new version"}</Button> : <Button onClick={onClose}>Later</Button>}
  </>}>
    <div className="further">
      <ol className="further__steps">
        <li>Open {out.files.length > 1 ? `the ${out.files.length} files` : out.files[0].name} from this folder in {program || "the program"}.</li>
        <li>When it sounds right, export it as WAV or FLAC into the same folder, under the same name.</li>
        <li>Come back here. You hear both before you choose, also next week.</li>
      </ol>
      <FolderPlace out={out} opened={opened} quiet={back.length > 0} />
      {ready && <Button className="further__get" kind={back.length ? "plain" : "main"} onClick={() => void start(used.id)}>Open in {program}</Button>}
      {out.others.length > 0 && <Notice tone="warn">{out.others.join(", ")} can't be heard here. If it's a project of {program || "the program"}, export it as WAV or FLAC as well.</Notice>}
      {strangers.length > 0 && <Notice tone="warn">Which sound is {strangers.join(", ")}? Save it under the name of the one it belongs to, such as {out.files[0].name}.</Notice>}
      {back.length ? <>
        <ul className="further__back" aria-label="What came back">
          {back.map((item) => <li key={item.sent.name} className="further__row">
            <span className="further__file">{item.name}</span>
            <Button onClick={() => void listen("before", item)}><Play size={14} />Before</Button>
            <Button onClick={() => void listen("after", item)}><Play size={14} />After</Button>
          </li>)}
        </ul>
        <p className="further__note">Both play equally loud here, so that you hear what is better and not what is louder.{back.length < out.files.length && ` ${out.files.length - back.length === 1 ? "One file wasn't changed and stays as it is" : `${out.files.length - back.length} files weren't changed and stay as they are`}.`}</p>
        <TextField label="Name of the new version" value={called} maxLength={80} onChange={setName} />
      </> : <p className="further__note" role="status">Nothing in the folder has changed yet.</p>}
      {!back.length && used && !ready && <ButtonLink kind="quiet" className="further__get" href={used.page} target="_blank" rel="noreferrer">Get {program}</ButtonLink>}
      {trouble && <Notice tone="bad" role="alert">{trouble}</Notice>}
    </div>
  </Dialog>;
}
