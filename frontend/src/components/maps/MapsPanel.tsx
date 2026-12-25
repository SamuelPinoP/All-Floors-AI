import { useState, type ReactNode } from "react";
import { pictureUrl } from "../../api";
import { STATES, across } from "../../lib/maps";
import type { MapWorld } from "../../lib/worldMap";
import type { FloorInfo, Maps, ProjectSummary } from "../../types";
import { Button, pressable } from "../../ui/Button";
import { Menu, type MenuItem } from "../../ui/Menu";
import { Alert, Check, Info, More, Plus, Tower } from "../Icons";
import { WorldMap } from "./WorldMap";
import "./MapsPanel.css";

export interface FloorActions {
  open: (id: string) => void;
  /** Bring a floor into the master, or up to date there. */
  bring: (floor: FloorInfo, theirs?: boolean) => void;
  takeOut: (floor: FloorInfo) => void;
  start: () => void;
  move: (floor: FloorInfo) => void;
  rename: (floor: FloorInfo) => void;
  leave: (floor: FloorInfo) => void;
  remove: (floor: FloorInfo) => void;
}

const MARKS = { "": Info, good: Check, warn: Alert };

function Card({ picture, name, note, number, here, picked, busy, onOpen, onPick, children }: {
  picture: string | null; name: string; note: string; number?: number; here: boolean; picked?: boolean; busy: boolean;
  onOpen?: () => void; onPick?: (on: boolean) => void; children?: ReactNode;
}) {
  return (
    <div className={`map-card${number ? " map-card--floor" : ""}${here ? " map-card--here" : ""}${picked ? " map-card--picked" : ""}`}
      onPointerEnter={() => onPick?.(true)} onPointerLeave={() => onPick?.(false)}>
      <button type="button" className="map-card__open" aria-current={here ? "page" : undefined} {...pressable(busy || !onOpen, onOpen)}>
        <span className="map-card__picture">
          {picture ? <img className="map-card__image" src={picture} alt="" loading="lazy" /> : <span className="map-card__blank"><Tower size={22} /></span>}
          {number && <span className="map-card__number">{number}</span>}
        </span>
        <span className="map-card__text">
          <span className="map-card__name">{name}</span>
          <span className="map-card__note">{note}</span>
        </span>
      </button>
      {children}
    </div>
  );
}

/** One master, and the floors under it: where they lie, and what is in it already. */
export function MapsPanel({ maps, world, projectId, projects, busy, actions }: {
  maps: Maps | null; world: MapWorld | null; projectId: string; projects: ProjectSummary[]; busy: boolean; actions: FloorActions;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  if (!maps) return null;
  const { master, floors } = maps, here = floors.find(({ id }) => id === projectId);
  const pictureOf = (id: string | null) => {
    const saved = projects.find((item) => item.id === id);
    return saved ? pictureUrl(saved) : null;
  };
  const choices = (floor: FloorInfo): MenuItem[] => {
    const id = floor.id, inside = floor.state === "in" || floor.state === "changed" || floor.state === "kept";
    return [
      ...(id && id !== projectId ? [{ label: "Open", onSelect: () => actions.open(id) }] : []),
      ...(id && inside ? [{ label: "Use the floor's version", note: "Drops what was changed on it here", onSelect: () => actions.bring(floor, true) }] : []),
      ...(id ? [{ label: "Move on the map", onSelect: () => actions.move(floor) }, { label: "Rename", onSelect: () => actions.rename(floor) }] : []),
      ...(inside ? [{ label: "Take out of the master", onSelect: () => actions.takeOut(floor) }] : []),
      ...(id ? [{ label: "Make it a world of its own", onSelect: () => actions.leave(floor) }, { label: "Delete", onSelect: () => actions.remove(floor) }] : []),
    ];
  };
  return (
    <div className="maps">
      {world
        ? <WorldMap world={world} floors={floors} here={here?.number} picked={picked} onPick={setPicked}
          onOpen={(floor) => { if (floor.id && floor.id !== projectId && !busy) actions.open(floor.id); }} />
        : <div className="maps__loading" role="status">Drawing the map…</div>}
      <div className="maps__tree">
        <Card picture={pictureOf(master.id)} name={master.name} note={`Master · ${across(master.size_m ?? 0)} across`}
          here={!here} busy={busy} onOpen={here ? () => actions.open(master.id) : undefined} />
        {floors.length > 0 && (
          <ul className="maps__floors" aria-label="Floors">
            {floors.map((floor) => {
              const { says, tone, action } = STATES[floor.state], Mark = MARKS[tone];
              const act = floor.state === "empty" ? () => { if (floor.id) actions.open(floor.id); } : () => actions.bring(floor);
              return (
                <li key={floor.number} className="maps__floor">
                  <Card picture={pictureOf(floor.id)} name={floor.name} note={across(floor.place.size_m)} number={floor.number}
                    here={floor === here} picked={floor.number === picked} busy={busy}
                    onOpen={floor.id && floor !== here ? () => actions.open(floor.id!) : undefined} onPick={(on) => setPicked(on ? floor.number : null)}>
                    <div className="map-card__foot">
                      <span className={`map-card__state ${tone && `map-card__state--${tone}`}`}><Mark size={13} />{says}</span>
                      {action && !(floor.state === "empty" && floor === here) && (
                        <Button kind={floor.state === "empty" ? "plain" : "main"} className="map-card__act" disabled={busy} onClick={act}>{action}</Button>
                      )}
                    </div>
                    <div className="map-card__menu">
                      <Menu label={`${floor.name} options`} icon disabled={busy} items={choices(floor)}><More size={15} /></Menu>
                    </div>
                  </Card>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {floors.length === 0 && (
        <p className="maps__hint">Build this world in parts. Each floor is a world of its own that you work on by itself, then bring in here at its place.</p>
      )}
      <Button wide kind={floors.length ? "plain" : "main"} disabled={busy || !world} onClick={actions.start}><Plus size={15} />New floor</Button>
    </div>
  );
}
