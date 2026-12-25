import { useId, type ReactNode } from "react";
import type { Element } from "../engine/spells";

/** What each element looks like on screen: its light, its body and its shade. */
const TONES: Record<Element, { light: string; body: string; shade: string; night: string }> = {
  ice: { light: "#e9fbff", body: "#79cdf5", shade: "#2a6fae", night: "#0b1f33" },
  fire: { light: "#fff0c2", body: "#ff9a3d", shade: "#c2361a", night: "#2b0f08" },
  lightning: { light: "#ffffff", body: "#a9b8ff", shade: "#5a4bd6", night: "#15102e" },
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
  return <>
    <Shard x={24} y={54} turn={-24} tall={25} wide={5} tone={tone} />
    <Shard x={48} y={54} turn={26} tall={28} wide={5.5} tone={tone} />
    <Shard x={36} y={57} turn={3} tall={43} wide={8} tone={tone} />
  </>;
}

/** A square picture of what a spell throws. `children` lie over the picture, inside its rounded edge. */
export function SpellPicture({ element, className, children }: { element: Element; className?: string; children?: ReactNode }) {
  const tone = TONES[element], id = `spell${useId().replace(/:/g, "")}`;
  return (
    <svg viewBox="0 0 72 72" className={className} aria-hidden="true">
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
