import { useEffect, useRef, useState } from "react";
import { api, pictureUrl } from "../../api";
import { across, LARGEST, overlaps, sideBySide, within } from "../../lib/maps";
import { drawWorldMap, type MapWorld } from "../../lib/worldMap";
import type { Place, ProjectSummary, Together } from "../../types";
import { Button, pressable } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { TextField } from "../../ui/Field";
import { Check, Tower, Turn } from "../Icons";
import { PlaceFrame } from "./WorldMap";
import "./NewFloorDialog.css";
import "./TogetherDialog.css";

const AROUND = "Green hills with a river and woods";

/** A world from above, once it is loaded, turned as it will lie. */
function Land({ world, turn }: { world?: MapWorld; turn: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (canvas.current && world) drawWorldMap(canvas.current, world, 420); }, [world]);
  return <canvas ref={canvas} className="together__land" style={{ transform: `rotate(${-90 * turn}deg)` }} aria-hidden="true" />;
}

/** Saved worlds side by side on a land that is made around them: a new master, with each of them as a floor. */
export function TogetherDialog({ worlds, busy, onJoin, onClose }: {
  /** The worlds that can go in: no masters, and none that lies in one. */
  worlds: ProjectSummary[]; busy: boolean; onJoin: (wish: Together) => void; onClose: () => void;
}) {
  const [chosen, setChosen] = useState<string[]>([]);
  const [size, setSize] = useState(1000);
  const [places, setPlaces] = useState<Record<string, Place>>({});
  const [lands, setLands] = useState<Record<string, MapWorld>>({});
  const [words, setWords] = useState(AROUND);
  const [name, setName] = useState("");
  const [full, setFull] = useState(false);
  const nameOf = (id: string) => worlds.find((item) => item.id === id)?.name ?? "";
  const usual = chosen.length > 1 ? chosen.slice(0, 2).map(nameOf).join(" and ").slice(0, 60) : "";
  const others = (id: string) => chosen.filter((other) => other !== id).map((other) => places[other]);
  const covered = (id: string) => others(id).some((place) => overlaps(place, places[id]));
  const ready = chosen.length > 1 && !chosen.some(covered) && words.trim().length >= 8;

  function choose({ id }: ProjectSummary) {
    const next = chosen.includes(id) ? chosen.filter((other) => other !== id) : [...chosen, id];
    const laid = sideBySide(next.map((other) => worlds.find((item) => item.id === other)?.size_m ?? 800));
    setFull(!laid);
    if (!laid) return;
    setChosen(next);
    setSize(laid.size);
    setPlaces(Object.fromEntries(next.map((other, i) => [other, { ...laid.places[i], turn: places[other]?.turn ?? 0 }])));
    if (!lands[id]) api.project(id).then(({ preview }) => { if (preview) setLands((now) => ({ ...now, [id]: preview })); }, () => undefined);
  }
  const lay = (id: string, place: Place) => setPlaces((now) => ({ ...now, [id]: place }));

  return (
    <Dialog title="Put worlds together" large onClose={onClose} actions={<>
      <Button onClick={onClose}>Cancel</Button>
      <Button kind="main" disabled={!ready || busy} onClick={() => onJoin({
        name: name.trim() || usual, words: words.trim(), size_m: size, worlds: chosen.map((id) => ({ id, x: places[id].x, z: places[id].z, turn: places[id].turn })),
      })}>Put them together</Button>
    </>}>
      <div className="new-floor">
        <div className="new-floor__map">
          <div className="world-map together__board">
            {chosen.map((id, i) => (
              <PlaceFrame key={id} place={places[id]} others={others(id)} size={size} blocked={covered(id)} label={`Place of ${nameOf(id)}`} number={i + 1}
                onChange={(place) => lay(id, within(place, size))}><Land world={lands[id]} turn={places[id].turn} /></PlaceFrame>
            ))}
            {chosen.length === 0 && <p className="together__empty">Pick two worlds or more. They lie here as they will in the new one.</p>}
          </div>
          <p className="new-floor__hint">
            {full ? `That one doesn't fit any more: a world is at most ${across(LARGEST)} wide.`
              : chosen.some(covered) ? "They can touch, but not cover each other."
              : chosen.length > 1 ? `One world, ${across(size)} wide. Drag them where they belong.` : "The land between them is made to meet all of them."}
          </p>
        </div>
        <div className="new-floor__side">
          <div className="new-floor__worlds together__worlds" role="group" aria-label="Your worlds">
            {worlds.map((item) => {
              const picture = pictureUrl(item), on = chosen.indexOf(item.id);
              return (
                <button key={item.id} type="button" className="new-floor__world" aria-pressed={on >= 0} {...pressable(busy, () => choose(item))}>
                  <span className="new-floor__picture">
                    {picture ? <img className="new-floor__image" src={picture} alt="" loading="lazy" /> : <Tower size={22} />}
                    {on >= 0 && <span className="together__mark"><Check size={13} />{on + 1}</span>}
                  </span>
                  <span className="new-floor__world-name">{item.name} · {across(item.size_m ?? 800)}</span>
                </button>
              );
            })}
          </div>
          {chosen.length > 0 && (
            <ul className="together__turns" aria-label="How they lie">
              {chosen.map((id, i) => (
                <li key={id} className="new-floor__row">
                  <span className="together__name"><b>{i + 1}</b> {nameOf(id)}</span>
                  <Button aria-label={`Turn ${nameOf(id)}`} onClick={() => lay(id, { ...places[id], turn: (places[id].turn + 1) % 4 })}><Turn size={15} />Turn</Button>
                </li>
              ))}
            </ul>
          )}
          <label className="field">
            What lies between and around them?
            <textarea className="field__input new-floor__words" rows={2} maxLength={1900} value={words} onChange={(event) => setWords(event.target.value)} />
          </label>
          <TextField label="Name of the new world" value={name} maxLength={60} placeholder={usual || "Two lands"} onChange={setName} />
        </div>
      </div>
    </Dialog>
  );
}
