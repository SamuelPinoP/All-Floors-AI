import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { SceneObject } from "../types";
import { FIRST_VIEW, inReach, type AssetView, type Turntable } from "../viewport/turntable";
import { Button, Spinner } from "../ui/Button";
import { Select, Switch } from "../ui/Field";
import { Dialog } from "../ui/Dialog";
import { Facts, Notice, Tabs } from "../ui/Panel";
import type { WorldLook } from "../viewport/worldLook";
import "./AssetWindow.css";

const LEVELS = ["Up close", "Further away", "Far away"];
const LOOKS: ReadonlyArray<{ id: WorldLook; label: string }> = [{ id: "finished", label: "Finished" }, { id: "clay", label: "Clay" }, { id: "wireframe", label: "Wireframe" }];
const TURNS: Record<string, [turn: number, tilt: number, near: number]> = {
  ArrowLeft: [-0.15, 0, 1], ArrowRight: [0.15, 0, 1], ArrowUp: [0, 0.1, 1], ArrowDown: [0, -0.1, 1], "+": [0, 0, 1.15], "=": [0, 0, 1.15], "-": [0, 0, 1 / 1.15],
};
const count = new Intl.NumberFormat("en-US");

/** One model by itself: turn it around, see what it costs a game, and save it for one. */
export function AssetWindow({ thing, busy, inspect, onAdd, onEdit, onSave, onClose }: {
  thing: SceneObject; busy: boolean;
  inspect: (thing: SceneObject) => Promise<Turntable | null>;
  /** Left out when it stands in the world already. */
  onAdd?: () => void;
  /** Opens it to change its parts. */
  onEdit: () => void; onSave: () => Promise<void>; onClose: () => void;
}) {
  const [table, setTable] = useState<Turntable | null>(null);
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  const [shown, setShown] = useState<Pick<AssetView, "level" | "look" | "solid" | "clip">>({ level: 0, look: "finished", solid: false });
  const stage = useRef<HTMLCanvasElement>(null), view = useRef<AssetView>(FIRST_VIEW), turning = useRef(true), pointer = useRef<[number, number] | null>(null), stale = useRef(true);

  useEffect(() => {
    let live = true, made: Turntable | null = null;
    inspect(thing).then((next) => {
      made = next;
      if (live && next) {
        setTable(next);
        if (next.facts.clips.length) setShown((now) => ({ ...now, clip: next.facts.clips[0] }));
      } else next?.dispose();
    }).catch((cause: Error) => { if (live) setProblem(cause.message); });
    return () => { live = false; made?.dispose(); };
  }, [thing, inspect]);

  useEffect(() => { view.current = { ...view.current, ...shown, at: 0 }; stale.current = true; }, [shown]);

  useEffect(() => {
    const canvas = stage.current;
    if (!table || !canvas) return;
    // It turns by itself until someone takes hold of it.
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    turning.current &&= !calm;
    let request = 0, last = performance.now();
    const frame = (now: number) => {
      const past = Math.min(0.1, (now - last) / 1000), dots = Math.min(2, window.devicePixelRatio || 1);
      const wide = Math.max(1, Math.round(canvas.clientWidth * dots)), tall = Math.max(1, Math.round(canvas.clientHeight * dots));
      last = now;
      if (turning.current) view.current = { ...view.current, turn: view.current.turn + past * 0.45 };
      // Whoever wants things to keep still picks a movement to see it, and not the first one.
      if (view.current.clip && (!calm || view.current.clip !== table.facts.clips[0])) { view.current = { ...view.current, at: (view.current.at ?? 0) + past }; stale.current = true; }
      if (turning.current || stale.current || canvas.width !== wide || canvas.height !== tall) {
        stale.current = false;
        const picture = table.draw(view.current, wide, tall);
        if (canvas.width !== wide || canvas.height !== tall) { canvas.width = wide; canvas.height = tall; }
        const context = canvas.getContext("2d");
        context?.clearRect(0, 0, wide, tall);
        context?.drawImage(picture, 0, 0);
      }
      request = requestAnimationFrame(frame);
    };
    request = requestAnimationFrame(frame);
    // React listens to the wheel passively, which would let the window scroll along.
    const zoom = (event: WheelEvent) => { event.preventDefault(); move(0, 0, Math.exp(-event.deltaY * 0.0012)); };
    canvas.addEventListener("wheel", zoom, { passive: false });
    return () => { cancelAnimationFrame(request); canvas.removeEventListener("wheel", zoom); };
  }, [table]);

  function move(turn: number, tilt: number, near: number) {
    const now = view.current;
    turning.current = false;
    stale.current = true;
    view.current = inReach({ ...now, turn: now.turn + turn, tilt: now.tilt + tilt, near: now.near * near });
  }

  function drag(event: PointerEvent<HTMLCanvasElement>) {
    const from = pointer.current;
    if (!from) return;
    move((event.clientX - from[0]) * 0.009, (event.clientY - from[1]) * 0.007, 1);
    pointer.current = [event.clientX, event.clientY];
  }

  function key(event: KeyboardEvent) {
    const by = TURNS[event.key];
    if (!by) return;
    event.preventDefault();
    move(...by);
  }

  async function save() {
    setSaving(true);
    setProblem("");
    try { await onSave(); } catch (cause) { setProblem(cause instanceof Error ? cause.message : "The file could not be made."); }
    setSaving(false);
  }

  const facts = table?.facts, metres = facts?.size.map((side) => String(Number(side.toFixed(side < 10 ? 2 : 1)))).join(" × ");
  return (
    <Dialog wide title={thing.label} onClose={onClose} actions={<>
      <Button disabled={!table} onClick={onEdit}>Edit the model</Button>
      {onAdd && <Button disabled={busy} onClick={onAdd}>Add to the world</Button>}
      <Button kind="main" disabled={!table || saving} onClick={() => void save()}>{saving ? "Saving…" : "Save for a game"}</Button>
    </>}>
      <div className="asset">
        <div className="asset__stage">
          {!table && !problem && <Spinner />}
          <canvas ref={stage} className="asset__canvas" role="img" tabIndex={0} aria-label={`${thing.label}. Turn it with the arrow keys, and press + or - to go closer or back.`}
            onPointerDown={(event) => { turning.current = false; pointer.current = [event.clientX, event.clientY]; event.currentTarget.setPointerCapture(event.pointerId); }}
            onPointerMove={drag} onLostPointerCapture={() => { pointer.current = null; }} onKeyDown={key} />
          {table && <p className="asset__hint">Drag to turn, scroll to go closer</p>}
        </div>
        <div className="asset__side">
          {problem && <Notice tone="bad" role="alert">{problem}</Notice>}
          {facts && <>
            <Tabs label="How it is drawn" value={shown.look} tabs={LOOKS} onChange={(look) => setShown((now) => ({ ...now, look }))} />
            <Facts rows={[
              ["Size", `${metres} m`],
              ["Triangles", facts.triangles.length > 1 ? null : count.format(facts.triangles[0])],
              ["Pictures", facts.pictures.count ? `${facts.pictures.count}, up to ${count.format(facts.pictures.side)} px` : "None, it is painted"],
            ]} />
            {facts.triangles.length > 1 && <div className="asset__levels" role="radiogroup" aria-labelledby="asset-levels">
              <p className="asset__heading" id="asset-levels">Triangles at each level of detail</p>
              {facts.triangles.map((triangles, level) => (
                <button key={LEVELS[level]} type="button" role="radio" className="asset__level" aria-checked={shown.level === level}
                  onClick={() => setShown((now) => ({ ...now, level }))}>
                  {LEVELS[level]}<span className="asset__count">{count.format(triangles)}</span>
                </button>
              ))}
            </div>}
            {facts.solid && <Switch label="Show its collision shape" checked={shown.solid} onChange={(solid) => setShown((now) => ({ ...now, solid }))} />}
            {shown.clip && <Select label="Movement" value={shown.clip} options={facts.clips.map((name) => ({ value: name, label: name }))} onChange={(clip) => setShown((now) => ({ ...now, clip }))} />}
            <p className="asset__note">{facts.clips.length
              ? `The ZIP holds a GLB with its skeleton, its skin and ${facts.clips.length} movements, for Unreal, Unity, Godot and Blender.`
              : "The ZIP holds a GLB with every level of detail and its collision shape, for Unreal, Unity, Godot and Blender."}</p>
          </>}
        </div>
      </div>
    </Dialog>
  );
}
