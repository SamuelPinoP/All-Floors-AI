import { useEffect, useRef, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { snapped, within } from "../../lib/maps";
import { drawWorldMap, type MapWorld } from "../../lib/worldMap";
import type { FloorInfo, Place } from "../../types";
import "./WorldMap.css";

const PIXELS = 720;

const frameOf = ({ x, z, size_m }: Place, size: number): CSSProperties => ({
  left: `${((x - size_m / 2) / size + 0.5) * 100}%`, top: `${((z - size_m / 2) / size + 0.5) * 100}%`,
  width: `${(size_m / size) * 100}%`, height: `${(size_m / size) * 100}%`,
});

/** A place that is being chosen on a map. It can be dragged, or moved with the arrow keys. */
export function PlaceFrame({ place, others, size, blocked, label, number, onChange, children }: {
  place: Place; others: readonly Place[];
  /** How wide the land under it is, in metres. */
  size: number;
  blocked?: boolean; label: string; number: ReactNode; onChange?: (place: Place) => void; children?: ReactNode;
}) {
  const grabbed = useRef<{ x: number; z: number; scale: number; place: Place } | null>(null);
  function grab(event: PointerEvent<HTMLButtonElement>) {
    if (event.button) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const scale = size / (event.currentTarget.parentElement?.getBoundingClientRect().width || 1);
    grabbed.current = { x: event.clientX, z: event.clientY, scale, place };
  }
  function drag(event: PointerEvent<HTMLButtonElement>) {
    const from = grabbed.current;
    if (!from) return;
    onChange?.(snapped({ ...from.place, x: from.place.x + (event.clientX - from.x) * from.scale, z: from.place.z + (event.clientY - from.z) * from.scale },
      others, size, 9 * from.scale));
  }
  function nudge(event: KeyboardEvent) {
    const step = event.shiftKey ? 50 : 10;
    const [x, z] = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key] ?? [0, 0];
    if (!x && !z) return;
    event.preventDefault();
    onChange?.(within({ ...place, x: place.x + x, z: place.z + z }, size));
  }
  return (
    <button type="button" className={`world-map__frame world-map__frame--draft${blocked ? " world-map__frame--blocked" : ""}`}
      style={frameOf(place, size)} aria-label={`${label}. Drag it, or move it with the arrow keys.`} onPointerDown={grab} onPointerMove={drag}
      onPointerUp={() => { grabbed.current = null; }} onPointerCancel={() => { grabbed.current = null; }} onKeyDown={nudge}>
      {children}
      <span className="world-map__number">{number}</span>
    </button>
  );
}

/** The master from above, with a frame around each of its floors. */
export function WorldMap({ world, floors, here, picked, onPick, onOpen, draft, blocked, onDraft, children }: {
  world: MapWorld; floors: FloorInfo[];
  /** The number of the floor that is open, and of the one pointed at in the list. */
  here?: number; picked?: number | null;
  onPick?: (number: number | null) => void; onOpen?: (floor: FloorInfo) => void;
  /** A place that is being chosen. */
  draft?: Place; blocked?: boolean; onDraft?: (place: Place) => void;
  children?: ReactNode;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const size = world.terrain.size_m;
  useEffect(() => { if (canvas.current) drawWorldMap(canvas.current, world, PIXELS); }, [world]);

  return (
    <div className="world-map">
      <canvas ref={canvas} className="world-map__land" role="img" aria-label="The master from above, north up" />
      {floors.map((floor) => {
        const { number, name, state, place } = floor;
        const look = `world-map__frame world-map__frame--${state}${number === here ? " world-map__frame--here" : ""}${number === picked ? " world-map__frame--picked" : ""}`;
        const inside = <span className="world-map__number">{number}</span>;
        return onOpen
          ? <button key={number} type="button" className={look} style={frameOf(place, size)} aria-label={`Open ${name}`}
            onClick={() => onOpen(floor)} onPointerEnter={() => onPick?.(number)} onPointerLeave={() => onPick?.(null)}
            onFocus={() => onPick?.(number)} onBlur={() => onPick?.(null)}>{inside}</button>
          : <span key={number} className={look} style={frameOf(place, size)}>{inside}</span>;
      })}
      {draft && <PlaceFrame place={draft} others={floors.map(({ place }) => place)} size={size} blocked={blocked} label="Place of the new floor" number={children} onChange={onDraft} />}
      <span className="world-map__north" aria-hidden="true">N</span>
    </div>
  );
}
