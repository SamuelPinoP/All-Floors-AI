import { useId, type ReactNode } from "react";
import { PLAIN_LOOK, type Element, type Spell } from "../engine/spells";
import { Color } from "three";
import { dyeOf } from "../viewport/magic/dye";

/** What each element looks like on screen: its light, its body and its shade. */
const TONES: Record<Element, { light: string; body: string; shade: string; night: string }> = {
  ice: { light: "#e9fbff", body: "#79cdf5", shade: "#2a6fae", night: "#0b1f33" },
  fire: { light: "#fff0c2", body: "#ff9a3d", shade: "#c2361a", night: "#2b0f08" },
  lightning: { light: "#ffffff", body: "#a9b8ff", shade: "#5a4bd6", night: "#15102e" },
  stone: { light: "#e6ddd0", body: "#a79c8d", shade: "#5f554a", night: "#1f1a15" },
  dark: { light: "#d9cdf2", body: "#6f5f96", shade: "#2c2440", night: "#0a0811" },
  mist: { light: "#f2f6f8", body: "#a9b9c2", shade: "#5b6d78", night: "#18222a" },
  ghost: { light: "#d6fff5", body: "#3f9d92", shade: "#1d5a5c", night: "#06181b" },
  thing: { light: "#dfe5ee", body: "#8b95a5", shade: "#444c5a", night: "#161a21" },
};
/** Where each rock of the picture is, how large, and how far it's turned. */
const ROCKS = [[22, 37, 0.95, -18], [45, 25, 1.35, 12], [54, 46, 0.7, 40]] as const;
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

/** Rocks are painted in their color, so their picture is as well. */
function toned(element: Element, look: Spell["look"]): (typeof TONES)["ice"] {
  if (element !== "stone" || !look?.color) return TONES[element];
  const { color } = look, mixed = (other: string, share: number) => `#${new Color(color).lerp(new Color(other), share).getHexString()}`;
  return { light: mixed("#ffffff", 0.55), body: mixed("#8a8178", 0.15), shade: mixed("#000000", 0.6), night: mixed("#000000", 0.9) };
}

function Drawing({ element, tone }: { element: Element; tone: (typeof TONES)["ice"] }) {
  // Three rocks over the hole that they came out of.
  if (element === "stone") return <>
    <path d="M10 60c8-5 15-3 22-6 9 3 19 1 30 6v12H10z" fill={tone.night} />
    <path d="M12 58l6-4 5 3 7-5 8 4 8-3 6 4 8 0" fill="none" stroke={tone.body} strokeWidth="1.6" strokeLinejoin="round" />
    {ROCKS.map(([x, y, size, turn]) => <g key={x} transform={`translate(${x} ${y}) rotate(${turn}) scale(${size})`}>
      <path d="M-9 -6L-1 -11 8 -7 11 2 5 10 -6 10 -11 3Z" fill={tone.body} />
      <path d="M-9 -6L-1 -11 8 -7 1 -3Z" fill={tone.light} />
      <path d="M8 -7L11 2 5 10 1 -3Z" fill={tone.shade} opacity="0.55" />
      <path d="M-6 10L5 10 1 -3Z" fill={tone.shade} />
    </g>)}
  </>;
  if (element === "fire") return <path d="M37 12c3 9 14 14 14 28a15 15 0 0 1-30 1c0-7 4-10 6-15 2 3 3 5 3 8 5-5 8-12 7-22z" fill={tone.body} stroke={tone.light} strokeWidth="1.5" />;
  if (element === "lightning") return <path d="M41 10L22 40h12l-5 22 21-32H37z" fill={tone.light} stroke={tone.body} strokeWidth="2" />;
  // Panes of dark glass, one behind the other, with the light on their edges.
  if (element === "dark") return <>{[[15, 20, 0.95], [25, 16, 0.85], [35, 12, 0.8]].map(([x, y, thick]) => (
    <path key={x} d={`M${x} ${y + 6}L${x + 22} ${y}V${y + 38}L${x} ${y + 44}Z`} fill={tone.night} fillOpacity={thick} stroke={tone.light} strokeWidth="1.4" strokeLinejoin="round" />
  ))}<path d="M40 22L52 18.7V30L40 42Z" fill={tone.light} opacity="0.22" /></>;
  // Banks of mist, one before the other, over a far hill.
  if (element === "mist") return <>
    <path d="M6 36L24 20 34 29 48 14 68 36V60H6z" fill={tone.shade} />
    {[[14, 34, 0.5], [9, 43, 0.75], [16, 52, 0.95]].map(([x, y, thick]) => <path key={y} d={`M${x} ${y}c5-6 12-5 15-1 4-6 14-5 16 0 6-3 11 0 11 4 0 3-3 5-7 5H${x - 2}c-6 0-5-7 2-8z`} fill={tone.light} fillOpacity={thick} />)}
  </>;
  // An anvil over the ground that cracks under it.
  if (element === "thing") return <>
    <path d="M20 8v9M32 5v9M45 8v9" stroke={tone.light} strokeWidth="1.8" strokeLinecap="round" opacity="0.5" />
    <path d="M9 23h15v-3h32v9c-9 0-13 3-14 8 0 4 2 6 7 8v5H24v-5c5-2 7-4 7-8-1-5-9-8-22-14z" fill={tone.body} />
    <path d="M24 20h32v3.4H24zM9 23h15v2.4H13z" fill={tone.light} />
    <path d="M24 45h25v5H24zM35 37c0 4 2 6 7 8h7c-5-2-7-4-7-8 1-5 5-8 14-8v-3c-14 0-20 4-21 11z" fill={tone.shade} opacity="0.75" />
    <path d="M10 56l9-3 5 4 9-4 7 4 8-4 6 4 8-2" fill="none" stroke={tone.body} strokeWidth="1.8" strokeLinejoin="round" />
  </>;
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
  const tone = toned(element, look), id = `spell${useId().replace(/:/g, "")}`;
  return (
    <svg viewBox="0 0 72 72" className={className} style={{ filter: dyedLike({ element, look, color }) }} aria-hidden="true">
      <defs>
        <radialGradient id={`${id}-back`} cx="0.5" cy="0.35" r="0.8"><stop offset="0" stopColor={tone.shade} /><stop offset="1" stopColor={tone.night} /></radialGradient>
        <linearGradient id={`${id}-rim`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={tone.light} stopOpacity="0.95" /><stop offset="1" stopColor={tone.body} stopOpacity="0.35" /></linearGradient>
        <clipPath id={`${id}-in`}><rect x="3" y="3" width="66" height="66" rx="13" /></clipPath>
      </defs>
      <rect x="3" y="3" width="66" height="66" rx="13" fill={`url(#${id}-back)`} />
      <g clipPath={`url(#${id}-in)`}>
        <Drawing element={element} tone={tone} />
        {children}
      </g>
      <rect x="3" y="3" width="66" height="66" rx="13" fill="none" stroke={`url(#${id}-rim)`} strokeWidth="1.8" />
    </svg>
  );
}
