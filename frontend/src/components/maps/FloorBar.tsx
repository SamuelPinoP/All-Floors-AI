import { STATES } from "../../lib/maps";
import type { FloorInfo, Maps } from "../../types";
import { Button } from "../../ui/Button";
import { Alert, Check, ChevronRight, Info } from "../Icons";
import "./FloorBar.css";

const MARKS = { "": Info, good: Check, warn: Alert };

/** Over a floor: which master it is under, whether its work is in there, and the button that brings it in. */
export function FloorBar({ maps, floor, busy, onMaster, onBring }: {
  maps: Maps; floor: FloorInfo; busy: boolean; onMaster: () => void; onBring: () => void;
}) {
  const { says, tone, action } = STATES[floor.state], Mark = MARKS[tone];
  return (
    <div className="floor-bar" role="group" aria-label="This floor and its master">
      <Button kind="quiet" className="floor-bar__master" disabled={busy} onClick={onMaster}>{maps.master.name}</Button>
      <ChevronRight size={14} className="floor-bar__mark" />
      <span className="floor-bar__number">{floor.number}</span>
      <span className="floor-bar__name">{floor.name}</span>
      <span className={`floor-bar__state ${tone && `floor-bar__state--${tone}`}`}><Mark size={14} />{floor.state === "new" ? "Not in the master yet" : says}</span>
      {action && floor.state !== "empty" && <Button kind="main" disabled={busy} onClick={onBring}>{floor.state === "new" ? "Bring into master" : action}</Button>}
    </div>
  );
}
