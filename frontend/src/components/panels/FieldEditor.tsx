import { useEffect, useRef } from "react";
import type { FieldForm, FieldPulled, FieldShape } from "../../engine/fields";
import { FieldGroup, Select, Slider, Switch } from "../../ui/Field";

/** Draws what an enemy and what an ally sees inside the field that is shown in the world. */
export type DrawViews = (enemy: HTMLCanvasElement, ally: HTMLCanvasElement) => void;

const FORMS: Array<{ value: FieldForm; label: string }> = [
  { value: "wall", label: "One straight wall" }, { value: "shards", label: "Single shards" }, { value: "rising", label: "Higher towards the end" }, { value: "hall", label: "A hall with a high middle" },
];
const WIDE = 288, HIGH = 288;

/** Size and darkness of a field spell. The dark glass stands in the world meanwhile, and two pictures show it through both sides' eyes. */
export function FieldEditor({ shape, onChange, onCommit, onField, drawViews, onBlinds, onForm }: {
  shape: FieldShape; onChange: (shape: FieldShape) => void; onCommit: () => void;
  onField: (shape: FieldShape | null, pulled?: FieldPulled) => void; drawViews: DrawViews;
  /** Left out when somebody chose the effects themselves: then those say whom it blinds. */
  onBlinds?: (blinds: boolean) => void;
  onForm: (form: FieldForm) => void;
}) {
  const enemy = useRef<HTMLCanvasElement>(null), ally = useRef<HTMLCanvasElement>(null), change = (part: Partial<FieldShape>) => onChange({ ...shape, ...part });
  // Whoever pulls its end in the world changes the length as it stands then.
  const pull = useRef<FieldPulled>(() => {});
  useEffect(() => { pull.current = (long, done) => { change({ long }); if (done) onCommit(); }; });
  useEffect(() => { onField(shape, (long, done) => pull.current(long, done)); }, [shape, onField]);
  useEffect(() => () => onField(null), [onField]);
  useEffect(() => {
    // Three pictures of the world take a moment, so a moving slider doesn't ask for them each time.
    const timer = setTimeout(() => { if (enemy.current && ally.current) drawViews(enemy.current, ally.current); }, 140);
    return () => clearTimeout(timer);
  }, [shape, drawViews]);

  return <>
    <FieldGroup title="What each side sees" hint="Both stand inside and look back at you.">
      <div className="spells__views">
        <figure className="spells__view"><canvas ref={enemy} width={WIDE} height={HIGH} role="img" aria-label="What an enemy inside sees" /><figcaption>An enemy</figcaption></figure>
        <figure className="spells__view"><canvas ref={ally} width={WIDE} height={HIGH} role="img" aria-label="What an ally inside sees" /><figcaption>An ally</figcaption></figure>
      </div>
      <Slider label="Darkness intensity" unit="%" min={0} max={100} step={1} value={Math.round(shape.darkness * 100)} onChange={(value) => change({ darkness: value / 100 })} onCommit={onCommit} />
      {onBlinds && <Switch label="Enemies inside can't see" checked={shape.blinds} onChange={onBlinds} />}
    </FieldGroup>
    <FieldGroup title="Size and time" hint="The dark glass in the world shows it. Pull the knob at its far end to make it longer.">
      <Select label="Glass" value={shape.form ?? "wall"} options={FORMS} onChange={onForm} />
      <Slider label="Length" unit="m" min={3} max={300} step={1} value={shape.long} onChange={(long) => change({ long })} onCommit={onCommit} />
      <Slider label="Width" unit="m" min={2} max={60} step={0.5} value={shape.wide} onChange={(wide) => change({ wide })} onCommit={onCommit} />
      <Slider label="Height" unit="m" min={2} max={40} step={0.5} value={shape.high} onChange={(high) => change({ high })} onCommit={onCommit} />
      <Slider label="Stays" unit="s" min={1} max={120} step={1} value={shape.stays} onChange={(stays) => change({ stays })} onCommit={onCommit} />
    </FieldGroup>
  </>;
}
