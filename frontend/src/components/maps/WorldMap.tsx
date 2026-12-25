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

/** The master from above, with a frame around each of its floors. */
export function WorldMap({ world, floors, here, picked, onPick, onOpen, draft, blocked, onDraft, children }: {
  world: MapWorld; floors: FloorInfo[];
  /** The number of the floor that is open, and of the one pointed at in the list. */
  here?: number; picked?: number | null;
  onPick?: (number: number | null) => void; onOpen?: (floor: FloorInfo) => void;
  /** A place that is being chosen. It can be dragged, or moved with the arrow keys. */
  draft?: Place; blocked?: boolean; onDraft?: (place: Place) => void;
  children?: ReactNode;
}) {
  const canvas = useRef<HTMLCanvasElement>(null), map = useRef<HTMLDivElement>(null);
  const size = world.terrain.size_m;
  useEffect(() => { if (canvas.current) drawWorldMap(canvas.current, world, PIXELS); }, [world]);

  const grabbed = useRef<{ x: number; z: number; place: Place } | null>(null);
  const others = floors.map(({ place }) => place);
  const metres = () => size / (map.current?.getBoundingClientRect().width || 1);

  function grab(event: PointerEvent<HTMLButtonElement>) {
    if (!draft || event.button) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    grabbed.current = { x: event.clientX, z: event.clientY, place: draft };
  }
  function drag(event: PointerEvent<HTMLButtonElement>) {
    const from = grabbed.current;
    if (!from || !onDraft) return;
    const scale = metres();
    onDraft(snapped({ ...from.place, x: from.place.x + (event.clientX - from.x) * scale, z: from.place.z + (event.clientY - from.z) * scale },
      others, size, 9 * scale));
  }
  function nudge(event: KeyboardEvent) {
    const step = event.shiftKey ? 50 : 10;
    const [x, z] = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key] ?? [0, 0];
    if (!draft || !onDraft || (!x && !z)) return;
    event.preventDefault();
    onDraft(within({ ...draft, x: draft.x + x, z: draft.z + z }, size));
  }

  return (
    <div className="world-map" ref={map}>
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
      {draft && (
        <button type="button" className={`world-map__frame world-map__frame--draft${blocked ? " world-map__frame--blocked" : ""}`}
          style={frameOf(draft, size)} aria-label="Place of the new floor. Drag it, or move it with the arrow keys." onPointerDown={grab} onPointerMove={drag}
          onPointerUp={() => { grabbed.current = null; }} onPointerCancel={() => { grabbed.current = null; }} onKeyDown={nudge}>
          <span className="world-map__number">{children}</span>
        </button>
      )}
      <span className="world-map__north" aria-hidden="true">N</span>
    </div>
  );
}
