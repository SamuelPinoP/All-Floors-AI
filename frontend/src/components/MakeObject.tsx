import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";
import { progressText, type LocalAi } from "../lib/localAi";
import { fetching, nameFor, pictureProblem, spent, type Maker } from "../lib/maker";
import { Button } from "../ui/Button";
import { FieldGroup, NumberField, TextField } from "../ui/Field";
import { Notice, Tabs } from "../ui/Panel";
import "./LocalAiCard.css";
import "./MakeObject.css";

type From = "picture" | "words";

/** How far a download or an object is. Without a share, only that it goes on. */
function Bar({ label, share }: { label: string; share: number | null }) {
  return (
    <div className="local-ai__bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={share === null ? undefined : Math.round(share * 100)}>
      <span className={share === null ? "local-ai__waiting" : undefined} style={share === null ? undefined : { width: `${share * 100}%` }} />
    </div>
  );
}

/** One of the two optional downloads: what it is for, and how far it is. */
function Download({ part, what, onStart, onPause }: { part: LocalAi; what: string; onStart: () => void; onPause: () => void }) {
  const working = fetching(part);
  return (
    <>
      <p className="make__note">{working ? "Keep building. This goes on in the background." : what}</p>
      {working && <Bar label="Download" share={part.total ? part.done / part.total : null} />}
      {working && <p className="make__note" role="status">{progressText(part)}</p>}
      {part.state === "failed" && <Notice tone="bad" role="alert">{part.message}</Notice>}
      <div className="make__actions">
        {working ? <Button disabled={part.state === "pausing"} onClick={onPause}>Pause</Button>
          : <Button kind="main" onClick={onStart}>{part.state === "idle" ? "Download" : "Resume download"}</Button>}
      </div>
    </>
  );
}

/** The picture somebody chose, small enough to look at. */
function Chosen({ file, onBad }: { file: File; onBad: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null), bad = useRef(onBad);
  useEffect(() => { bad.current = onBad; });
  useEffect(() => {
    let gone = false;
    createImageBitmap(file).then((picture) => {
      const shown = canvas.current, scale = Math.min(1, 640 / Math.max(picture.width, picture.height));
      if (gone || !shown) return;
      shown.width = Math.max(1, Math.round(picture.width * scale));
      shown.height = Math.max(1, Math.round(picture.height * scale));
      shown.getContext("2d")?.drawImage(picture, 0, 0, shown.width, shown.height);
    }).catch(() => { if (!gone) bad.current(); });
    return () => { gone = true; };
  }, [file]);
  return <canvas ref={canvas} className="make__picture" role="img" aria-label="The picture you chose" />;
}

/**
 * A new object from a picture or from words, made on this PC. It says what it needs before it can start,
 * shows what is going on while it works, and puts the object in the library.
 */
export function MakeObject({ project, onMade, onAdd }: {
  project: string;
  /** Something new is in the library. */
  onMade: () => void;
  onAdd: (id: string) => void;
}) {
  const [maker, setMaker] = useState<Maker | null>(null);
  const [from, setFrom] = useState<From>("picture");
  const [picture, setPicture] = useState<File | null>(null);
  const [words, setWords] = useState("");
  const [name, setName] = useState("");
  const [height, setHeight] = useState("1");
  const [over, setOver] = useState(false);
  const [problem, setProblem] = useState("");
  const made = useRef<string | null>(null);

  const act = useCallback(async (action: () => Promise<Maker>) => {
    setProblem("");
    try { setMaker(await action()); } catch (cause) { setProblem(cause instanceof Error ? cause.message : "The studio didn't answer."); }
  }, []);
  useEffect(() => { void api.maker().then(setMaker).catch(() => undefined); }, []);

  const job = maker?.job?.project === project ? maker.job : null, working = maker?.job?.state === "working";
  const waiting = Boolean(maker) && (working || maker!.problem?.endsWith("…") || fetching(maker!.parts.objects) || fetching(maker!.parts.words));
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => void api.maker().then(setMaker).catch(() => undefined), 1000);
    return () => window.clearInterval(timer);
  }, [waiting]);
  useEffect(() => {
    if (job?.state !== "done" || !job.asset || made.current === job.id) return;
    made.current = job.id;
    onMade();
  }, [job, onMade]);

  if (!maker) return null;
  const { objects, words: drawing } = maker.parts, tall = Number(height);

  function choose(file: File | undefined) {
    if (!file) return;
    const wrong = pictureProblem(file);
    setProblem(wrong ?? "");
    if (wrong) return;
    setPicture(file);
    if (!name.trim()) setName(nameFor(file.name));
  }
  const make = () => act(async () => {
    await api.make(project, { name: name.trim() || nameFor(words) || "New object", height_m: tall, words: from === "words" ? words.trim() : "" }, from === "picture" ? picture : null);
    return api.maker();
  });

  const body = () => {
    if (maker.problem) return <p className="make__note">{maker.problem}</p>;
    if (objects.state !== "installed") {
      return <Download part={objects} onStart={() => void act(() => api.startMaker("objects"))} onPause={() => void act(() => api.pauseMaker("objects"))}
        what={`The studio can turn a picture into a 3D object with its own colours and surfaces, on this PC, free and offline. It's a one-time download of 12 GB that needs ${objects.space_gb} GB of disk.`} />;
    }
    if (working) {
      if (!job) return <p className="make__note">An object for another world is being made.</p>;
      return (
        <>
          {job.picture && <img className="make__picture" alt={`What ${job.label} is made from`} src={`/api/maker/picture?${job.id}-${job.stage > 1}`} />}
          <Bar label={`Making ${job.label}`} share={job.stage ? job.stage / job.stages : null} />
          <p className="make__note" role="status">{job.message} · {spent(job.seconds)}</p>
          <div className="make__actions"><Button onClick={() => void act(api.stopMaking)}>Stop</Button></div>
        </>
      );
    }
    return (
      <>
        {job?.state === "done" && job.asset && (
          <Notice role="status">{job.message} <Button onClick={() => onAdd(job.asset!)}>Put it in the world</Button></Notice>
        )}
        {job?.state === "failed" && <Notice tone="bad" role="alert">{job.message}</Notice>}
        <Tabs<From> label="Make it from" value={from} tabs={[{ id: "picture", label: "From a picture" }, { id: "words", label: "From words" }]} onChange={setFrom} />
        {from === "picture" ? (
          <label className={`make__drop${over ? " make__drop--over" : ""}`} onDragOver={(event) => { event.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
            onDrop={(event) => { event.preventDefault(); setOver(false); choose(event.dataTransfer.files[0]); }}>
            <input type="file" accept="image/png,image/jpeg,image/webp" aria-label="Picture of one thing" onChange={(event) => { choose(event.target.files?.[0]); event.target.value = ""; }} />
            {picture ? <Chosen file={picture} onBad={() => { setPicture(null); setProblem("This picture can't be read. Try a PNG or a JPEG."); }} /> : <span>Drop a picture of one thing here, or click to choose one</span>}
          </label>
        ) : drawing.state === "installed" ? (
          <textarea className="field__input make__words" aria-label="What to make" placeholder="A carved viking axe with a leather grip" maxLength={400} value={words}
            onChange={(event) => setWords(event.target.value)} />
        ) : (
          <Download part={drawing} onStart={() => void act(() => api.startMaker("words"))} onPause={() => void act(() => api.pauseMaker("words"))}
            what={`For words, the studio first draws a picture on this PC. That needs one more download of 12 GB and ${drawing.space_gb} GB of disk.`} />
        )}
        {(from === "picture" || drawing.state === "installed") && (
          <>
            <TextField label="Name" value={name} placeholder={from === "words" ? nameFor(words) : undefined} onChange={setName} />
            <NumberField label="Height" unit="m" pull={0.01} value={height} onChange={setHeight} />
            <div className="make__actions">
              <Button kind="main" disabled={!(tall > 0.01 && tall <= 260) || (from === "picture" ? !picture : !words.trim())} onClick={() => void make()}>Make it</Button>
            </div>
            <p className="make__note">It takes a few minutes and uses the whole graphics card. The local AI rests meanwhile.</p>
          </>
        )}
      </>
    );
  };

  return (
    <FieldGroup folded opened={working} title="Make something new with AI">
      <div className="make">
        {problem && <Notice tone="bad" role="alert">{problem}</Notice>}
        {body()}
      </div>
    </FieldGroup>
  );
}
