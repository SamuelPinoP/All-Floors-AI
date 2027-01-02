import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import * as THREE from "three";
import type { SceneObject } from "../types";
import { Clay, formed, NO_FORM, type Brush, type Form } from "../viewport/editor/clay";
import { added, boxOf, copied, cut, lookOf, mirrored, openDraft, painted, posed, renamed, reshaped, SHAPES, split, spotOf, stepBy, stepOn, stepsFrom, turningAt, unpainted, without, type Draft, type Look, type Marks, type Part, type Spot, type Steps, type Vec3 } from "../viewport/editor/draft";
import { FENCE } from "../viewport/editor/marks";
import type { BenchView, Tool, Workbench } from "../viewport/editor/workbench";
import { writeDraft } from "../viewport/editor/write";
import type { Glb } from "../viewport/models/glbFile";
import type { ViewportHandle } from "./Viewport";
import { KEYS } from "../lib/shortcuts";
import { Button, IconButton, Spinner } from "../ui/Button";
import { ColorField, FieldGroup, Select, Slider, Switch, TextField, VectorField } from "../ui/Field";
import { ConfirmDialog, Dialog } from "../ui/Dialog";
import { Notice, Tabs } from "../ui/Panel";
import { Copy, Eye, EyeOff, Focus, Layers, Move, Redo, Resize, Sparkles, Trash, Turn, Undo } from "./Icons";
import "./ModelEditor.css";

const TOOLS = [
  { tool: "move", label: "Move", keys: KEYS.move, icon: Move }, { tool: "turn", label: "Turn", keys: KEYS.turn, icon: Turn }, { tool: "resize", label: "Resize", keys: KEYS.resize, icon: Resize }, { tool: "point", label: "Turning point", keys: "O", icon: Focus },
  { tool: "sculpt", label: "Sculpt", keys: "T", icon: Sparkles }, { tool: "cut", label: "Cut out", keys: "C", icon: Layers },
] as const;
const BRUSHES: ReadonlyArray<{ id: Brush; label: string }> = [{ id: "grab", label: "Grab" }, { id: "pull", label: "Pull" }, { id: "push", label: "Push" }, { id: "smooth", label: "Smooth" }, { id: "flatten", label: "Flatten" }];
const FORMS: ReadonlyArray<{ key: keyof Form; label: string; min: number; max: number; step: number; unit?: string }> = [
  { key: "swell", label: "Thicker or thinner", min: -1, max: 1, step: 0.02 }, { key: "taper", label: "Narrower at one end", min: -0.95, max: 0.95, step: 0.05 },
  { key: "twist", label: "Twist", min: -180, max: 180, step: 1, unit: "°" }, { key: "bend", label: "Bend", min: -120, max: 120, step: 1, unit: "°" }, { key: "smooth", label: "Smoother", min: 0, max: 1, step: 0.05 },
];
const TURNS: Record<string, [number, number, number]> = { ArrowLeft: [-0.12, 0, 1], ArrowRight: [0.12, 0, 1], ArrowUp: [0, 0.1, 1], ArrowDown: [0, -0.1, 1], "+": [0, 0, 1.15], "=": [0, 0, 1.15], "-": [0, 0, 1 / 1.15] };
const START: BenchView = { turn: 0.7, tilt: 0.32, near: 1, at: new THREE.Vector3() };
const SPOTS: ReadonlyArray<{ spot: Spot; label: string }> = [
  { spot: "middle", label: "Middle" }, { spot: "top", label: "Top" }, { spot: "bottom", label: "Bottom" }, { spot: "left", label: "Left" }, { spot: "right", label: "Right" }, { spot: "front", label: "Front" }, { spot: "back", label: "Back" },
];
const short = (value: number) => String(Number(value.toFixed(3)));

/** How large a part is along its own sides, in metres, and how large its shape is before it is scaled. */
function sizeOf(part: Part): { shape: THREE.Vector3; size: THREE.Vector3 } {
  const shape = boxOf([{ ...part, position: [0, 0, 0], turn: [0, 0, 0, 1], scale: [1, 1, 1] }]).getSize(new THREE.Vector3());
  return { shape, size: shape.clone().multiply(new THREE.Vector3(...part.scale)) };
}
const degrees = (part: Part) => { const { x, y, z } = new THREE.Euler().setFromQuaternion(new THREE.Quaternion(...part.turn), "YXZ"); return [x, y, z].map(THREE.MathUtils.radToDeg); };

/** Numbers that are typed first and count when the field is left. */
function Numbers({ label, values, pull, min, onChange }: { label: string; values: number[]; pull: number; min?: number; onChange: (values: Vec3) => void }) {
  const [typed, setTyped] = useState<string[] | null>(null);
  const commit = () => {
    const next = typed?.map(Number);
    setTyped(null);
    if (next?.every((value, i) => Number.isFinite(value) && (min === undefined || value >= min) && typed![i] !== "") && next.some((value, i) => Math.abs(value - values[i]) > 5e-4)) onChange(next as Vec3);
  };
  return <VectorField label={label} pull={pull} min={min} values={typed ?? values.map(short)} onCommit={commit} onChange={(index, value) => setTyped((now) => (now ?? values.map(short)).map((old, i) => (i === index ? value : old)))} />;
}

/** A name that counts when the field is left. */
function PartName({ name, onChange }: { name: string; onChange: (name: string) => void }) {
  const [typed, setTyped] = useState(name), commit = () => { if (typed.trim() && typed.trim() !== name) onChange(typed.trim()); else setTyped(name); };
  return <TextField label="Name of this part" value={typed} maxLength={60} onChange={setTyped} onBlur={commit} onKeyDown={(event) => { if (event.key === "Enter") commit(); }} />;
}

/** Changes a model part by part: where its parts are, how they are shaped and what they look like. */
export function ModelEditor({ thing, placed, copies, view, onPutBack, onKeep, onClose }: {
  thing: SceneObject;
  /** It stands in the world, so the changed one can take its place. */
  placed: boolean;
  /** How many copies of this model are in the world. */
  copies: number;
  view: () => ViewportHandle | null;
  /** Puts the changed model where the old one stands. False when that didn't work. */
  onPutBack: (file: File, every: boolean) => Promise<boolean>;
  /** Keeps the changed model in the library, to place again. */
  onKeep: (name: string, file: File) => Promise<void>;
  onClose: () => void;
}) {
  const [steps, setSteps] = useState<Steps | null>(null), [trying, setTrying] = useState<Draft | null>(null), [picked, setPicked] = useState<{ id: string; skin: number } | null>(null);
  const [tool, setTool] = useState<Tool>("move"), [brush, setBrush] = useState({ brush: "grab" as Brush, reach: 0.25, strength: 0.5 }), [form, setForm] = useState(NO_FORM), [marks, setMarks] = useState<Marks | null>(null), [erasing, setErasing] = useState(false), [fence, setFence] = useState(FENCE);
  const [everywhere, setEverywhere] = useState(false), [every, setEvery] = useState(false), [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [problem, setProblem] = useState(""), [saving, setSaving] = useState(false), [opened, setOpened] = useState<Draft | null>(null), [saved, setSaved] = useState<Draft | null>(null), [leaving, setLeaving] = useState(false), [said, setSaid] = useState(""), [name, setName] = useState<string | null>(null);
  const stage = useRef<HTMLCanvasElement>(null), bench = useRef<Workbench | null>(null), source = useRef<Glb | null>(null), look = useRef(START), stale = useRef(true);
  const hold = useRef<{ x: number; y: number; moved: boolean; way: "turn" | "slide" | "sculpt" | "cut" } | null>(null);
  const draft = steps?.all[steps.at] ?? null, part = draft?.find(({ id }) => id === picked?.id) ?? null, skin = part ? Math.min(picked!.skin, part.skins.length - 1) : 0;

  const step = useCallback((change: (draft: Draft) => Draft) => {
    setTrying(null); setForm(NO_FORM); setSaid(""); setMarks(null);
    setSteps((now) => now && stepOn(now, change(now.all[now.at])));
  }, []);
  const go = (by: number) => { setTrying(null); setForm(NO_FORM); setMarks(null); setSteps((now) => now && stepBy(now, by)); };

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const model = await openDraft(await (await view()!.modelFile(thing)).arrayBuffer());
        if (!live) return;
        source.current = model.source;
        setSteps(stepsFrom(model.draft)); setOpened(model.draft); setSaved(model.draft);
      } catch (cause) { if (live) setProblem(cause instanceof Error ? cause.message : "This model could not be opened."); }
    })();
    return () => { live = false; };
  }, [thing, view]);

  const ready = Boolean(draft);
  useEffect(() => {
    const canvas = stage.current;
    if (!ready || !canvas) return;
    const table = view()?.workbench(canvas, {
      onPose: (id, pose) => step((now) => posed(now, id, pose)),
      onShape: (id, shapes) => step((now) => reshaped(now, id, shapes)),
      onPoint: (id, point) => step((now) => turningAt(now, id, point)),
    });
    if (!table) return;
    bench.current = table;
    let request = 0;
    const frame = () => {
      const dots = Math.min(2, window.devicePixelRatio || 1), wide = Math.max(1, Math.round(canvas.clientWidth * dots)), tall = Math.max(1, Math.round(canvas.clientHeight * dots));
      if (stale.current || canvas.width !== wide || canvas.height !== tall) {
        stale.current = false;
        const picture = table.draw(look.current, wide, tall);
        if (canvas.width !== wide || canvas.height !== tall) { canvas.width = wide; canvas.height = tall; }
        const context = canvas.getContext("2d");
        context?.clearRect(0, 0, wide, tall);
        if (picture) context?.drawImage(picture, 0, 0);
      }
      request = requestAnimationFrame(frame);
    };
    request = requestAnimationFrame(frame);
    // React listens to the wheel passively, which would let the window scroll along.
    const zoom = (event: WheelEvent) => { event.preventDefault(); turn(0, 0, Math.exp(-event.deltaY * 0.0012)); };
    canvas.addEventListener("wheel", zoom, { passive: false });
    return () => { cancelAnimationFrame(request); canvas.removeEventListener("wheel", zoom); table.dispose(); bench.current = null; };
  }, [ready, view, step]);

  useEffect(() => { if (draft) { bench.current?.show(trying ?? draft, picked?.id ?? null, tool, hidden); stale.current = true; } }, [draft, trying, picked, tool, hidden]);

  useEffect(() => { bench.current?.showMarks(tool === "cut" ? marks : null); stale.current = true; }, [draft, picked, tool, marks]);

  function turn(by: number, tilt: number, near: number) {
    const now = look.current;
    look.current = { ...now, turn: now.turn + by, tilt: THREE.MathUtils.clamp(now.tilt + tilt, -1.2, 1.5), near: THREE.MathUtils.clamp(now.near * near, 0.4, 14) };
    stale.current = true;
  }

  const spot = (event: PointerEvent<HTMLCanvasElement>): [number, number] => {
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
    return [((event.clientX - left) / width) * 2 - 1, 1 - ((event.clientY - top) / height) * 2];
  };
  /** Marks what is under the brush, or takes its mark away. False when the brush isn't over the part. */
  function mark(x: number, y: number): boolean {
    const found = bench.current?.under(x, y, brush.reach, fence);
    if (!found) return false;
    setMarks((was) => found.map((faces, k) => { const next = new Set(was?.[k]); for (const face of faces) if (erasing) next.delete(face); else next.add(face); return next; }));
    return true;
  }
  function cutOut() {
    const next = draft && part && marks && cut(draft, part.id, marks);
    if (!next) { setSaid("Mark a share of this part first, and leave some of it."); return; }
    step(() => next.draft);
    setPicked({ id: next.id, skin: 0 }); setTool("move");
  }
  function down(event: PointerEvent<HTMLCanvasElement>) {
    const table = bench.current;
    // The handles have the pointer already.
    if (!table || table.busy) return;
    if (tool === "cut" && event.button === 0 && !event.shiftKey && mark(...spot(event))) hold.current = { x: event.clientX, y: event.clientY, moved: true, way: "cut" };
    if (hold.current?.way === "cut") return event.currentTarget.setPointerCapture(event.pointerId);
    const slide = event.button !== 0 || event.shiftKey, sculpting = !slide && tool === "sculpt" && table.touch(...spot(event), brush, true);
    hold.current = { x: event.clientX, y: event.clientY, moved: sculpting, way: slide ? "slide" : sculpting ? "sculpt" : "turn" };
    event.currentTarget.setPointerCapture(event.pointerId);
    stale.current = true;
  }
  function move(event: PointerEvent<HTMLCanvasElement>) {
    const table = bench.current, held = hold.current;
    if (!table) return;
    stale.current = true;
    if (!held) { if (tool === "sculpt" || tool === "cut") table.hover(...spot(event), brush.reach); return; }
    const x = event.clientX - held.x, y = event.clientY - held.y;
    if (!held.moved && Math.hypot(x, y) < 4) return;
    held.moved = true;
    if (held.way === "cut") { mark(...spot(event)); table.hover(...spot(event), brush.reach); return; }
    if (held.way === "sculpt") { table.touch(...spot(event), brush, false); table.hover(...spot(event), brush.reach); return; }
    held.x = event.clientX; held.y = event.clientY;
    if (held.way === "turn") return turn(-x * 0.008, y * 0.007, 1);
    const { camera } = table, far = camera.position.distanceTo(new THREE.Vector3()) * 0.0011, right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion), up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    look.current = { ...look.current, at: look.current.at.clone().addScaledVector(right, -x * far).addScaledVector(up, y * far) };
  }
  function up(event: PointerEvent<HTMLCanvasElement>) {
    const held = hold.current, table = bench.current;
    hold.current = null;
    if (!held || !table) return;
    if (held.way === "sculpt") table.lift(); else if (!held.moved && held.way === "turn") {
      const hit = table.pick(...spot(event)), point = tool === "point" && hit && hit.id === part?.id ? table.spot(...spot(event)) : null;
      // A click on the part itself puts its turning point there.
      if (point) { step((now) => turningAt(now, hit!.id, point)); return; }
      // A brush that just misses its part shouldn't let go of it.
      if (hit || (tool !== "cut" && tool !== "sculpt")) { if (hit?.id !== picked?.id) setMarks(null); setPicked(hit); }
    }
    stale.current = true;
  }

  const make = (change: (draft: Draft) => { draft: Draft; id: string }) => { if (!draft) return; const next = change(draft); step(() => next.draft); setPicked({ id: next.id, skin: 0 }); if (tool === "sculpt" || tool === "cut") setTool("move"); };
  const remove = () => { if (part && draft && draft.length > 1) { step((now) => without(now, part.id)); setPicked(null); } };
  function key(event: KeyboardEvent) {
    const typing = event.target instanceof HTMLInputElement && event.target.type !== "range" && event.target.type !== "checkbox", control = event.ctrlKey || event.metaKey, letter = event.key.toLowerCase();
    if (typing) return;
    const chosen = TOOLS.find(({ keys }) => keys.toLowerCase() === letter);
    if (control && letter === "z") go(event.shiftKey ? 1 : -1);
    else if (control && letter === "y") go(1);
    else if (control && letter === "d" && part) make((now) => copied(now, part.id));
    else if (!control && (event.key === "Delete" || event.key === "Backspace") && part) remove();
    else if (!control && chosen) setTool(chosen.tool);
    else if (TURNS[event.key] && event.target === stage.current) turn(...TURNS[event.key]);
    else return;
    event.preventDefault();
  }

  const colour = useRef<Partial<Look>>({});
  const tryLook = (change: Partial<Look>) => { if (!draft || !part) return; colour.current = { ...colour.current, ...change }; setTrying(painted(draft, part.id, skin, colour.current, everywhere)); };
  const keepLook = () => { const change = colour.current; colour.current = {}; if (part && Object.keys(change).length) step((now) => painted(now, part.id, skin, change, everywhere)); };
  const shapes = useMemo(() => part?.skins.map(({ geometry }) => geometry) ?? [], [part]);
  const tryForm = (change: Partial<Form>) => { if (!draft || !part) return; const next = { ...form, ...change }; setForm(next); setTrying(reshaped(draft, part.id, formed(shapes, next))); };
  const keepForm = () => { if (part && FORMS.some(({ key: one }) => form[one])) { const next = formed(shapes, form); step((now) => reshaped(now, part.id, next)); } };
  function takeApart() {
    if (!draft || !part) return;
    const pieces = new Clay(shapes).pieces();
    if (pieces.length < 2) setSaid(`${part.name} is one piece, so it can't come apart.`); else { step((now) => split(now, part.id, pieces)); setSaid(`${part.name} came apart into ${pieces.length} parts.`); }
  }

  /** Kept nowhere yet: not in the world, and not as a new model. */
  const changed = draft !== saved, file = () => new File([writeDraft(source.current!, draft!, thing.label)], "model.glb", { type: "model/gltf-binary" });
  async function save(how: () => Promise<boolean | void>, done: string) {
    setSaving(true); setProblem("");
    try { if ((await how()) !== false) { setSaved(draft); setSaid(done); } } catch (cause) { setProblem(cause instanceof Error ? cause.message : "The model could not be saved."); }
    setSaving(false);
  }
  const close = () => { if (changed) setLeaving(true); else onClose(); };
  const shown = part && lookOf((trying ?? draft!).find(({ id }) => id === part.id)!.skins[skin].surface), sizes = part && sizeOf(part);

  return (
    <Dialog full title={`Edit ${thing.label}`} onClose={close} actions={<>
      {placed && copies > 1 && <div className="bench__every"><Switch label={`Change all ${copies} copies`} checked={every} onChange={setEvery} /></div>}
      <Button disabled={!draft || saving} onClick={() => setName(`${thing.label} 2`)}>Save as a new model</Button>
      {placed && <Button kind="main" disabled={!draft || draft === opened || saving} onClick={() => void save(async () => { const done = await onPutBack(file(), every); if (done) onClose(); return done; }, "")}>{saving ? "Saving…" : "Save"}</Button>}
    </>}>
      <div className="bench" onKeyDown={key}>
        <div className="bench__parts">
          <div>
            <p className="bench__heading" id="bench-parts">Parts</p>
            <ul className="bench__list" aria-labelledby="bench-parts">
              {draft?.map(({ id, name: called }) => (
                <li key={id} className="bench__row" data-picked={id === part?.id || undefined} data-hidden={hidden.has(id) || undefined}>
                  <button type="button" className="bench__part" aria-pressed={id === part?.id} onClick={() => { setMarks(null); setPicked({ id, skin: 0 }); }}>{called}</button>
                  <IconButton label={hidden.has(id) ? `Show ${called}` : `Hide ${called}`} tip="left" onClick={() => setHidden((was) => { const next = new Set(was); if (!next.delete(id)) next.add(id); return next; })}>{hidden.has(id) ? <EyeOff size={14} /> : <Eye size={14} />}</IconButton>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="bench__heading">Add a shape</p>
            <div className="bench__shapes">{SHAPES.map(({ kind, label }) => <Button key={kind} disabled={!draft} onClick={() => make((was) => added(was, kind))}>{label}</Button>)}</div>
          </div>
        </div>
        <div className="bench__stage">
          {!draft && !problem && <Spinner />}
          <canvas ref={stage} className="bench__canvas" data-tool={tool} role="img" tabIndex={0} aria-label={`${thing.label}. Turn it with the arrow keys, and press + or - to go closer or back. Choose a part in the list to change it.`}
            onPointerDown={down} onPointerMove={move} onPointerUp={up} onLostPointerCapture={() => { hold.current = null; }} onContextMenu={(event) => event.preventDefault()} />
          {draft && <div className="bench__tools" role="toolbar" aria-label="Tools">
            {TOOLS.map(({ tool: one, label, keys, icon: Icon }) => <IconButton key={one} label={label} keys={keys} aria-pressed={tool === one} onClick={() => setTool(one)}><Icon size={16} /></IconButton>)}
            <span className="bench__gap" />
            <IconButton label="Undo" keys="Ctrl+Z" disabled={!steps?.at} onClick={() => go(-1)}><Undo size={16} /></IconButton>
            <IconButton label="Redo" keys="Ctrl+Y" disabled={!steps || steps.at === steps.all.length - 1} onClick={() => go(1)}><Redo size={16} /></IconButton>
          </div>}
          {draft && <p className="bench__hint">{!part ? "Click a part to change it. Drag to turn, scroll to go closer, right-drag to slide." : tool === "sculpt" ? `Drag on ${part.name} to shape it` : tool === "cut" ? `Drag over what should come out of ${part.name}` : tool === "point" ? `Click on ${part.name} where it should turn, or pull the handles` : `Pull the handles, or type numbers for ${part.name}`}</p>}
        </div>
        <div className="bench__side">
          {problem && <Notice tone="bad" role="alert">{problem}</Notice>}
          {said && <Notice role="status">{said}</Notice>}
          {part && shown && sizes ? <>
            <PartName key={`${part.id} ${part.name}`} name={part.name} onChange={(value) => step((was) => renamed(was, part.id, value))} />
            <div className="bench__buttons">
              <Button onClick={() => make((was) => copied(was, part.id))}><Copy size={14} />Duplicate</Button>
              <Button onClick={() => make((was) => mirrored(was, part.id))}>Mirror</Button>
              <Button onClick={takeApart}>Take apart</Button>
              <Button kind="danger" disabled={draft!.length < 2} onClick={remove}><Trash size={14} />Delete</Button>
            </div>
            {tool === "sculpt" && <FieldGroup title="Brush">
              <Tabs label="What the brush does" value={brush.brush} tabs={BRUSHES} onChange={(next) => setBrush((was) => ({ ...was, brush: next }))} />
              <Slider label="Size" min={0.02} max={1} step={0.01} value={brush.reach} onChange={(reach) => setBrush((was) => ({ ...was, reach }))} />
              {brush.brush !== "grab" && <Slider label="Strength" min={0.05} max={1} step={0.05} value={brush.strength} onChange={(strength) => setBrush((was) => ({ ...was, strength }))} />}
            </FieldGroup>}
            {(tool === "point" || tool === "turn") && <FieldGroup title="Turns around" hint={tool === "point" ? "Drag the handles, click on the part, or choose one of its sides. The part itself stays where it is." : "The dot shows the point. Choose one of its sides here, or place it by hand with Turning point."}>
              <div className="bench__shapes">{SPOTS.map(({ spot: one, label }) => <Button key={one} onClick={() => step((was) => turningAt(was, part.id, spotOf(part, one)))}>{label}</Button>)}</div>
            </FieldGroup>}
            {tool === "cut" && <FieldGroup title="Cut out" hint="Mark an area, then make it a part of its own. It keeps its pictures, and can have a color of its own.">
              <Slider label="Size" min={0.02} max={1} step={0.01} value={brush.reach} onChange={(reach) => setBrush((was) => ({ ...was, reach }))} />
              <Slider label="Stops at edges of" min={10} max={90} step={5} unit="°" value={fence.crease} onChange={(crease) => setFence((was) => ({ ...was, crease }))} />
              <Switch label="Stop at another surface" checked={fence.border} onChange={(border) => setFence((was) => ({ ...was, border }))} />
              <Switch label="Take marks away" checked={erasing} onChange={setErasing} />
              <div className="bench__buttons">
                <Button kind="main" disabled={!marks?.some(({ size }) => size)} onClick={cutOut}>Make it a part</Button>
                <Button disabled={!marks} onClick={() => setMarks(null)}>Clear</Button>
              </div>
            </FieldGroup>}
            <FieldGroup title="Look">
              {part.skins.length > 1 && <Select label="Surface" value={String(skin)} options={part.skins.map(({ surface }, i) => ({ value: String(i), label: surface.name.replace(/^M_/, "").replaceAll("_", " ") }))} onChange={(value) => { setTrying(null); setPicked({ id: part.id, skin: Number(value) }); }} />}
              <ColorField label="Color" value={shown.color} onChange={(color) => tryLook({ color })} onCommit={keepLook} />
              <Slider label="Roughness" min={0} max={1} step={0.01} value={shown.roughness} onChange={(roughness) => tryLook({ roughness })} onCommit={keepLook} />
              <Slider label="Metal" min={0} max={1} step={0.01} value={shown.metalness} onChange={(metalness) => tryLook({ metalness })} onCommit={keepLook} />
              <Slider label="Solid" min={0.05} max={1} step={0.01} value={shown.opacity} onChange={(opacity) => tryLook({ opacity })} onCommit={keepLook} />
              <ColorField label="Glow" value={shown.glow} onChange={(glow) => tryLook({ glow })} onCommit={keepLook} />
              <Switch label="On every part with this surface" checked={everywhere} onChange={setEverywhere} />
              {part.skins[skin].surface.first && <Button onClick={() => step((was) => unpainted(was, part.id, skin))}>Back to how it was</Button>}
            </FieldGroup>
            <FieldGroup title="Place">
              <Numbers key={`p${part.id}`} label="Position (m)" pull={0.01} values={part.position} onChange={(position) => step((was) => posed(was, part.id, { position }))} />
              <Numbers key={`s${part.id}`} label="Size (m)" pull={0.01} min={0.001} values={sizes.size.toArray()} onChange={(size) => step((was) => posed(was, part.id, { scale: size.map((side, i) => (sizes.shape.getComponent(i) > 1e-6 ? side / sizes.shape.getComponent(i) : part.scale[i])) as Vec3 }))} />
              <Numbers key={`t${part.id}`} label="Turn (°)" pull={0.5} values={degrees(part)} onChange={([x, y, z]) => step((was) => posed(was, part.id, { turn: new THREE.Quaternion().setFromEuler(new THREE.Euler(...[x, y, z].map(THREE.MathUtils.degToRad) as Vec3, "YXZ")).toArray() as Part["turn"] }))} />
            </FieldGroup>
            <FieldGroup title="Shape">
              {FORMS.map(({ key: one, label, ...range }) => <Slider key={one} label={label} {...range} value={form[one]} onChange={(value) => tryForm({ [one]: value })} onCommit={keepForm} />)}
            </FieldGroup>
          </> : draft && <p className="bench__note">Choose a part in the picture or in the list. You can move it, turn it, resize it, reshape it and give it another look, and take every step back.</p>}
        </div>
      </div>
      {leaving && <ConfirmDialog title="Leave without saving?" action="Leave" onConfirm={onClose} onClose={() => setLeaving(false)}>Your changes to {thing.label} aren't saved yet.</ConfirmDialog>}
      {name !== null && <Dialog title="Save as a new model" onClose={() => setName(null)} actions={<>
        <Button onClick={() => setName(null)}>Cancel</Button>
        <Button kind="main" disabled={!name.trim() || saving} onClick={() => { const called = name.trim(); setName(null); void save(() => onKeep(called, file()), `${called} is in Add now, under Your models.`); }}>Save</Button>
      </>}><TextField label="Name" value={name} maxLength={80} onChange={setName} /></Dialog>}
    </Dialog>
  );
}
