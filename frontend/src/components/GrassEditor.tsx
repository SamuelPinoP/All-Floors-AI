import { useEffect, useMemo, useState } from "react";
import type { EditScene } from "../lib/edits";
import { GRASS_LOOKS, grassEdit, grassPicture, OWN_GRASS, sameGrass, withGrass, type GrassLook } from "../lib/grass";
import { useDraft } from "../lib/useDraft";
import type { Preview } from "../types";
import { Button } from "../ui/Button";
import { ColorField, FieldGroup, Slider } from "../ui/Field";
import { Swatches } from "../ui/Swatches";
import type { WorldBrush } from "./Viewport";
import "./Editor.css";

type Way = "everywhere" | "paint" | "erase";
const HINTS: Record<Way, string> = {
  everywhere: "What you change shows on all of the grass, near and far.",
  paint: "Drag over the ground in the world to paint. The right button turns the view.",
  erase: "Drag over painted grass to make it like everywhere again.",
};

/** The grass that somebody clicked: how all of it looks, or a brush for a part of it. */
export function GrassEditor({ preview, busy, edit, tryOut, onBrush }: {
  preview: Preview; busy: boolean; edit: EditScene;
  /** Shows a change that isn't saved yet, or what is saved for null. */
  tryOut: (change: Partial<Preview> | null) => void;
  onBrush: (brush: WorldBrush | null) => void;
}) {
  const [way, setWay] = useState<Way>("everywhere"), [radius, setRadius] = useState(8), [brush, setBrush] = useState<GrassLook>(GRASS_LOOKS[2].look);
  const grass = preview.grass ?? null;
  const draft = useDraft(grass?.look ?? OWN_GRASS, (look) => tryOut(look && { grass: withGrass(grass, look) }), (look) => edit(grassEdit(look)));
  const painting = way === "paint", look = painting ? brush : draft.value;
  const change = (part: Partial<GrassLook>) => (painting ? setBrush({ ...brush, ...part }) : draft.change({ ...look, ...part }));
  const commit = () => { if (!painting) void draft.commit(); };
  const choose = (next: GrassLook) => { if (painting) setBrush(next); else void draft.choose(next); };
  const pictures = useMemo(() => GRASS_LOOKS.map(({ id, label, look: one, shown }) => ({ id, label, picture: grassPicture(one, shown) })), []);

  useEffect(() => {
    if (way === "everywhere") { onBrush(null); return; }
    const own = way === "erase" ? null : brush;
    onBrush({
      kind: "paint", radius, erase: way === "erase",
      onPaint: (points) => tryOut({ grass: withGrass(grass, own, points, radius) }),
      onStroke: (points) => void edit(grassEdit(own, points, radius)).then((done) => { if (!done) tryOut(null); }),
    });
  });
  useEffect(() => () => onBrush(null), [onBrush]);

  const slider = (label: string, key: "height" | "thickness" | "flowers", max: number, min = 0) => (
    <Slider label={label} unit="%" min={min} max={max} step={5} value={Math.round(look[key] * 100)} disabled={busy} onChange={(value) => change({ [key]: value / 100 })} onCommit={commit} />
  );

  return <div className="editor editor--panel" aria-busy={busy}>
    <div className="editor__actions" role="group" aria-label="Which grass">
      <Button aria-pressed={way === "everywhere"} onClick={() => setWay("everywhere")}>Everywhere</Button>
      <Button aria-pressed={painting} onClick={() => setWay("paint")}>Brush</Button>
      <Button aria-pressed={way === "erase"} disabled={!grass?.strokes.length} onClick={() => setWay("erase")}>Eraser</Button>
    </div>
    <p className="editor__note">{HINTS[way]}</p>
    {way !== "everywhere" && <Slider label="Brush size" unit="m" min={1} max={60} step={1} value={radius} onChange={setRadius} />}
    {way !== "erase" && <>
      <Swatches label="Ready looks" items={pictures} disabled={busy} picked={GRASS_LOOKS.find((one) => sameGrass(one.look, look))?.id ?? null}
        onPick={(id) => choose(GRASS_LOOKS.find((one) => one.id === id)!.look)} />
      <FieldGroup title="Grass">
        <ColorField label="Color" value={look.color ?? "#6d8f45"} disabled={busy} onChange={(color) => change({ color })} onCommit={commit} />
        {look.color && <Button disabled={busy} onClick={() => choose({ ...look, color: null })}>Use the land's own color</Button>}
        {slider("How high", "height", 300, 20)}
        {slider("How thick", "thickness", 200)}
        <Slider label="How dry" min={-100} max={100} step={5} value={Math.round(look.dryness * 100)} disabled={busy}
          format={(value) => (value ? `${Math.abs(value)}% ${value > 0 ? "drier" : "fresher"}` : "As the land")} onChange={(value) => change({ dryness: value / 100 })} onCommit={commit} />
      </FieldGroup>
      <FieldGroup title="Flowers">
        {slider("How many", "flowers", 300)}
        <ColorField label="Color of the flowers" value={look.flower_color ?? "#ffd23c"} disabled={busy} onChange={(flower_color) => change({ flower_color, flowers: Math.max(look.flowers, 1) })} onCommit={commit} />
        {look.flower_color && <Button disabled={busy} onClick={() => choose({ ...look, flower_color: null })}>Mixed colors</Button>}
      </FieldGroup>
    </>}
    {grass && <Button kind="danger" disabled={busy} onClick={() => { setWay("everywhere"); void edit(grassEdit(null)); }}>Back to the land's own grass</Button>}
  </div>;
}
