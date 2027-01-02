import { useRef, useState, type PointerEvent } from "react";
import { Button } from "../ui/Button";

const REACH = 52;

/** Walking and jumping for a touch screen. Dragging anywhere else looks around. */
export function TouchPad({ canUse, swims, onSteer, onJump, onDive, onUse, onMenu }: {
  canUse: boolean; swims: boolean; onSteer: (forward: number, right: number, run: boolean) => void;
  onJump: () => void; onDive: (on: boolean) => void; onUse: () => void; onMenu: () => void;
}) {
  const [knob, setKnob] = useState<[number, number]>([0, 0]);
  const finger = useRef<{ id: number; x: number; y: number } | null>(null);

  function down(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    finger.current = { id: event.pointerId, x: box.left + box.width / 2, y: box.top + box.height / 2 };
    event.currentTarget.setPointerCapture(event.pointerId);
    move(event);
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const start = finger.current;
    if (!start || start.id !== event.pointerId) return;
    const x = event.clientX - start.x, y = event.clientY - start.y, push = Math.hypot(x, y), scale = Math.min(1, REACH / (push || 1));
    setKnob([x * scale, y * scale]);
    onSteer(-y * scale / REACH, x * scale / REACH, push > REACH * 1.25);
  }
  function up() {
    finger.current = null;
    setKnob([0, 0]);
    onSteer(0, 0, false);
  }

  return (
    <div className="game__touch">
      <Button large className="game__touchmenu" onClick={onMenu}>Menu</Button>
      <div className="game__stick" role="application" aria-label="Walk: push the stick" onPointerDown={down} onPointerMove={move}
        onPointerUp={up} onPointerCancel={up}>
        <span className="game__knob" style={{ transform: `translate(${knob[0]}px, ${knob[1]}px)` }} />
      </div>
      <div className="game__acts">
        {canUse && <Button large kind="main" onClick={onUse}>Use</Button>}
        {swims && <Button large onPointerDown={() => onDive(true)} onPointerUp={() => onDive(false)} onPointerCancel={() => onDive(false)} onPointerLeave={() => onDive(false)}>Dive</Button>}
        <Button large className="game__jump" onPointerDown={onJump}>Jump</Button>
      </div>
    </div>
  );
}
