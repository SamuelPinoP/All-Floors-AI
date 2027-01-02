import * as THREE from "three";
import type { AssetRecipe } from "../../types";
import type { V3 } from "./clay";
import { beast, HEADS, marked, type BeastPlan, type Body, type Coloured, type HeadShape, type HornKind } from "./beast";
import { biped, type BipedPlan, type Weapon } from "./biped";
import { bug, type BugPlan } from "./bugs";
import { SKINS, type SkinKind } from "./coat";
import { blob, snake, type BlobPlan, type SnakePlan } from "./others";

/** What people can change about a creature. The numbers are next to its kind's own, where 1 is as it usually is. */
export interface CreatureLook {
  kind: string;
  coat: SkinKind;
  pattern: Coloured["pattern"];
  bulk: number; head: number; legs: number; arms: number; neck: number; tail: number; hair: number;
  horns: HornKind; horn_size: number;
  wings: "none" | "skin" | "feathers"; wing_size: number;
  spikes: "none" | "spikes" | "plates";
  weapon: Weapon; weapon_size: number; shield: boolean;
  /** How much of it is under plates of metal, from 0 to 1. */
  armor: number;
  /** How much of its metal is rust, from 0 to 1. */
  rust: number;
  eyes: "calm" | "glow";
  cloth: string;
  metal: string;
  /** Its horns and claws, and the skin or feathers of its wings. Null is what its kind has. */
  horn_color: string | null; wing_color: string | null;
}
export type Form = Body["stance"];

interface Kind {
  form: Form;
  coat: SkinKind;
  plan: Record<string, unknown>;
  /** What it has without anybody saying so. */
  usual?: Partial<Omit<CreatureLook, "kind" | "coat">>;
  head?: keyof typeof HEADS;
  face?: Partial<HeadShape>;
  claw?: V3;
  nose?: V3;
  /** Eyes like a cat's in the light. */
  slit?: boolean;
  /** What its wings are made from, next to its body's colour. */
  sails?: number;
}

const IVORY: V3 = [0.5, 0.45, 0.36], BLACK: V3 = [0.02, 0.015, 0.012], PINK: V3 = [0.3, 0.11, 0.09], HORN: V3 = [0.25, 0.19, 0.12], YELLOW: V3 = [0.42, 0.29, 0.06];
const tail = (long: number, thick = 1, up = 0, bare = false) => ({ long, thick, up, bare });
const on = (form: Form, coat: SkinKind, plan: Record<string, unknown>, more: Partial<Kind> = {}): Kind => ({ form, coat, plan, ...more });
const cat = (plan: Partial<BeastPlan>, usual: Kind["usual"] = {}, more: Partial<Kind> = {}) => on("beast", "fur", { legs: 0.84, trunk: 1.16, neck: 0.72, rise: -0.1, hair: 0.012, mane: 0.2, paws: 1.25, tail: tail(1.5, 0.62, 0.12), ...plan }, { head: "cat", claw: IVORY, nose: PINK, usual, ...more });
const man = (coat: SkinKind, plan: Partial<BipedPlan>, usual: Kind["usual"] = {}, more: Partial<Kind> = {}) => on("biped", coat, { ...plan }, { usual, ...more });

/** Everything that can be modelled. `backend/app/engines/creatures.py` knows how large each is, its colours and how it fights. */
export const KINDS = {
  wolf: on("beast", "fur", {}, { head: "wolf", usual: { pattern: "saddle" } }),
  hellhound: on("beast", "fur", { mass: 1.35, hair: 0.016, mane: 0.5, paws: 1.25, head: 1.1, tail: tail(1, 0.7) }, { head: "wolf", face: { muzzle: [1.15, 1.15, 0.9], fangs: 1.5, jaw: 1.15 }, usual: { eyes: "glow", spikes: "spikes" }, claw: BLACK }),
  fox: on("beast", "fur", { mass: 0.72, legs: 0.82, trunk: 0.9, head: 0.9, hair: 0.034, mane: 0.6, paws: 0.8, tail: tail(1.35, 1.7) }, { head: "wolf", face: { muzzle: [0.8, 0.82, 0.95], ear: { kind: "point", size: 1.3 } } }),
  tiger: cat({ mass: 1.25, head: 0.98, hair: 0.014, paws: 1.3 }, { pattern: "stripes" }),
  lion: cat({ mass: 1.3, head: 1.05, hair: 0.014, mane: 4.2, paws: 1.35, tail: tail(1.4, 0.5, 0.1) }),
  leopard: cat({ mass: 1, head: 0.88, hair: 0.011, mane: 0.1, paws: 1.1, tail: tail(1.6, 0.6, 0.15) }, { pattern: "spots" }),
  panther: cat({ mass: 1.05, head: 0.9, hair: 0.010, mane: 0.1, paws: 1.15, tail: tail(1.6, 0.6, 0.15) }),
  sabertooth: cat({ mass: 1.5, trunk: 1.05, head: 1.15, hair: 0.018, mane: 0.7, paws: 1.45, tail: tail(0.5, 0.8) }, { pattern: "stripes" }, { face: { fangs: 3.6, jaw: 1.05 } }),
  bear: on("beast", "fur", { mass: 2.1, legs: 0.8, trunk: 1.05, neck: 0.8, rise: -0.2, head: 1.2, hair: 0.05, mane: 0.3, paws: 1.5, tail: tail(0.18, 1.2) }, { head: "bear", claw: [0.1, 0.08, 0.06] }),
  boar: on("beast", "fur", { mass: 1.7, legs: 0.72, trunk: 0.95, neck: 0.7, rise: -0.55, head: 1.25, hair: 0.03, mane: 0.8, paws: 0.85, tail: tail(0.45, 0.5) }, { head: "boar", nose: [0.15, 0.075, 0.06], usual: { pattern: "saddle" } }),
  ram: on("beast", "fur", { mass: 1.25, trunk: 0.95, neck: 0.9, rise: 0.25, head: 1.05, hair: 0.04, mane: 0.7, paws: 0.85, tail: tail(0.35, 0.7) }, { head: "wolf", face: { taper: 1.1, muzzle: [0.9, 1.05, 0.95], stop: 0.3, fangs: 0, nose: 0.8, ear: { kind: "flop", size: 1.3 } }, claw: HORN, slit: true, usual: { horns: "ram", horn_size: 1.4 } }),
  deer: on("beast", "fur", { mass: 1.05, legs: 1.3, trunk: 0.95, neck: 1.35, rise: 0.75, head: 0.92, hair: 0.014, mane: 1.2, paws: 0.7, tail: tail(0.3, 1) }, { head: "wolf", face: { muzzle: [0.82, 0.95, 1], stop: 0.4, ear: { kind: "flop", size: 1.5 }, fangs: 0 }, claw: HORN, usual: { horns: "antlers", horn_size: 1.15 } }),
  bull: on("beast", "fur", { mass: 2.2, legs: 0.95, trunk: 1.1, neck: 0.7, rise: -0.1, head: 1.25, hair: 0.008, mane: 1, paws: 1, tail: tail(1.3, 0.35) }, { head: "bull", claw: HORN, usual: { horns: "curved", horn_size: 1.5 } }),
  rat: on("beast", "fur", { mass: 0.95, legs: 0.42, trunk: 1, neck: 0.6, rise: -0.25, head: 1.1, hair: 0.022, mane: 0.3, paws: 0.85, tail: tail(2, 0.42, 0, true) }, { head: "rat", claw: [0.3, 0.25, 0.2], nose: [0.28, 0.12, 0.1] }),
  dragon: on("beast", "scales", { mass: 1.35, legs: 0.92, trunk: 1.12, neck: 2.3, rise: 0.25, head: 1.25, mane: 0, paws: 1.45, tail: tail(3, 1.5, 0.1) }, { head: "dragon", claw: [0.16, 0.12, 0.085], slit: true, sails: 0.9, usual: { horns: "long", horn_size: 1.1, wings: "skin", wing_size: 1.25, spikes: "spikes" } }),
  wyvern: on("beast", "scales", { mass: 1.05, legs: 0.85, trunk: 0.95, neck: 1.7, rise: 0.45, head: 1.1, mane: 0, paws: 1.4, fores: false, tail: tail(3, 1.2, 0.1) }, { head: "dragon", claw: [0.16, 0.12, 0.085], slit: true, sails: 0.9, usual: { horns: "short", horn_size: 1.4, wings: "skin", wing_size: 1.45, spikes: "spikes" } }),
  crocodile: on("beast", "scales", { mass: 1.3, legs: 0.42, trunk: 1.35, neck: 0.55, rise: -0.35, head: 1.35, mane: 0, paws: 1.15, deep: 0.55, tail: tail(2.8, 1.5) }, { head: "dragon", face: { muzzle: [1.05, 0.8, 1.5], skull: [1.05, 0.8, 1], stop: 0.25, ear: { kind: "none", size: 1 } }, claw: [0.1, 0.08, 0.06], slit: true, usual: { spikes: "plates" } }),
  lizard: on("beast", "scales", { mass: 0.9, legs: 0.5, trunk: 1.15, neck: 0.8, rise: 0.05, head: 1.05, mane: 0, paws: 1.3, deep: 0.66, tail: tail(2.9, 1.1, 0.05) }, { head: "snake", claw: [0.1, 0.08, 0.06], slit: true }),
  griffin: on("beast", "fur", { mass: 1.25, legs: 0.95, trunk: 1.05, neck: 1.25, rise: 0.5, hair: 0.022, mane: 0.8, paws: 1.35, tail: tail(1.5, 0.6, 0.1) }, { head: "bird", claw: [0.32, 0.24, 0.06], sails: 0.7, usual: { pattern: "saddle", wings: "feathers", wing_size: 1.35 } }),
  eagle: on("beast", "fur", { mass: 0.8, legs: 0.55, trunk: 0.7, neck: 0.9, rise: 0.5, head: 0.85, hair: 0.022, mane: 0.3, paws: 1.2, fores: false, tail: tail(0.9, 1.6) }, { head: "bird", claw: YELLOW, sails: 1, usual: { wings: "feathers", wing_size: 1.15 } }),
  bat: on("beast", "fur", { mass: 0.75, legs: 0.5, trunk: 0.6, neck: 0.6, rise: 0.5, head: 1.05, hair: 0.02, mane: 0.5, paws: 0.9, fores: false, tail: tail(0.2, 0.5) }, { head: "bat", claw: [0.1, 0.08, 0.06], nose: [0.1, 0.04, 0.03], sails: 0.9, usual: { wings: "skin", wing_size: 1.2, eyes: "glow" } }),

  spider: on("bug", "fur", { hair: 0.016 }),
  widow: on("bug", "shell", { stout: 0.75, span: 1.25, rear: 1.15, raised: 0.25 }),
  scorpion: on("bug", "shell", { stands: 0.62, span: 0.85, stout: 1.1, broad: 1.15, rear: 0.85, long: 1.25, raised: 0.05, pincers: 1.15, sting: 1, fangs: 0.5, eyes: 4 }),
  crab: on("bug", "shell", { legs: 10, stands: 0.6, span: 0.9, stout: 1.25, front: 1.25, broad: 1.7, rear: 0.6, long: 0.7, raised: 0, pincers: 1.7, fangs: 0.3, eyes: 2 }),
  beetle: on("bug", "shell", { legs: 6, stands: 0.8, span: 0.85, stout: 1.5, broad: 1.2, rear: 1.25, long: 0.9, raised: 0.05, cased: true, fangs: 0.7, feelers: 0.7, eyes: 2 }, { usual: { horns: "nose" } }),
  ant: on("bug", "shell", { legs: 6, stands: 1.1, span: 0.95, stout: 0.85, front: 0.85, broad: 0.8, rear: 0.9, long: 1.1, raised: 0.25, fangs: 1.3, feelers: 1, eyes: 2 }),

  snake: on("snake", "scales", {}, { slit: true, usual: { pattern: "patches" } }),
  cobra: on("snake", "scales", { hood: 1 }, { slit: true, usual: { pattern: "stripes" } }),
  rattlesnake: on("snake", "scales", { rattle: true, mass: 1.1, long: 0.9 }, { slit: true, usual: { pattern: "spots" } }),
  sea_serpent: on("snake", "scales", { mass: 1.9, long: 1.5, raised: 1.7, head: 1, face: "dragon" }, { slit: true, usual: { spikes: "plates", horns: "short" } }),
  worm: on("snake", "hide", { mass: 2.6, long: 1.7, raised: 1.7, face: "maw", grain: 0.035 }, { usual: { spikes: "spikes" } }),
  slime: on("blob", "jelly", {}),

  ogre: man("hide", { mass: 2.1, fat: 0.7, shoulders: 1.45, arms: 1.18, legs: 0.78, hands: 1.5, feet: 1.4, hunch: 0.45, head: 1.15, nose: 1.5, tusks: 1.2, claws: 0.5, grain: 0.017 }, { weapon: "club", armor: 0.5 }),
  troll: man("hide", { mass: 1.7, fat: 0.35, shoulders: 1.3, arms: 1.45, legs: 0.82, hands: 1.7, feet: 1.6, hunch: 0.75, head: 1.15, ears: 1.5, nose: 2.1, tusks: 0.9, claws: 1, mane: 1, grain: 0.022 }, { spikes: "spikes" }),
  orc: man("hide", { mass: 1.65, shoulders: 1.35, arms: 1.1, legs: 0.92, hands: 1.25, feet: 1.2, hunch: 0.3, head: 1.1, ears: 1.3, nose: 1.1, tusks: 1, claws: 0.3, grain: 0.015 }, { weapon: "axe", armor: 0.8 }),
  goblin: man("hide", { mass: 0.75, fat: 0.15, arms: 1.15, legs: 0.72, hands: 1.35, feet: 1.4, hunch: 0.45, head: 1.55, ears: 2.3, nose: 1.6, tusks: 0.4, claws: 0.5, grain: 0.014 }, { weapon: "dagger", armor: 0.2, cloth: "#59442f" }),
  demon: man("hide", { mass: 1.8, shoulders: 1.4, arms: 1.1, hands: 1.25, feet: 1.2, hunch: 0.2, head: 1.1, ears: 0.9, nose: 0.9, tusks: 0.5, claws: 1.4, grain: 0.018, tail: { long: 1.2, thick: 0.8 } }, { horns: "curved", horn_size: 1.6, wings: "skin", wing_size: 1.3, spikes: "spikes", eyes: "glow" }, { claw: BLACK, sails: 0.45 }),
  gargoyle: man("stone", { mass: 1.5, shoulders: 1.35, arms: 1.15, legs: 0.85, hands: 1.35, feet: 1.3, hunch: 0.6, head: 1.15, ears: 1.5, nose: 0.9, tusks: 0.8, claws: 1.3, tail: { long: 1, thick: 0.9 } }, { horns: "short", horn_size: 1.6, wings: "skin", wing_size: 1.15, eyes: "glow" }, { sails: 0.75 }),
  zombie: man("hide", { mass: 0.95, arms: 1.05, hands: 1.1, hunch: 0.35, head: 1.05, ears: 0.55, nose: 0.75, claws: 0.3, grain: 0.012 }, { cloth: "#3c3a33", pattern: "patches" }),
  yeti: man("fur", { mass: 2, fat: 0.2, shoulders: 1.5, arms: 1.35, legs: 0.82, hands: 1.5, feet: 1.5, hunch: 0.4, head: 1.15, ears: 0.6, nose: 0.9, tusks: 0.7, claws: 0.8, hair: 0.055, mane: 1.2 }),
  minotaur: man("fur", { face: "bull", mass: 1.9, shoulders: 1.45, arms: 1.08, hunch: 0.3, head: 1.25, hair: 0.012, mane: 1 }, { weapon: "axe", armor: 0.3, horns: "curved", horn_size: 1.5 }, { claw: HORN, nose: [0.03, 0.02, 0.02] }),
  werewolf: man("fur", { face: "wolf", mass: 1.5, shoulders: 1.3, arms: 1.25, hunch: 0.5, head: 1.15, hands: 1.3, feet: 1.3, claws: 1.3, hair: 0.03, mane: 1.2, tail: { long: 0.8, thick: 1.2 } }, { eyes: "glow" }, { claw: [0.05, 0.04, 0.035] }),
  ratman: man("fur", { face: "rat", mass: 0.95, arms: 1.15, legs: 0.85, hands: 1.2, feet: 1.3, hunch: 0.6, head: 1.15, claws: 0.9, hair: 0.018, mane: 0.6, tail: { long: 1.5, thick: 0.5 } }, { weapon: "spear", armor: 0.2, cloth: "#4a3f2e" }, { claw: [0.3, 0.25, 0.2], nose: [0.28, 0.12, 0.1] }),
  lizardman: man("scales", { face: "dragon", mass: 1.35, shoulders: 1.2, arms: 1.1, hunch: 0.35, head: 1.05, hands: 1.2, feet: 1.35, claws: 1, tail: { long: 1.9, thick: 1.5 } }, { weapon: "spear", shield: true, spikes: "plates", cloth: "#4a3a24" }, { slit: true }),
  skeleton: man("bone", { made: "bones", face: "skull", hunch: 0.15, rough: 0.7 }, { weapon: "sword", shield: true, armor: 0.3, eyes: "glow", cloth: "#413d3a" }),
  lich: man("bone", { made: "bones", face: "skull", hunch: 0.1, rough: 0.7, head: 1.1 }, { weapon: "staff", armor: 0.6, eyes: "glow", horns: "crown", cloth: "#33204a", metal: "#a8894a" }),
  knight: man("metal", { made: "plates", face: "helm", mass: 1.3 }, { weapon: "sword", shield: true, eyes: "glow" }),
  robot: man("metal", { made: "machine", face: "machine", mass: 1.6, shoulders: 1.2, rough: 0.34 }, { eyes: "glow", rust: 0 }),
  treant: man("bark", { made: "wood", face: "bark", mass: 2, shoulders: 1.35, arms: 1.35, legs: 0.8, hands: 1.5, feet: 1.5, hunch: 0.3 }, { eyes: "glow" }),
} satisfies Record<string, Kind>;
export type CreatureKind = keyof typeof KINDS;

/** How rough, how deep and how fine each covering is. */
const COATS: Record<SkinKind, { rough: number; relief: number; grain: number }> = {
  fur: { rough: 0.8, relief: 1, grain: 0.02 }, hide: { rough: 0.6, relief: 1, grain: 0.018 }, scales: { rough: 0.46, relief: 1, grain: 0.022 }, bone: { rough: 0.72, relief: 1, grain: 0.02 },
  shell: { rough: 0.27, relief: 1, grain: 0.02 }, metal: { rough: 0.42, relief: 0.1, grain: 0.02 }, bark: { rough: 0.9, relief: 1, grain: 0.034 }, jelly: { rough: 0.12, relief: 1, grain: 0.02 }, stone: { rough: 0.92, relief: 1, grain: 0.02 },
  ice: { rough: 0.13, relief: 1, grain: 0.095 },
};
/** What each way of being built can be given. */
export const CAN: Record<Form, ReadonlyArray<keyof CreatureLook>> = {
  beast: ["bulk", "head", "legs", "neck", "tail", "hair", "horns", "horn_size", "wings", "wing_size", "spikes"],
  biped: ["bulk", "head", "legs", "arms", "tail", "hair", "horns", "horn_size", "wings", "wing_size", "spikes", "weapon", "weapon_size", "shield", "armor", "rust"],
  bug: ["bulk", "legs", "tail", "hair", "horns", "horn_size", "spikes"],
  snake: ["bulk", "head", "neck", "tail", "horns", "horn_size", "spikes"],
  blob: ["bulk"],
};

export const kindOf = (kind: unknown): Kind => (KINDS as Record<string, Kind>)[String(kind)] ?? KINDS.wolf;
const PATTERNS = ["plain", "saddle", "stripes", "spots", "patches"], HORNS = ["none", "short", "curved", "ram", "long", "antlers", "crown", "nose"], WEAPONS = ["none", "club", "sword", "axe", "hammer", "spear", "dagger", "bow", "staff", "scythe"];

/** What a saved creature looks like, with what its kind has where nothing was said. */
export function lookOf({ params }: Pick<AssetRecipe, "params">): CreatureLook {
  const kind = String(params.kind) in KINDS ? String(params.kind) : "wolf", own = kindOf(kind), usual = own.usual ?? {};
  const much = (name: keyof CreatureLook, least: number, most: number) => { const value = Number(params[name] ?? usual[name as keyof typeof usual] ?? 1); return Number.isFinite(value) ? Math.min(most, Math.max(least, value)) : 1; };
  const one = <T extends string>(name: string, known: readonly string[], otherwise: string) => { const value = String(params[name] ?? (usual as Record<string, unknown>)[name] ?? otherwise); return (known.includes(value) ? value : otherwise) as T; };
  const tone = <T extends string | null>(name: "cloth" | "metal" | "horn_color" | "wing_color", otherwise: T) => { const value = String(params[name] ?? usual[name] ?? otherwise); return /^#[0-9a-f]{6}$/i.test(value) ? value : otherwise; };
  return {
    kind, coat: one("coat", SKINS, own.coat), pattern: one("pattern", PATTERNS, "plain"),
    bulk: much("bulk", 0.4, 2.5), head: much("head", 0.4, 2.5), legs: much("legs", 0.4, 2), arms: much("arms", 0.5, 2), neck: much("neck", 0.4, 2.5), tail: much("tail", 0, 2.5), hair: much("hair", 0, 3),
    horns: one("horns", HORNS, "none"), horn_size: much("horn_size", 0.3, 3), wings: one("wings", ["none", "skin", "feathers"], "none"), wing_size: much("wing_size", 0.4, 2.5), spikes: one("spikes", ["none", "spikes", "plates"], "none"),
    weapon: one("weapon", WEAPONS, "none"), weapon_size: much("weapon_size", 0.5, 2), shield: Boolean(params.shield ?? usual.shield ?? false), armor: Math.min(1, Math.max(0, Number(params.armor ?? usual.armor ?? 0) || 0)),
    rust: Math.min(1, Math.max(0, Number(params.rust ?? usual.rust ?? 0.5) || 0)),
    eyes: one("eyes", ["calm", "glow"], "calm"), cloth: tone("cloth", "#6e2a22"), metal: tone("metal", "#8f9297"), horn_color: tone("horn_color", null), wing_color: tone("wing_color", null),
  };
}

/** What the metal's surface takes for how rusty it is. */
const rusted = (rust: number) => -0.9 + 2 * rust;

/** One body with everything that its surface needs. */
export interface Planned { body: Body; coat: SkinKind; paint: ReturnType<typeof marked>; grain: number; slit: boolean; orbs: boolean; glows: boolean }

const light = (hex: string): V3 => { const { r, g, b } = new THREE.Color(hex); return [r, g, b]; };

/** The body that a recipe describes. */
export function planned(asset: Pick<AssetRecipe, "params" | "materials">): Planned {
  const look = lookOf(asset), own = kindOf(look.kind), { materials } = asset, surface = COATS[look.coat], of = own.plan as Record<string, number | undefined>, same = look.coat === own.coat;
  const body = light(materials.body), second = light(materials.trim), dark = light(materials.glass), times = (name: string, by: number, otherwise = 1) => (of[name] ?? otherwise) * by;
  const coloured: Coloured = {
    colors: { body, second, dark, claw: look.horn_color ? light(look.horn_color) : own.claw ?? [0.05, 0.04, 0.035], nose: own.nose ?? [dark[0] * 0.6, dark[1] * 0.6, dark[2] * 0.6], mouth: [0.17, 0.03, 0.025] },
    hair: look.coat === "fur" ? (of.hair ?? (own.form === "beast" ? 0.034 : 0.016)) * look.hair : 0, ...surface, ...(same ? { rough: of.rough ?? surface.rough, relief: of.relief ?? surface.relief, grain: of.grain ?? surface.grain } : {}), ...(look.coat === "metal" ? { relief: rusted(look.rust) } : {}), pattern: look.pattern, marks: 1,
  };
  const horns = { kind: look.horns, size: look.horn_size }, sail = own.sails ?? 0.5, wings = { kind: look.wings, size: look.wing_size, color: look.wing_color ? light(look.wing_color) : [body[0] * sail, body[1] * sail, body[2] * sail] as V3 }, ridge = look.spikes === "none" ? null : { kind: look.spikes, size: own.form === "biped" ? 0.9 : 1 };
  let made: Body;
  if (own.form === "beast") {
    const tailed = (own.plan.tail ?? tail(1)) as BeastPlan["tail"];
    made = beast({ trunk: 1, rise: 0.05, mane: 0.9, paws: 1, fores: true, ...own.plan, ...coloured, mass: times("mass", look.bulk), legs: times("legs", look.legs), head: times("head", look.head), neck: times("neck", look.neck), tail: { ...tailed, long: Math.max(0.12, tailed.long * look.tail) }, face: { ...HEADS[own.head ?? "wolf"], ...own.face }, horns, wings, ridge } as BeastPlan);
  } else if (own.form === "biped") {
    const tailed = (own.plan.tail ?? { long: look.tail > 1.01 ? 1 : 0, thick: 1 }) as BipedPlan["tail"], metal = light(look.metal);
    made = biped({
      fat: 0, shoulders: 1, hands: 1, feet: 1, hunch: 0, face: "brute", ears: 1, nose: 1, tusks: 0, made: "flesh", mane: 0.5, claws: 0, ...own.plan, ...coloured, mass: times("mass", look.bulk), head: times("head", look.head), arms: times("arms", look.arms), legs: times("legs", look.legs),
      tail: { ...tailed, long: tailed.long * look.tail }, horns, wings, ridge, weapon: look.weapon, reach: look.weapon_size, shield: look.shield, armour: look.armor, metal: own.plan.made === "plates" || own.plan.made === "machine" ? body : metal, cloth: light(look.cloth), rust: rusted(look.rust), light: light(materials.glow).map((v) => v * 2.4) as V3,
    } as BipedPlan);
  } else if (own.form === "bug") {
    made = bug({ legs: 8, broad: 1, long: 1, raised: 0.1, pincers: 0, fangs: 1, feelers: 0, eyes: 8, cased: false, ...own.plan, ...coloured, span: times("span", look.legs), stands: times("stands", look.legs ** 0.8), stout: times("stout", look.bulk ** 0.8), front: times("front", look.bulk ** 0.25), rear: times("rear", look.bulk ** 0.35), sting: times("sting", look.tail, 0), horn: look.horns === "none" ? 0 : look.horn_size, ridge } as BugPlan);
  } else if (own.form === "snake") {
    made = snake({ face: "snake", hood: 0, rattle: false, mane: 0, ...own.plan, ...coloured, mass: times("mass", look.bulk), long: times("long", Math.max(0.4, look.tail)), raised: times("raised", look.neck), head: times("head", look.head), horns, ridge } as SnakePlan);
  } else made = blob({ eyes: 2, mouth: true, holds: "bones", drips: 1, ...own.plan, ...coloured, flat: Math.min(1, Math.max(0, look.bulk - 1)) } as BlobPlan);
  const face = own.plan.face;
  return { body: made, coat: look.coat, paint: marked(coloured, made.head), grain: coloured.grain, slit: Boolean(own.slit), orbs: face === "skull" || face === "helm" || face === "bark", glows: look.eyes === "glow" };
}
