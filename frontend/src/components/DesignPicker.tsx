import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { neighbour, roundAfter, type Design, type Preview, type Round, type Stand, type StyleQuestion } from "../lib/designs";
import { Button, Spinner } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Notice, Tabs } from "../ui/Panel";
import "./DesignPicker.css";

const VIEWS = [{ id: "whole", label: "Head to foot" }, { id: "face", label: "Face" }] as const;
type View = (typeof VIEWS)[number]["id"];
const TURN = 0.45;

/** A model that turns when it is dragged. */
function Model({ open, name, view }: { open: () => Promise<Stand | null>; name: string; view: View }) {
  const canvas = useRef<HTMLCanvasElement>(null), turn = useRef(TURN), from = useRef<number | null>(null), redraw = useRef(() => {});
  const [stand, setStand] = useState<Stand | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true, made: Stand | null = null;
    open().then((next) => {
      made = next;
      if (live && next) setStand(next); else next?.dispose();
    }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; made?.dispose(); };
    // It opens once: `open` is made anew on every render of the panel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const page = canvas.current;
    if (!stand || !page) return;
    let asked = 0;
    const draw = () => {
      asked = 0;
      const dots = Math.min(2, window.devicePixelRatio || 1), wide = Math.round(page.clientWidth * dots), tall = Math.round(page.clientHeight * dots);
      if (!wide || !tall) return;
      const picture = stand.draw({ turn: turn.current, near: view === "face" ? 1 : 0 }, wide, tall);
      page.width = wide;
      page.height = tall;
      page.getContext("2d")?.drawImage(picture, 0, 0);
    };
    redraw.current = () => { asked ||= requestAnimationFrame(draw); };
    redraw.current();
    const sizes = new ResizeObserver(() => redraw.current());
    sizes.observe(page);
    return () => { cancelAnimationFrame(asked); sizes.disconnect(); };
  }, [stand, view]);

  const drag = (event: PointerEvent) => {
    if (from.current === null) return;
    turn.current += (event.clientX - from.current) * 0.011;
    from.current = event.clientX;
    redraw.current();
  };
  if (failed) return <p className="design__note">The picture could not be made.</p>;
  return <>
    {!stand && <Spinner />}
    <canvas ref={canvas} className="design__model" role="img" aria-label={name} data-ready={stand ? "" : undefined}
      onPointerDown={(event) => { from.current = event.clientX; event.currentTarget.setPointerCapture(event.pointerId); }}
      onPointerMove={drag} onLostPointerCapture={() => { from.current = null; }} />
  </>;
}

/** A spell that is cast, or an enemy that fights, again and again. */
function Moving({ play, name }: { play: (page: HTMLCanvasElement) => () => void; name: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  // It begins once: `play` is made anew on every render of the panel.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => (canvas.current ? play(canvas.current) : undefined), []);
  return <canvas ref={canvas} className="design__moving" role="img" aria-label={`${name}, again and again`} />;
}

function Shown({ preview, name, view }: { preview: Preview; name: string; view: View }) {
  if (preview.kind === "model") return <Model open={preview.open} name={name} view={view} />;
  if (preview.kind === "moving") return <Moving play={preview.play} name={name} />;
  if (preview.kind === "picture") return <img className="design__model" src={preview.url} alt={name} />;
  if (preview.kind === "loop") return <video className="design__model" src={preview.url} aria-label={name} autoPlay loop muted playsInline />;
  return <audio className="design__sound" src={preview.url} aria-label={name} controls />;
}

/** Several designs side by side, for one to be picked. It only shows them and says what was pressed: whoever opens it makes and saves them. */
export function DesignPicker({ request, rounds, question, busy, problem, picked = [], made, tall, swap, onPick, onMoreLike, onOthers, onAnswer, onClose }: {
  /** The words they were made from. */
  request: string; rounds: Round[]; question?: StyleQuestion | null; busy: boolean; problem?: string;
  /** Designs that are in the world already. */
  picked?: string[];
  /** How they were made, said as plainly as in the chat. */
  made?: string;
  /** For things that stand, like people, with a close look at the face. */
  tall?: boolean;
  /** One of them stands in the world, and a pick takes its place. */
  swap?: boolean;
  onPick: (id: string) => void; onMoreLike: (id: string) => void; onOthers: () => void; onAnswer: (id: string) => void; onClose: () => void;
}) {
  const [round, setRound] = useState(rounds.length - 1), [view, setView] = useState<View>("whole"), known = useRef(rounds.length);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    setRound((seen) => roundAfter(seen, known.current, rounds.length));
    known.current = rounds.length;
  }, [rounds.length]);
  const shown = rounds[Math.min(round, rounds.length - 1)];

  function key(event: KeyboardEvent<HTMLLIElement>, at: number, design: Design) {
    if (event.target !== event.currentTarget) return;
    if (event.key === "Enter") { event.preventDefault(); if (!busy && design.state === "ready" && !(swap && picked.includes(design.id))) onPick(design.id); return; }
    const items = [...(list.current?.children ?? [])] as HTMLElement[], across = items.filter((item) => item.offsetTop === items[0].offsetTop).length;
    const next = neighbour(event.key, at, items.length, across);
    if (next === null) return;
    event.preventDefault();
    items[next].focus();
  }

  return (
    <Dialog full title="Pick a design" onClose={onClose} actions={<>
      <Button disabled={busy} onClick={onOthers}>Others</Button>
    </>}>
      <div className="designs">
        <div className="designs__head">
          <p className="designs__request">{request}</p>
          {tall && <Tabs label="How close" value={view} tabs={VIEWS} onChange={setView} />}
        </div>
        {/* The owner turned down the look of today's people, so nothing may show them as finished designs. */}
        {tall && <Notice>These people are simple stand-ins, not finished characters.</Notice>}
        {rounds.length > 1 && <div className="designs__rounds" role="group" aria-label="Earlier designs">
          {rounds.map(({ title }, index) => (
            <Button key={index} kind="quiet" aria-pressed={index === round} onClick={() => setRound(index)}>{index + 1}. {title}</Button>
          ))}
        </div>}
        <ul className={`designs__list ${tall ? "designs__list--tall" : ""}`} ref={list} aria-busy={busy}>
          {shown.designs.map((design, index) => (
            <li key={design.id} className="design" tabIndex={index ? -1 : 0} aria-label={`${design.name}. ${design.differs}`} onKeyDown={(event) => key(event, index, design)}>
              <div className="design__stage">
                {design.state === "failed" ? <p className="design__note">This one didn't work.</p>
                  : design.state === "ready" && design.preview ? <Shown preview={design.preview} name={design.name} view={view} /> : <Spinner />}
              </div>
              <h3 className="design__name">{design.name}</h3>
              <p className="design__differs">{design.differs}</p>
              <div className="design__actions">
                <Button kind="main" disabled={busy || design.state !== "ready" || (swap && picked.includes(design.id))} aria-label={`Pick ${design.name}`} onClick={() => onPick(design.id)}>
                  {!picked.includes(design.id) ? "Pick" : swap ? "In the world" : "Add again"}</Button>
                <Button disabled={busy || design.state !== "ready"} aria-label={`More like ${design.name}`} onClick={() => onMoreLike(design.id)}>More like this</Button>
              </div>
            </li>
          ))}
        </ul>
        {problem && <Notice tone="bad" role="alert">{problem}</Notice>}
        {question && <div className="designs__question" role="group" aria-label={question.text}>
          <div className="designs__answers">
            {question.answers.map(({ id, label }) => <Button key={id} disabled={busy} onClick={() => onAnswer(id)}>{label}</Button>)}
          </div>
        </div>}
        <p className="designs__made" role="status">{busy ? "Making four more…" : made}</p>
      </div>
    </Dialog>
  );
}
