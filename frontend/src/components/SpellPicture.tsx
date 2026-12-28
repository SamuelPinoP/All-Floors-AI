import { useId, type ReactNode } from "react";
import { PLAIN_LOOK, type Element, type Spell } from "../engine/spells";
import { dyeOf } from "../viewport/magic/dye";

/** What each element looks like on screen: its light, its body and its shade. */
const TONES: Record<Element, { light: string; body: string; shade: string; night: string }> = {
  ice: { light: "#e9fbff", body: "#79cdf5", shade: "#2a6fae", night: "#0b1f33" },
  fire: { light: "#fff0c2", body: "#ff9a3d", shade: "#c2361a", night: "#2b0f08" },
  lightning: { light: "#ffffff", body: "#a9b8ff", shade: "#5a4bd6", night: "#15102e" },
  dark: { light: "#d9cdf2", body: "#6f5f96", shade: "#2c2440", night: "#0a0811" },
  ghost: { light: "#d6fff5", body: "#3f9d92", shade: "#1d5a5c", night: "#06181b" },
};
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

function Drawing({ element }: { element: Element }) {
  const tone = TONES[element];
  if (element === "fire") return <path d="M37 12c3 9 14 14 14 28a15 15 0 0 1-30 1c0-7 4-10 6-15 2 3 3 5 3 8 5-5 8-12 7-22z" fill={tone.body} stroke={tone.light} strokeWidth="1.5" />;
  if (element === "lightning") return <path d="M41 10L22 40h12l-5 22 21-32H37z" fill={tone.light} stroke={tone.body} strokeWidth="2" />;
  // Panes of dark glass, one behind the other, with the light on their edges.
  if (element === "dark") return <>{[[15, 20, 0.95], [25, 16, 0.85], [35, 12, 0.8]].map(([x, y, thick]) => (
    <path key={x} d={`M${x} ${y + 6}L${x + 22} ${y}V${y + 38}L${x} ${y + 44}Z`} fill={tone.night} fillOpacity={thick} stroke={tone.light} strokeWidth="1.4" strokeLinejoin="round" />
  ))}<path d="M40 22L52 18.7V30L40 42Z" fill={tone.light} opacity="0.22" /></>;
  if (element === "ghost") return <g stroke={tone.light} strokeWidth="1.4" strokeLinejoin="round">
    <path d="M12 44c6 3 36 3 48-3-2 9-7 16-13 16H23c-6 0-10-6-11-13z" fill={tone.body} />
    <path d="M36 10v33M22 17v26M49 17v24" fill="none" />
    <path d="M27 15c6 3 13 3 18 0 2 7 2 14 0 21-6-3-12-3-18 0-2-7-2-14 0-21zM15 21c3 2 7 2 10 0v17c-3-2-7-2-10 0zM47 21c3 2 6 2 9 0v15c-3-2-6-2-9 0z" fill={tone.light} fillOpacity="0.55" />
  </g>;
  return <>
    <Shard x={24} y={54} turn={-24} tall={25} wide={5} tone={tone} />
    <Shard x={48} y={54} turn={26} tall={28} wide={5.5} tone={tone} />
    <Shard x={36} y={57} turn={3} tall={43} wide={8} tone={tone} />
  </>;
}

/** A square picture of what a spell throws. `children` lie over the picture, inside its rounded edge. */
/** Its light in the color that somebody gave it. */
function dyedLike({ element, look, color }: Pick<Spell, "element" | "look" | "color">): string | undefined {
  const { turn, full, bright } = dyeOf(element === "ghost" ? { element: "ghost", look: { ...PLAIN_LOOK, ...look, color: color ?? null } } : { element, look }, true);
  return turn === 0 && full === 1 && bright === 1 ? undefined : `hue-rotate(${Math.round(turn * 180 / Math.PI)}deg) saturate(${full.toFixed(2)}) brightness(${Math.min(1.35, Math.max(0.6, bright ** 0.5)).toFixed(2)})`;
}

export function SpellPicture({ element, look, color, className, children }: Pick<Spell, "element" | "look" | "color"> & { className?: string; children?: ReactNode }) {
  const tone = TONES[element], id = `spell${useId().replace(/:/g, "")}`;
  return (
    <svg viewBox="0 0 72 72" className={className} style={{ filter: dyedLike({ element, look, color }) }} aria-hidden="true">
      <defs>
        <radialGradient id={`${id}-back`} cx="0.5" cy="0.35" r="0.8"><stop offset="0" stopColor={tone.shade} /><stop offset="1" stopColor={tone.night} /></radialGradient>
        <linearGradient id={`${id}-rim`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={tone.light} stopOpacity="0.95" /><stop offset="1" stopColor={tone.body} stopOpacity="0.35" /></linearGradient>
        <clipPath id={`${id}-in`}><rect x="3" y="3" width="66" height="66" rx="13" /></clipPath>
      </defs>
      <rect x="3" y="3" width="66" height="66" rx="13" fill={`url(#${id}-back)`} />
      <g clipPath={`url(#${id}-in)`}>
        <Drawing element={element} />
        {children}
      </g>
      <rect x="3" y="3" width="66" height="66" rx="13" fill="none" stroke={`url(#${id}-rim)`} strokeWidth="1.8" />
    </svg>
  );
}
