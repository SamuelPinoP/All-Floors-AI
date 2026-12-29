import { useId, useState, type CSSProperties, type InputHTMLAttributes, type KeyboardEvent, type ReactNode } from "react";
import { ChevronDown, ChevronRight, Upload } from "../components/Icons";
import { clock, hourOf, percent, timeOf } from "../lib/format";
import { useScrub } from "./useScrub";
import "./Field.css";

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value">;

export function TextField({ label, value, onChange, ...rest }: InputProps & {
  label: string; value: string; onChange: (value: string) => void;
}) {
  return (
    <label className="field">
      {label}
      <input type="text" className="field__input" value={value} onChange={(event) => onChange(event.target.value)} {...rest} />
    </label>
  );
}

/**
 * A field that can't be changed right now, usually because something is being saved.
 * It keeps the keyboard focus, which the browser's own `disabled` would drop.
 */
const held = (disabled?: boolean) => ({ "aria-disabled": disabled || undefined });

/** Saves when the person leaves the field or presses Enter. */
const commitOn = (onCommit?: () => void) => ({
  onBlur: onCommit,
  onKeyDown: (event: KeyboardEvent) => { if (event.key === "Enter") onCommit?.(); },
});

export function NumberField({ label, unit, value, disabled, pull, onChange, onCommit, ...rest }: InputProps & {
  label: string; unit?: string; value: number | string; onChange: (value: string) => void; onCommit?: () => void;
  /** How much each pixel changes when someone pulls the label sideways. */
  pull?: number;
}) {
  const scrub = useScrub({ value, step: pull, min: rest.min === undefined ? undefined : Number(rest.min), disabled, onChange, onCommit });
  return (
    <label className="field">
      <span className="field__label" {...scrub}>{label}</span>
      <span className="field__box">
        <input type="number" className={`field__input ${unit ? "field__input--unit" : ""}`} value={value}
          readOnly={disabled} {...held(disabled)} onChange={(event) => onChange(event.target.value)} {...commitOn(onCommit)} {...rest} />
        {unit && <span className="field__unit" aria-hidden="true">{unit}</span>}
      </span>
    </label>
  );
}

function AxisField({ axis, name, value, disabled, pull, min, onChange, onCommit }: {
  axis: string; name: string; value: number | string; disabled?: boolean; pull?: number; min?: number;
  onChange: (value: string) => void; onCommit?: () => void;
}) {
  const id = useId(), scrub = useScrub({ value, step: pull, min, disabled, onChange, onCommit });
  return (
    <span className="field__box">
      <label className="field__axis" htmlFor={id} {...scrub}>{axis}</label>
      <input id={id} type="number" step="any" min={min} className="field__input field__input--axis" value={value} readOnly={disabled} {...held(disabled)}
        aria-label={name} onChange={(event) => onChange(event.target.value)} {...commitOn(onCommit)} />
    </span>
  );
}

/** X, Y and Z side by side. */
export function VectorField({ label, values, onChange, onCommit, disabled, pull, min, axes = "XYZ" }: {
  label: string; values: Array<number | string>; onChange: (index: number, value: string) => void;
  onCommit?: () => void; disabled?: boolean;
  /** How much each pixel changes when someone pulls a letter sideways. */
  pull?: number; min?: number;
  /** The letter of each value. */
  axes?: string;
}) {
  return (
    <div className="field" role="group" aria-label={label}>
      <span>{label}</span>
      <div className="field__vector">
        {values.map((value, index) => (
          <AxisField key={index} axis={axes[index]} name={`${label} ${axes[index]}`} value={value} disabled={disabled} pull={pull} min={min}
            onChange={(next) => onChange(index, next)} onCommit={onCommit} />
        ))}
      </div>
    </div>
  );
}

export function Select<T extends string>({ label, value, options, onChange, hideLabel, disabled }: {
  label: string; value: T; options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (value: T) => void; hideLabel?: boolean; disabled?: boolean;
}) {
  return (
    <label className="field">
      {!hideLabel && label}
      <span className="field__box">
        <select className="field__input field__input--select" aria-label={label} value={value} {...held(disabled)}
          onChange={(event) => { if (!disabled) onChange(event.target.value as T); }}>
          {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
        <ChevronDown size={14} className="field__chevron" />
      </span>
    </label>
  );
}

const decimals = (step: number) => (String(step).split(".")[1] ?? "").length;

/**
 * A slider with a number you can also type. onCommit runs once, when the person lets go.
 * A share, from nothing to all of it, reads as a percentage.
 */
export function Slider({ label, value, min, max, step, unit, disabled, format, hours, onChange, onCommit }: {
  label: string; value: number; min: number; max: number; step: number; unit?: string; disabled?: boolean;
  format?: (value: number) => string;
  /** The value is an hour of the day, typed and read as a clock. */
  hours?: boolean;
  onChange: (value: number) => void; onCommit?: () => void;
}) {
  const id = useId();
  const share = min >= 0 && max <= 1, scale = share ? 100 : 1;
  const says = format ?? (hours ? clock : share ? percent : undefined);
  const number = (
    <input type="number" className="field__number" aria-label={`${label} value`} min={min * scale} max={max * scale} step={share ? 1 : step}
      value={Number((value * scale).toFixed(share ? 0 : decimals(step)))} readOnly={disabled} {...held(disabled)}
      onChange={(event) => {
        const next = Number(event.target.value) / scale;
        if (event.target.value !== "" && next >= min && next <= max) onChange(next);
      }}
      {...commitOn(onCommit)} />
  );
  const fill = `${Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100))}%`;
  return (
    <div className="field">
      <div className="field__head">
        <label htmlFor={id}>{label}{unit && ` (${unit})`}</label>
        {hours ? (
          <input type="time" className="field__number field__number--time" aria-label={`${label} value`} value={timeOf(value)} readOnly={disabled} {...held(disabled)}
            onChange={(event) => { const next = hourOf(event.target.value); if (next !== null) onChange(next); }}
            {...commitOn(onCommit)} />
        ) : share ? <span className="field__share">{number}%</span> : number}
      </div>
      <input id={id} type="range" className="field__range" style={{ "--fill": fill } as CSSProperties}
        min={min} max={max} step={step} value={value} {...held(disabled)} aria-valuetext={says?.(value)}
        onChange={(event) => { if (!disabled) onChange(Number(event.target.value)); }}
        onPointerUp={onCommit} onKeyUp={onCommit} />
    </div>
  );
}

export function ColorField({ label, value, disabled, onChange, onCommit }: {
  label: string; value: string; disabled?: boolean; onChange: (value: string) => void; onCommit?: () => void;
}) {
  return (
    <label className="field field--row">
      {label}
      <span className="field__color">
        <span aria-hidden="true">{value}</span>
        <input type="color" className="field__swatch" aria-label={label} value={value} {...held(disabled)}
          onChange={(event) => { if (!disabled) onChange(event.target.value); }} onBlur={onCommit} />
      </span>
    </label>
  );
}

export function Switch({ label, checked, disabled, onChange }: {
  label: string; checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void;
}) {
  return (
    <label className="field field--row">
      {label}
      <input type="checkbox" role="switch" className="field__switch" checked={checked} {...held(disabled)}
        onChange={(event) => { if (!disabled) onChange(event.target.checked); }} />
    </label>
  );
}

export function FileField({ label, accept, fileName, onFile }: {
  label: string; accept: string; fileName?: string; onFile: (file: File | null) => void;
}) {
  return (
    <label className="field field--row">
      {label}
      <span className="field__box">
        <input type="file" className="field__file" accept={accept} aria-label={label}
          onChange={(event) => { onFile(event.target.files?.[0] ?? null); event.target.value = ""; }} />
        <span className="field__filebutton"><Upload size={13} />{fileName ?? "Choose file"}</span>
      </span>
    </label>
  );
}

/** A button that asks for a file, without a label beside it. */
export function FileButton({ label, accept, onFile }: { label: string; accept: string; onFile: (file: File) => void }) {
  return (
    <label className="field__box">
      <input type="file" className="field__file" accept={accept} aria-label={label}
        onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) onFile(file); }} />
      <span className="field__filebutton"><Upload size={13} />{label}</span>
    </label>
  );
}

export function FieldGroup({ title, hint, folded, opened = false, children }: {
  title: string; hint?: string;
  /** Closed until someone opens it: for what few people need. */
  folded?: boolean;
  /** Something inside needs a look, so a folded group opens by itself. It stays open until someone closes it. */
  opened?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(opened), [asked, setAsked] = useState(opened);
  if (opened !== asked) {
    setAsked(opened);
    if (opened) setOpen(true);
  }
  if (folded) return (
    <details className="field-group__fold" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="field-group__title field-group__title--fold"><ChevronRight size={14} />{title}</summary>
      {open && <div className="field-group">
        {hint && <p className="field-group__hint">{hint}</p>}
        {children}
      </div>}
    </details>
  );
  return (
    <fieldset className="field-group">
      <legend className="field-group__title">{title}</legend>
      {hint && <p className="field-group__hint">{hint}</p>}
      {children}
    </fieldset>
  );
}
