import { Gem } from "./Icons";
import "./PlayScreen.css";

/** How much the player picked up, in a world that has things to pick up. */
export function ItemCount({ taken, total }: { taken: number; total: number }) {
  if (!total) return null;
  return (
    <p className="play__items" key={taken}>
      <Gem size={18} /> <span aria-label={`${taken} of ${total} picked up`}>{taken} / {total}</span>
    </p>
  );
}
