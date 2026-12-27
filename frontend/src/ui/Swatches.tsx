import { pressable } from "./Button";
import "./Swatches.css";

export interface Swatch {
  id: string;
  label: string;
  /** The address of a picture. */
  picture: string;
}

/** Pictures to choose from. One press picks. */
export function Swatches({ label, items, picked, disabled, wide, onPick }: {
  label: string; items: Swatch[]; picked?: string | null; disabled?: boolean;
  /** Landscape pictures, two in a row. */
  wide?: boolean;
  onPick: (id: string) => void;
}) {
  return (
    <div className={`swatches ${wide ? "swatches--wide" : ""}`} role="group" aria-label={label}>
      {items.map((item) => (
        <button type="button" key={item.id} className="swatches__item" aria-pressed={picked === undefined ? undefined : picked === item.id}
          {...pressable(disabled, () => onPick(item.id))}>
          <span className="swatches__picture" style={{ backgroundImage: `url("${item.picture}")` }} />
          {item.label}
        </button>
      ))}
    </div>
  );
}
