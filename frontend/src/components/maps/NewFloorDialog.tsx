import { useMemo, useState } from "react";
import { pictureUrl } from "../../api";
import { SMALLEST, across, freePlace, overlaps, within } from "../../lib/maps";
import type { MapWorld } from "../../lib/worldMap";
import type { Maps, Place, ProjectSummary } from "../../types";
import { Button, pressable } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { Slider, TextField } from "../../ui/Field";
import { Notice } from "../../ui/Panel";
import { Mountain, Sparkles, Tower, Turn } from "../Icons";
import { WorldMap } from "./WorldMap";
import "./NewFloorDialog.css";

export interface NewFloor {
  how: "words" | "land" | "world";
  place: Place;
  name?: string;
  world_id?: string;
  /** What to make there, when it starts from words. */
  words?: string;
}

const WAYS = [
  { how: "words", label: "Describe it", note: "A new world from your words", icon: Sparkles },
  { how: "land", label: "Use the land there", note: "Starts as this part of the master", icon: Mountain },
  { how: "world", label: "Use a world you made", note: "It keeps everything in it", icon: Tower },
] as const;

/** Where a new floor goes on its master, and what it starts from. */
export function NewFloorDialog({ maps, world, projects, busy, moving, onStart, onMove, onClose }: {
  maps: Maps; world: MapWorld; projects: ProjectSummary[]; busy: boolean;
  /** The floor that gets another place, instead of a new one. */
  moving?: number;
  onStart: (floor: NewFloor) => void; onMove: (place: Place) => void; onClose: () => void;
}) {
  const size = world.terrain.size_m, moved = maps.floors.find(({ number }) => number === moving);
  const floors = useMemo(() => maps.floors.filter(({ number }) => number !== moving), [maps, moving]);
  const others = useMemo(() => floors.map(({ place }) => place), [floors]);
  const [how, setHow] = useState<NewFloor["how"]>("words");
  const [words, setWords] = useState("");
  const [name, setName] = useState("");
  const [worldId, setWorldId] = useState<string | null>(null);
  const [place, setPlace] = useState<Place>(() => moved?.place ?? freePlace(world, others) ?? { x: 0, z: 0, size_m: SMALLEST, turn: 0 });
  // A world with floors of its own, or one that lies somewhere already, can't go under this one.
  const masters = new Set(projects.map(({ master_id }) => master_id));
  const worlds = projects.filter((item) => item.has_preview && item.id !== maps.master.id && !item.master_id && !masters.has(item.id));
  const chosen = worlds.find(({ id }) => id === worldId), fixed = moved ?? (how === "world" ? chosen : undefined);
  const covered = floors.find((floor) => overlaps(place, floor.place)), tooBig = place.size_m > size;
  const number = moving ?? 1 + Math.max(0, ...maps.floors.map((floor) => floor.number));
  const ready = !covered && !tooBig && (Boolean(moved) || (how === "words" ? words.trim().length >= 8 : how === "world" ? Boolean(chosen) : true));

  function resize(across: number) { setPlace((now) => within({ ...now, size_m: across }, size)); }
  function choose(item: ProjectSummary) {
    setWorldId(item.id);
    const wide = item.size_m ?? place.size_m;
    setPlace((now) => freePlace(world, others, wide) ?? within({ ...now, size_m: wide }, size));
  }
  function save() {
    if (!ready || busy) return;
    if (moved) onMove(place);
    else onStart({ how, place, name: name.trim() || undefined, world_id: worldId ?? undefined, words: words.trim() });
  }

  return (
    <Dialog title={moved ? `Move ${moved.name}` : "New floor"} large onClose={onClose} actions={<>
      <Button onClick={onClose}>Cancel</Button>
      <Button kind="main" disabled={!ready || busy} onClick={save}>{moved ? "Move it" : how === "words" ? "Make the floor" : "Add the floor"}</Button>
    </>}>
      <div className="new-floor">
        <div className="new-floor__map">
          <WorldMap world={world} floors={floors} draft={place} blocked={Boolean(covered) || tooBig} onDraft={setPlace}>{number}</WorldMap>
          <p className="new-floor__hint">
            {tooBig ? `${chosen?.name ?? "That world"} is ${across(place.size_m)} wide, more than ${maps.master.name}.`
              : covered ? `${covered.name} is there. Floors can touch, but not cover each other.`
              : "Drag the frame to where the floor belongs."}
          </p>
        </div>
        <div className="new-floor__side">
          {!moved && <>
            <div className="new-floor__ways" role="radiogroup" aria-label="What it starts from">
              {WAYS.map(({ how: way, label, note, icon: Icon }) => (
                <button key={way} type="button" role="radio" aria-checked={how === way} className="new-floor__way" onClick={() => setHow(way)}>
                  <Icon size={18} />
                  <span><span className="new-floor__label">{label}</span><span className="new-floor__note">{note}</span></span>
                </button>
              ))}
            </div>
            {how === "words" && (
              <label className="field">
                What should be there?
                <textarea className="field__input new-floor__words" rows={3} maxLength={2000} value={words} autoFocus
                  placeholder="A quiet fishing village with a small harbor" onChange={(event) => setWords(event.target.value)} />
              </label>
            )}
            {how === "land" && <TextField label="Name" value={name} maxLength={60} placeholder={`Floor ${number}`} onChange={setName} />}
            {how === "world" && (worlds.length ? (
              <div className="new-floor__worlds" role="radiogroup" aria-label="Your worlds">
                {worlds.map((item) => {
                  const picture = pictureUrl(item);
                  return (
                    <button key={item.id} type="button" role="radio" aria-checked={worldId === item.id} className="new-floor__world" {...pressable(busy, () => choose(item))}>
                      <span className="new-floor__picture">{picture ? <img className="new-floor__image" src={picture} alt="" loading="lazy" /> : <Tower size={22} />}</span>
                      <span className="new-floor__world-name">{item.name}</span>
                    </button>
                  );
                })}
              </div>
            ) : <Notice>You have no other world yet. Describe one, or start from the land there.</Notice>)}
          </>}
          {fixed ? (
            <div className="new-floor__row">
              <span className="new-floor__note">{across(place.size_m)} wide, the size of its land</span>
              <Button onClick={() => setPlace({ ...place, turn: (place.turn + 1) % 4 })}><Turn size={15} />Turn</Button>
            </div>
          ) : (
            <Slider label="Size" unit="m" value={place.size_m} min={SMALLEST} max={Math.max(SMALLEST, Math.floor(size / 50) * 50)} step={50} onChange={resize} />
          )}
        </div>
      </div>
    </Dialog>
  );
}
