import { useEffect, useRef } from "react";
import { partsOf, type Spell } from "../engine/spells";
import type { Preview } from "../types";
import type { SceneView } from "../viewport/SceneView";
import { SpellPicture } from "./SpellPicture";
import "./FightHud.css";

const EMBER = "linear-gradient(90deg, #d8452b, #ff9a4d)", FROST = "linear-gradient(90deg, #4aa6dd, #c9f2ff)", LIFE = "linear-gradient(90deg, #b8322f, #f06a5d)";
/** What a shield still holds back lies over the health as a bright line. */
const SHIELD = "linear-gradient(90deg, #8fd3ff, #e9fbff)";
/** How many lines there are for whoever spells call. */
const MOST_CALLED = 8;
const SIDE = "linear-gradient(90deg, #3f9f6b, #9be3b4)";
const HURT = "inset 0 0 22vmin 5vmin rgba(150, 12, 8, 0.85)";

/** The outline of a slot, and the way round that the dark of a wait goes. */
const ROUND = 26 * 2 * Math.PI;

function Slot({ spell, onCast, touch }: { spell: Spell; onCast: (key: string) => void; touch: boolean }) {
  const key = spell.key.toUpperCase();
  const picture = (
    <SpellPicture element={spell.element} look={spell.look} color={spell.color} className="fight__picture">
      <circle data-wait cx="36" cy="36" r="26" fill="none" stroke="#05080d" strokeOpacity="0.74" strokeWidth="52" strokeDasharray={ROUND} strokeDashoffset={ROUND} transform="rotate(-90 36 36)" />
    </SpellPicture>
  );
  const inside = <>{picture}<span className="fight__left" data-left aria-hidden="true" />{!touch && <kbd className="play__key fight__key">{key}</kbd>}</>;
  return (
    <li className="fight__slot" data-slot={spell.id} aria-label={`${spell.name}, on ${key}`}>
      {touch ? <button type="button" className="fight__tap" aria-label={`Cast ${spell.name}`} onPointerDown={() => onCast(spell.key)}>{inside}</button> : inside}
    </li>
  );
}

const enemies = (preview: Preview) => preview.objects.filter(({ parts }) => parts?.foe).length;

/** The keys that a fight adds to the ones of every world. */
export const fightKeys = (preview: Preview): [string, string][] => [
  ...(preview.spells ?? []).map((spell): [string, string] => [spell.key.toUpperCase(), spell.name]),
  ...(enemies(preview) > 1 ? [["Tab", "Next enemy"] as [string, string]] : []),
];

/** Health, spells and the enemy that is aimed at. It follows every frame by itself, without React. */
export function FightHud({ view, preview, touch = false }: { view: () => SceneView | null; preview: Preview; touch?: boolean }) {
  const root = useRef<HTMLDivElement>(null), spells = preview.spells ?? [], fights = enemies(preview) > 0, friends = preview.objects.filter(({ parts }) => parts?.ally);
  // Somebody that a spell calls isn't in the world yet, so there is a free line for each that can be there at once.
  const calls = Math.min(MOST_CALLED, spells.flatMap(partsOf).flatMap(({ does }) => does ?? []).reduce((sum, { helper }) => sum + (helper?.count ?? 0), 0));

  useEffect(() => {
    const find = <T extends globalThis.Element>(name: string, from: ParentNode | null = root.current) => from?.querySelector<T & { style: CSSStyleDeclaration }>(`[data-${name}]`) ?? null;
    const enemy = find("enemy"), name = find("name"), health = find("health"), trail = find("trail"), sum = find("sum"), mark = find("mark"), ring = find("ring");
    const mine = find("mine"), after = find("after"), hurt = find("hurt"), life = find("life"), shield = find("shield");
    const slots = [...(root.current?.querySelectorAll<HTMLElement>("[data-slot]") ?? [])].map((slot) => ({ slot, wait: find("wait", slot), left: find("left", slot), id: slot.dataset.slot!, was: true }));
    const sides = [...(root.current?.querySelectorAll<HTMLElement>("[data-ally]") ?? [])].map((row) => ({ row, left: find("left", row), id: row.dataset.ally! }));
    const called = [...(root.current?.querySelectorAll<HTMLElement>("[data-called]") ?? [])].map((row) => ({ row, left: find("left", row), who: find("who", row), stays: find("stays", row) }));
    /** Where the pale bars are, which follow the real ones slowly, and the harm that one cast did. */
    let shown = 1, mineShown = 1, before: { foe: unknown; health: number } | null = null, harm = 0, quiet = 9, flash = 0, last = performance.now(), frame = 0, health0 = 100, calm = Infinity, locked = 0;
    const draw = (time: number) => {
      frame = requestAnimationFrame(draw);
      const dt = Math.min(0.1, Math.max(0, time - last) / 1000), scene = view(), now = scene?.fight;
      last = time;
      if (!scene || !now) return;
      const seen = scene.aimedAt(), foe = seen?.foe ?? null;
      for (const item of slots) {
        const spell = now.spells.find(({ id }) => id === item.id);
        if (!spell) continue;
        const ready = now.ready(spell), left = now.waits.get(spell.id) ?? 0;
        item.wait?.setAttribute("stroke-dashoffset", String(ROUND * ready));
        if (item.left) item.left.textContent = left > 0.05 ? (left < 1 ? left.toFixed(1) : String(Math.ceil(left))) : "";
        if (item.was !== ready >= 1) item.slot.classList.toggle("fight__slot--ready", item.was = ready >= 1);
      }
      if (enemy && mark) {
        enemy.style.opacity = mark.style.opacity = seen ? "1" : "0";
        if (seen && foe) {
          if (!before || before.foe !== foe) { shown = foe.health / foe.full; harm = 0; quiet = 9; locked = 0; }
          else if (foe.health < before.health) { harm += before.health - foe.health; quiet = 0; }
          before = { foe, health: foe.health };
          quiet += dt;
          locked += dt;
          if (quiet > 1.6) harm = 0;
          const share = foe.health / foe.full;
          if (quiet > 0.35) shown += (share - shown) * (1 - Math.exp(-dt * 6));
          const size = Math.max(0.78, Math.min(1.15, seen.high / 230));
          enemy.style.transform = `translate(${seen.x.toFixed(1)}px, ${seen.top.toFixed(1)}px) translate(-50%, -100%) scale(${size.toFixed(3)})`;
          if (name && name.textContent !== foe.home.label) name.textContent = foe.home.label;
          if (health) { health.style.transform = `scaleX(${share})`; health.style.background = foe.frozen ? FROST : EMBER; }
          if (trail) trail.style.transform = `scaleX(${Math.max(share, shown)})`;
          const state = foe.frozen ? "Frozen" : foe.stunned ? "Stunned" : "";
          if (sum) { sum.textContent = harm ? String(Math.round(harm)) : state; sum.style.opacity = String(harm ? Math.min(1, (1.6 - quiet) * 3) : state ? 1 : 0); }
          // The mark closes in on somebody new.
          const wide = Math.max(34, Math.min(170, seen.high * 0.62)) * (1 + 0.6 * Math.exp(-locked * 9));
          mark.style.transform = `translate(${seen.x.toFixed(1)}px, ${seen.y.toFixed(1)}px) translate(-50%, -50%) scale(${(wide / 100).toFixed(3)})`;
          ring?.setAttribute("transform", `rotate(${(time / 60 % 360).toFixed(1)} 50 50)`);
        } else before = null;
      }
      const { player } = now, share = player.health / player.full;
      if (player.health < health0 - 0.5 && player.calm < calm) flash = 1;
      health0 = player.health;
      calm = player.calm;
      flash *= Math.exp(-dt * 2.6);
      mineShown = share > mineShown ? share : mineShown + (share - mineShown) * (1 - Math.exp(-dt * 3));
      if (mine) mine.style.transform = `scaleX(${share})`;
      if (shield) shield.style.transform = `scaleX(${Math.min(1, player.shield / player.full)})`;
      if (after) after.style.transform = `scaleX(${Math.max(share, mineShown)})`;
      for (const { row, left, id } of sides) {
        const ally = now.allies.find(({ home }) => home.id === id);
        if (!ally) continue;
        if (left) left.style.transform = `scaleX(${ally.health / ally.full})`;
        row.style.opacity = ally.beaten ? "0.5" : "1";
      }
      const here = called.length ? now.allies.filter((ally) => ally.called && ally.gone < 0) : [];
      called.forEach(({ row, left, who, stays }, i) => {
        const ally = here[i];
        row.hidden = !ally;
        if (!ally) return;
        if (left) left.style.transform = `scaleX(${ally.health / ally.full})`;
        if (who && who.textContent !== ally.home.label) who.textContent = ally.home.label;
        const seconds = `${Math.ceil(ally.left)} s`;
        if (stays && stays.textContent !== seconds) stays.textContent = seconds;
        row.style.opacity = ally.beaten ? "0.5" : "1";
      });
      if (life) life.style.opacity = share < 1 || now.foes.some(({ foe: other }) => other.awake && !other.beaten) ? "1" : "0.55";
      if (hurt) hurt.style.opacity = String(Math.min(1, flash + Math.max(0, 0.35 - share) * 1.6));
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [view, spells.length, fights, friends.length, calls]);

  if (!fights && !spells.length && !friends.length) return null;
  return (
    <div className="fight" ref={root}>
      {fights && <>
        <div className="fight__hurt" data-hurt style={{ boxShadow: HURT }} />
        <svg className="fight__mark" data-mark viewBox="0 0 100 100" aria-hidden="true">
          <g data-ring fill="none" stroke="#f4fbff" strokeWidth="1.6" strokeLinecap="round">
            {[0, 90, 180, 270].map((turn) => <path key={turn} d="M50 5A45 45 0 0 1 74 12" transform={`rotate(${turn} 50 50)`} />)}
          </g>
          <path d="M50 45.5L54.5 50L50 54.5L45.5 50Z" fill="#f4fbff" fillOpacity="0.9" />
        </svg>
        <div className="fight__enemy" data-enemy>
          <span className="fight__name" data-name />
          <span className="fight__bar"><span className="fight__trail" data-trail /><span className="fight__fill" data-health /></span>
          <span className="fight__sum" data-sum />
        </div>
      </>}
      {friends.length + calls > 0 && <ul className="fight__side" aria-label="At your side">
        {friends.slice(0, 6).map(({ id, label }) => <li key={id} data-ally={id}><span className="fight__friend">{label}</span><span className="fight__bar"><span className="fight__fill" data-left style={{ background: SIDE }} /></span></li>)}
        {Array.from({ length: calls }, (_, i) => <li key={i} data-called hidden><span className="fight__called"><span className="fight__friend" data-who /><span className="fight__stays" data-stays /></span><span className="fight__bar"><span className="fight__fill" data-left style={{ background: SIDE }} /></span></li>)}
      </ul>}
      <div className={`fight__low${touch ? " fight__low--touch" : ""}`}>
        {spells.length > 0 && <ul className="fight__slots" aria-label="Spells">
          {spells.map((spell) => <Slot key={spell.id} spell={spell} touch={touch} onCast={(key) => view()?.castSpell(key)} />)}
        </ul>}
        {fights && <div className="fight__life" data-life role="img" aria-label="Your health">
          <span className="fight__trail" data-after /><span className="fight__fill" data-mine style={{ background: LIFE }} /><span className="fight__fill fight__shield" data-shield style={{ background: SHIELD, transform: "scaleX(0)" }} />
        </div>}
      </div>
    </div>
  );
}
