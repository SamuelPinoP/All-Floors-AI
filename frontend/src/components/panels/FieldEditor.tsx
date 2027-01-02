import { useEffect, useRef } from "react";
import { hides, OUTLINES, SIZES, type FieldForm, type FieldPulled, type FieldShape, type FieldShown, type Outline } from "../../engine/fields";
import type { Element, SpellLook } from "../../engine/spells";
import { OUTLINE_WORDS, usualField } from "../../lib/fieldWords";
import { FieldGroup, Select, Slider, Switch } from "../../ui/Field";

/** Draws what an enemy and what an ally sees inside the field that is shown in the world. */
export type DrawViews = (enemy: HTMLCanvasElement, ally: HTMLCanvasElement) => void;

const FORMS: Array<{ value: FieldForm; label: string }> = [
  { value: "wall", label: "One straight wall" }, { value: "shards", label: "Single shards" }, { value: "rising", label: "Higher towards the end" }, { value: "hall", label: "A hall with a high middle" },
];
const SHAPES: Array<{ value: Outline; label: string }> = OUTLINES.map((value) => ({ value, label: OUTLINE_WORDS[value].name }));
const WIDE = 288, HIGH = 288;

/** Shape, size and darkness of a spell that fills a space. It stands in the world meanwhile, where it can be pulled larger and smaller. Two pictures show what hides enemies' sight through both sides' eyes. */
export function FieldEditor({ shape, of, look, onChange, onCommit, onChoose, onField, drawViews, blinds }: {
  shape: FieldShape; of: Element; look?: SpellLook; onChange: (shape: FieldShape) => void; onCommit: () => void;
  /** Something was picked, and is saved at once. */
  onChoose: (shape: FieldShape) => void;
  onField: (shown: FieldShown | null, pulled?: FieldPulled) => void; drawViews: DrawViews;
  /** False when somebody chose the effects themselves: then those say whom it blinds. */
  blinds: boolean;
}) {
  const enemy = useRef<HTMLCanvasElement>(null), ally = useRef<HTMLCanvasElement>(null), change = (part: Partial<FieldShape>) => onChange({ ...shape, ...part });
  const { outline = "line" } = shape, words = OUTLINE_WORDS[outline], sizes = SIZES[outline], views = hides({ of }), stood = outline === "wall" || outline === "ring" || outline === "dome";
  // Whoever pulls it in the world changes the shape as it stands then.
  const pull = useRef<FieldPulled>(() => {});
  useEffect(() => { pull.current = (size, done) => { change(size); if (done) onCommit(); }; });
  useEffect(() => { onField({ shape, of, look }, (size, done) => pull.current(size, done)); }, [shape, of, look, onField]);
  useEffect(() => () => onField(null), [onField]);
  useEffect(() => {
    if (!views) return;
    // Three pictures of the world take a moment, so a moving slider doesn't ask for them each time.
    const timer = setTimeout(() => { if (enemy.current && ally.current) drawViews(enemy.current, ally.current); }, 140);
    return () => clearTimeout(timer);
  }, [shape, of, look, views, drawViews]);

  return <>
    {views && <FieldGroup title="What each side sees" hint={stood ? "Both are caught in it and look to its middle." : "Both stand inside and look back at you."}>
      <div className="spells__views">
        <figure className="spells__view"><canvas ref={enemy} width={WIDE} height={HIGH} role="img" aria-label="What an enemy inside sees" /><figcaption>An enemy</figcaption></figure>
        <figure className="spells__view"><canvas ref={ally} width={WIDE} height={HIGH} role="img" aria-label="What an ally inside sees" /><figcaption>An ally</figcaption></figure>
      </div>
      <Slider label={of === "mist" ? "How thick it is" : "Darkness intensity"} unit="%" min={0} max={100} step={1} value={Math.round(shape.darkness * 100)} onChange={(value) => change({ darkness: value / 100 })} onCommit={onCommit} />
      {blinds && <Switch label="Enemies inside can't see" checked={shape.blinds} onChange={(on) => onChoose({ ...shape, blinds: on })} />}
    </FieldGroup>}
    <FieldGroup title="Shape, size and time" hint="It stands in the world meanwhile. Pull its golden knobs there to make it longer, wider and higher.">
      <Select label="Shape" value={outline} options={SHAPES} onChange={(next) => onChoose(usualField(of, next, shape))} />
      {stood && <Select label="Stands" value={shape.at ?? "you"} options={[{ value: "you", label: outline === "wall" ? "In front of you" : "Around you" }, { value: "aim", label: "Where you aim" }]} onChange={(at) => onChoose({ ...shape, at: at === "aim" ? "aim" : undefined })} />}
      {of === "dark" && (outline === "line" || outline === "wall") && <Select label="Glass" value={shape.form ?? "wall"} options={FORMS} onChange={(form) => onChoose({ ...shape, form })} />}
      <Slider label={words.long} unit="m" min={sizes.long[0]} max={sizes.long[1]} step={1} value={shape.long} onChange={(long) => change({ long })} onCommit={onCommit} />
      {words.wide && <Slider label={words.wide} unit="m" min={sizes.wide[0]} max={outline === "ring" ? Math.min(sizes.wide[1], shape.long / 2) : sizes.wide[1]} step={0.5} value={shape.wide} onChange={(wide) => change({ wide })} onCommit={onCommit} />}
      <Slider label="Height" unit="m" min={sizes.high[0]} max={sizes.high[1]} step={0.5} value={shape.high} onChange={(high) => change({ high })} onCommit={onCommit} />
      <Slider label="Stays" unit="s" min={1} max={120} step={1} value={shape.stays} onChange={(stays) => change({ stays })} onCommit={onCommit} />
    </FieldGroup>
  </>;
}
