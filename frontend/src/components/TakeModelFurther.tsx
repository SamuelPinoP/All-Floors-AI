import { useEffect, useEffectEvent, useMemo, useState } from "react";
import { api, type Handover } from "../api";
import { Turning, type CameBack, type Stand } from "../lib/designs";
import { useHere, useLook, words } from "../lib/useLook";
import { returned } from "../sound/further";
import { studiosFor } from "../studios/studios";
import type { SceneObject } from "../types";
import { Button, ButtonLink } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Switch, TextField } from "../ui/Field";
import { Notice } from "../ui/Panel";
import { FolderPlace, Programs } from "./Handover";
import { OnStand } from "./OnStand";
import "./TakeFurther.css";

const choices = studiosFor("model");
/** What a model's file is called: its name in plain letters, or "model". */
const fileOf = (label: string) => `${label.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "") || "model"}.glb`;

/** Takes a model to a program that can do more with it, and brings it back as a new version beside the first. */
export function TakeModelFurther({ thing, projectId, copies, file, now, compare, onKeep, onClose }: {
  thing: SceneObject; projectId: string;
  /** How many objects show the same model. */
  copies: number;
  /** The model as a GLB file, at its real size. */
  file: () => Promise<Blob>;
  /** The model as it is, on a stand. */
  now: () => Promise<Stand | null>;
  /** What came back, next to the model that went out. */
  compare: (first: Blob, back: ArrayBuffer) => Promise<CameBack>;
  /** Puts a file in the model's place as a new version. False when it couldn't be used. */
  onKeep: (file: File, version: { name: string; program: string }, every: boolean) => Promise<boolean>;
  onClose: () => void;
}) {
  const [picked, pick] = useState(choices[0].studio.id), [out, setOut] = useState<Handover | null>(null), [known, setKnown] = useState(false);
  const [busy, setBusy] = useState(false), [trouble, setTrouble] = useState(""), [opened, setOpened] = useState(true);
  const [every, setEvery] = useState(copies > 1), [name, setName] = useState<string | null>(null);
  // What went out last week is still out.
  useEffect(() => {
    api.sentFurther(projectId).then(({ sent }) => { setOut(sent.find((item) => item.of === "model" && item.thing === thing.id) ?? null); setKnown(true); }, () => setKnown(true));
  }, [projectId, thing.id]);
  useLook(out?.id, setOut, setTrouble);
  const program = out?.program ?? choices.find(({ studio }) => studio.id === picked)!.studio.name, used = choices.find(({ studio }) => studio.name === program)?.studio;
  const here = useHere(), ready = used && here.includes(used.id);
  const back = useMemo(() => (out ? returned(out).back[0]?.name : undefined), [out]), called = name ?? `Improved in ${program || "another program"}`;

  // What lies there now, so that a file that is saved again is looked at again.
  const lies = back && `${back} ${out!.found.find(({ name: each }) => each === back)?.bytes}`, [seen, setSeen] = useState<CameBack & { of: string; turn: Turning } | null>(null), came = seen?.of === lies ? seen : null;
  const look = useEffectEvent(async () => compare(await file(), await api.fetchFurther(out!.id, back!)));
  useEffect(() => {
    if (!lies) return;
    let live = true;
    look().then((found) => { if (live) { setSeen({ ...found, of: lies, turn: new Turning() }); setTrouble(""); } },
      (error) => { if (live) setTrouble(words(error, "This file couldn't be opened. Export it as GLB, then it shows here.")); });
    return () => { live = false; };
  }, [lies]);

  async function start() {
    setTrouble("");
    const { started } = await api.startFurther(out!.id, used!.id).catch(() => ({ started: false }));
    if (!started) setTrouble(`${program} didn't start. Open it yourself, and the file from the folder.`);
  }
  async function send() {
    setBusy(true);
    setTrouble("");
    let made: Handover | null = null;
    try {
      const model = await file(), sent = fileOf(thing.label);
      made = await api.sendFurther({ project: projectId, of: "model", thing: thing.id, label: thing.label, program, files: [{ name: sent, loud: 0 }] });
      await api.putFurther(made.id, sent, model);
      setOpened((await api.showFurther(made.id).catch(() => ({ shown: false }))).shown);
      setOut(await api.lookFurther(made.id));
    } catch (error) {
      if (made) void api.endFurther(made.id).catch(() => undefined);
      setTrouble(words(error, "The file couldn't be made. Try again."));
    }
    setBusy(false);
  }
  async function keep() {
    setBusy(true);
    setTrouble("");
    try {
      if (await onKeep(new File([came!.file], back!), { name: called.trim() || "Improved", program }, every && copies > 1)) {
        await api.endFurther(out!.id).catch(() => undefined);
        onClose();
      } else setTrouble("This file couldn't be used. What is wrong with it stands above the world.");
    } catch (error) {
      setTrouble(words(error, "The model couldn't be brought back. Try again."));
    }
    setBusy(false);
  }
  async function stop() {
    await api.endFurther(out!.id).catch(() => undefined);
    onClose();
  }

  if (!out) {
    return <Dialog title={`Take ${thing.label} further`} onClose={onClose} actions={<>
      <Button onClick={onClose}>Cancel</Button>
      <Button kind="main" disabled={busy || !known} onClick={() => void send()}>{busy ? "Getting the file ready…" : "Get the file ready"}</Button>
    </>}>
      <div className="further">
        <p>Another program can do more with this model than the studio. It comes back as a new version, and the one you have stays.</p>
        <Programs choices={choices} here={here} picked={picked} onPick={pick} />
        <p className="further__note">The file stays in a folder on this PC. Nobody pays to be in this list.</p>
        {trouble && <Notice tone="bad" role="alert">{trouble}</Notice>}
      </div>
    </Dialog>;
  }
  return <Dialog wide title={`${thing.label} in ${program || "another program"}`} onClose={onClose} actions={<>
    <Button kind="quiet" onClick={() => void stop()}>Call it off</Button>
    {back ? <Button kind="main" disabled={busy || !came} onClick={() => void keep()}>{busy ? "Bringing it back…" : "Keep as a new version"}</Button>
      : ready ? <Button kind="main" onClick={() => void start()}>Open in {program}</Button> : <Button onClick={onClose}>Later</Button>}
  </>}>
    <div className="further">
      {came ? <>
        <div className="further__looks">
          {([["now", "Now", now], [came.of, "Changed", came.open]] as const).map(([key, label, open]) => <figure className="further__look" key={key}>
            <div className="further__stand"><OnStand open={open} name={`${thing.label}, ${label.toLowerCase()}`} together={came.turn} /></div>
            <figcaption>{label}</figcaption>
          </figure>)}
        </div>
        {came.mended.length > 0 && <p className="further__note">{came.mended.join(" ")}</p>}
        {came.lost.length > 0 && <Notice tone="warn">{came.lost.join(" ")}</Notice>}
      </> : ready ? <ol className="further__steps">
        <li>Press Open in {program}. The model comes up there by itself, at its real size.</li>
        <li>Change it, and save with Ctrl S. That also writes the model for the studio.</li>
        <li>Come back here, also next week. You see both side by side before you keep one.</li>
      </ol> : <ol className="further__steps">
        <li>Import {out.files[0].name} from this folder in {program || "the program"}.</li>
        <li>When it looks right, export it as GLB into the same folder, under the same name.</li>
        <li>Come back here, also next week. You see both side by side before you keep one.</li>
      </ol>}
      <FolderPlace out={out} opened={opened} quiet={Boolean(back)} />
      {out.others.length > 0 && <Notice tone="warn">{out.others.join(", ")} can't be shown here. If it's a project of {program || "the program"}, export it as GLB as well.</Notice>}
      {back ? <>
        <p className="further__note" role="status">{came ? "Drag one to turn both. The first stays, and you can go back to it at any time." : "Opening what changed…"}</p>
        <TextField label="Name of the new version" value={called} maxLength={80} onChange={setName} />
        {copies > 1 && <Switch label={`Change all ${copies} copies`} checked={every} onChange={setEvery} />}
      </> : <p className="further__note" role="status">Nothing in the folder has changed yet.</p>}
      {!back && used && <ButtonLink kind="quiet" className="further__get" href={used.page} target="_blank" rel="noreferrer">Get {program}</ButtonLink>}
      {trouble && <Notice tone="bad" role="alert">{trouble}</Notice>}
    </div>
  </Dialog>;
}
