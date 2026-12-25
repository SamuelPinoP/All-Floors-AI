import { useEffect, useRef } from "react";
import type { Element, Spell } from "../engine/spells";
import type { Preview } from "../types";
import type { SceneView } from "../viewport/SceneView";
import "./FightHud.css";

/** What each element looks like on screen: its light, its body and its shade. */
const TONES: Record<Element, { light: string; body: string; shade: string; night: string }> = {
  ice: { light: "#e9fbff", body: "#79cdf5", shade: "#2a6fae", night: "#0b1f33" },
  fire: { light: "#fff0c2", body: "#ff9a3d", shade: "#c2361a", night: "#2b0f08" },
  lightning: { light: "#ffffff", body: "#a9b8ff", shade: "#5a4bd6", night: "#15102e" },
};
const EMBER = "linear-gradient(90deg, #d8452b, #ff9a4d)", FROST = "linear-gradient(90deg, #4aa6dd, #c9f2ff)", LIFE = "linear-gradient(90deg, #b8322f, #f06a5d)";
const HURT = "inset 0 0 22vmin 5vmin rgba(150, 12, 8, 0.85)";

/** One crystal of the picture, standing on `x, y` and leaning by `turn` degrees. Its left side is in the light. */
function Shard({ x, y, turn, tall, wide, tone }: { x: number; y: number; turn: number; tall: number; wide: number; tone: (typeof TONES)["ice"] }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${turn})`}>
      <path d={`M0 ${-tall}L${wide} ${-tall * 0.68}L${wide * 0.72} 0H${-wide * 0.72}L${-wide} ${-tall * 0.68}Z`} fill={tone.body} />
      <path d={`M0 ${-tall}L${-wide} ${-tall * 0.68}L${-wide * 0.72} 0H${-wide * 0.1}L${-wide * 0.2} ${-tall * 0.6}Z`} fill={tone.light} opacity="0.92" />
      <path d={`M0 ${-tall}L${wide} ${-tall * 0.68}L${wide * 0.72} 0H${wide * 0.34}L${wide * 0.42} ${-tall * 0.64}Z`} fill={tone.shade} opacity="0.85" />
      <path d={`M0 ${-tall}L${-wide * 0.2} ${-tall * 0.6}L${wide * 0.42} ${-tall * 0.64}Z`} fill={tone.light} />
    </g>
  );
}

function Picture({ element }: { element: Element }) {
  const tone = TONES[element];
  if (element === "fire") return <path d="M37 12c3 9 14 14 14 28a15 15 0 0 1-30 1c0-7 4-10 6-15 2 3 3 5 3 8 5-5 8-12 7-22z" fill={tone.body} stroke={tone.light} strokeWidth="1.5" />;
  if (element === "lightning") return <path d="M41 10L22 40h12l-5 22 21-32H37z" fill={tone.light} stroke={tone.body} strokeWidth="2" />;
  return <>
    <Shard x={24} y={54} turn={-24} tall={25} wide={5} tone={tone} />
    <Shard x={48} y={54} turn={26} tall={28} wide={5.5} tone={tone} />
    <Shard x={36} y={57} turn={3} tall={43} wide={8} tone={tone} />
  </>;
}

/** The outline of a slot, and the way round that the dark of a wait goes. */
const ROUND = 26 * 2 * Math.PI;

function Slot({ spell, onCast, touch }: { spell: Spell; onCast: (key: string) => void; touch: boolean }) {
  const tone = TONES[spell.element], id = `slot-${spell.id}`, key = spell.key.toUpperCase();
  const picture = (
    <svg viewBox="0 0 72 72" className="fight__picture" aria-hidden="true">
      <defs>
        <radialGradient id={`${id}-back`} cx="0.5" cy="0.35" r="0.8"><stop offset="0" stopColor={tone.shade} /><stop offset="1" stopColor={tone.night} /></radialGradient>
        <linearGradient id={`${id}-rim`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={tone.light} stopOpacity="0.95" /><stop offset="1" stopColor={tone.body} stopOpacity="0.35" /></linearGradient>
        <clipPath id={`${id}-in`}><rect x="3" y="3" width="66" height="66" rx="13" /></clipPath>
      </defs>
      <rect x="3" y="3" width="66" height="66" rx="13" fill={`url(#${id}-back)`} />
      <g clipPath={`url(#${id}-in)`}>
        <Picture element={spell.element} />
        <circle data-wait cx="36" cy="36" r="26" fill="none" stroke="#05080d" strokeOpacity="0.74" strokeWidth="52" strokeDasharray={ROUND} strokeDashoffset={ROUND} transform="rotate(-90 36 36)" />
      </g>
      <rect data-rim x="3" y="3" width="66" height="66" rx="13" fill="none" stroke={`url(#${id}-rim)`} strokeWidth="1.8" />
    </svg>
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
  const root = useRef<HTMLDivElement>(null), spells = preview.spells ?? [], fights = enemies(preview) > 0;

  useEffect(() => {
    const find = <T extends globalThis.Element>(name: string, from: ParentNode | null = root.current) => from?.querySelector<T & { style: CSSStyleDeclaration }>(`[data-${name}]`) ?? null;
    const enemy = find("enemy"), name = find("name"), health = find("health"), trail = find("trail"), sum = find("sum"), mark = find("mark"), ring = find("ring");
    const mine = find("mine"), after = find("after"), hurt = find("hurt"), life = find("life");
    const slots = [...(root.current?.querySelectorAll<HTMLElement>("[data-slot]") ?? [])].map((slot) => ({ slot, wait: find("wait", slot), left: find("left", slot), id: slot.dataset.slot!, was: true }));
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
      if (after) after.style.transform = `scaleX(${Math.max(share, mineShown)})`;
      if (life) life.style.opacity = share < 1 || now.foes.some(({ foe: other }) => other.awake && !other.beaten) ? "1" : "0.55";
      if (hurt) hurt.style.opacity = String(Math.min(1, flash + Math.max(0, 0.35 - share) * 1.6));
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [view, spells.length, fights]);

  if (!fights && !spells.length) return null;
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
      <div className={`fight__low${touch ? " fight__low--touch" : ""}`}>
        {spells.length > 0 && <ul className="fight__slots" aria-label="Spells">
          {spells.map((spell) => <Slot key={spell.id} spell={spell} touch={touch} onCast={(key) => view()?.castSpell(key)} />)}
        </ul>}
        {fights && <div className="fight__life" data-life role="img" aria-label="Your health">
          <span className="fight__trail" data-after /><span className="fight__fill" data-mine style={{ background: LIFE }} />
        </div>}
      </div>
    </div>
  );
}
