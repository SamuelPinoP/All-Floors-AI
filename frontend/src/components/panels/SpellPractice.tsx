import { useEffect, useRef, useState } from "react";
import type { Spell } from "../../engine/spells";
import type { Preview } from "../../types";
import { IconButton } from "../../ui/Button";
import type { Practice } from "../../viewport/magic/practice";
import { Pause, Play, Speaker, SpeakerOff } from "../Icons";

const still = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The spell beside its settings, cast at a golem again and again while it's changed. */
export function SpellPractice({ spell, preview, volume }: { spell: Spell; preview: Preview; volume: number }) {
  const place = useRef<HTMLDivElement>(null), practice = useRef<Practice | null>(null), shown = useRef(spell), world = useRef(preview);
  const [waits, setWaits] = useState(still), [loud, setLoud] = useState(false), [trouble, setTrouble] = useState(""), stopped = useRef(waits);
  useEffect(() => { shown.current = spell; practice.current?.show(spell); }, [spell]);
  useEffect(() => { world.current = preview; }, [preview]);
  useEffect(() => { stopped.current = waits; if (practice.current) practice.current.paused = waits; }, [waits]);

  useEffect(() => {
    let here = true;
    // Only somebody who opens a spell needs the code that draws one here.
    void Promise.all([import("../../viewport/magic/practice"), import("../../viewport/quality")]).then(([{ Practice }, { chooseQuality }]) => {
      if (!here || !place.current) return;
      const made = new Practice(chooseQuality(), setTrouble);
      place.current.append(made.canvas);
      made.show(shown.current);
      made.paused = stopped.current;
      practice.current = made;
    }).catch(() => { if (here) setTrouble("The practice ground can't be drawn on this PC. Try the spell in Play."); });
    return () => {
      here = false;
      practice.current?.dispose();
      practice.current = null;
    };
  }, []);

  useEffect(() => {
    if (!loud) return;
    let here = true, end = () => {};
    void Promise.all([import("../../sound/worldSound"), import("../../sound/fightSound")]).then(([{ WorldSound }, { FightSound }]) => {
      if (!here) return;
      // The world's own sounds, without its music.
      const sound = new WorldSound(), fight = new FightSound(sound);
      sound.setVolume(volume / 100, 0);
      sound.start({ ...world.current, music: undefined });
      if (practice.current) practice.current.hear = (happened, thuds, ear) => fight.hear(happened, thuds, ear);
      practice.current?.again();
      end = () => { if (practice.current) practice.current.hear = null; sound.stop(); };
    });
    return () => { here = false; end(); };
  }, [loud, volume]);

  if (trouble) return <p className="editor__note" role="status">{trouble}</p>;
  return <div className="spells__practice">
    <div ref={place} className="spells__ground" role="img" aria-label={`${spell.name}, cast at a stone golem again and again`} />
    <div className="spells__hear">
      <IconButton label={waits ? "Go on" : "Hold still"} tip="top" onClick={() => setWaits(!waits)}>{waits ? <Play size={14} /> : <Pause size={14} />}</IconButton>
      <IconButton label={loud ? "Sound off" : "Sound on"} tip="top" aria-pressed={loud} onClick={() => setLoud(!loud)}>{loud ? <Speaker size={14} /> : <SpeakerOff size={14} />}</IconButton>
    </div>
  </div>;
}
