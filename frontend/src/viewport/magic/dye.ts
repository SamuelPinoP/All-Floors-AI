import * as THREE from "three";
import { SHIP_COLOR, type Element, type Spell, type SpellLook } from "../../engine/spells";

/**
 * How the light of a spell becomes another colour: how far round the colour wheel, how colourful, and how
 * bright. White stays white, so ice keeps its glints and fire its white heart, whatever colour they are.
 */
export interface Dye { turn: number; full: number; bright: number }
export const PLAIN: Readonly<Dye> = { turn: 0, full: 1, bright: 1 };

/** The colour that each kind of spell shines in by itself, as light. */
const OWN: Record<Element, THREE.Color> = {
  ice: new THREE.Color(0.42, 0.80, 1.0), fire: new THREE.Color(1.0, 0.42, 0.10), lightning: new THREE.Color(0.52, 0.64, 1.0), stone: new THREE.Color(0.48, 0.455, 0.424), dark: new THREE.Color(0.4, 0.5, 0.7), mist: new THREE.Color(0.78, 0.84, 0.88), ghost: new THREE.Color(SHIP_COLOR), thing: new THREE.Color(1.0, 0.82, 0.55),
};
/** What it is called on a colour picker. */
export const ownColour = (element: Element) => { const own = OWN[element]; if (element === "stone") return `#${own.getHexString()}`; const most = Math.max(own.r, own.g, own.b); return `#${own.clone().multiplyScalar(1 / most).getHexString()}`; };

const A = new THREE.Vector3(2, -1, -1).normalize(), B = new THREE.Vector3(0, 1, -1).normalize(), at = new THREE.Vector3();
/** Where a colour lies on the wheel, and how far it is from grey. */
function wheel(colour: THREE.Color): [turn: number, full: number] {
  at.set(colour.r, colour.g, colour.b);
  const x = at.dot(A), y = at.dot(B);
  return [Math.atan2(y, x), Math.hypot(x, y) / Math.max(1e-6, colour.r + colour.g + colour.b)];
}

/** What a spell is dyed in. Rocks are painted in theirs (`stone.ts`), and their dust stays dust. A ship takes its colour whole (`ghost.ts`), so its light needs none, but its picture does. */
export function dyeOf(spell: Pick<Spell, "element" | "look">, picture = false): Dye {
  if (!spell.look) return PLAIN;
  // It's asked for in every frame, and a look is never changed, only replaced.
  const known = picture ? undefined : DYES.get(spell.look), dye = known ?? work(spell, picture);
  if (!known && !picture) DYES.set(spell.look, dye);
  return dye;
}
const DYES = new WeakMap<SpellLook, Dye>();

function work({ element, look }: Pick<Spell, "element" | "look">, picture: boolean): Dye {
  const bright = look?.bright ?? 1;
  if (element === "stone") return PLAIN;
  if (!look?.color || element === "ghost" && !picture) return { ...PLAIN, bright };
  const own = OWN[element], colour = new THREE.Color(look.color), [from, was] = wheel(own), [to, full] = wheel(colour);
  // A dark colour is less light of it.
  return { turn: to - from, full: Math.min(2.5, full / was), bright: bright * (0.2 + 0.8 * Math.max(colour.r, colour.g, colour.b)) };
}

/** A colour of light in a dye. The shaders do the same with `DYED`. */
export function dyed(colour: THREE.Color, { turn, full, bright }: Dye): THREE.Color {
  if (turn === 0 && full === 1) return colour.clone().multiplyScalar(bright);
  const { r, g, b } = colour, grey = (r + g + b) / 3, c = Math.cos(turn) * full, s = Math.sin(turn) * full / Math.sqrt(3), [x, y, z] = [r - grey, g - grey, b - grey];
  return new THREE.Color(Math.max(0, grey + x * c + (z - y) * s), Math.max(0, grey + y * c + (x - z) * s), Math.max(0, grey + z * c + (y - x) * s)).multiplyScalar(bright);
}

/** `dye` holds what a Dye does: turn, full, bright. */
export const DYED = /* glsl */ `
  vec3 dyed(vec3 light, vec3 dye) {
    vec3 grey = vec3(dot(light, vec3(1.0 / 3.0))), off = light - grey;
    return max(vec3(0.0), grey + off * cos(dye.x) * dye.y + (off.zxy - off.yzx) * (sin(dye.x) * dye.y * 0.57735)) * dye.z;
  }
`;
