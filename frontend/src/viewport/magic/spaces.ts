import * as THREE from "three";
import { come, covers, fallen, RISES, spotIn, stands, turnOf, type Field } from "../../engine/fields";
import type { Happening } from "../../engine/fight";
import type { Foe } from "../../engine/foes";
import { chance, type SpellLook } from "../../engine/spells";
import { Arcs, crooked, fork, type Arc } from "./arcs";
import { chipSides, shardSides } from "./crystal";
import { Glass, type Piece } from "./glass";
import type { SpellLights, Stage } from "./magic";
import { TILE, type Motes } from "./motes";
import { tintOf, Vapour, type Hangs } from "./vapour";

const UP = new THREE.Vector3(0, 1, 0), EMBER = new THREE.Color(3.8, 1.15, 0.2), SMOKE = new THREE.Color(0.085, 0.075, 0.07), FLAME = new THREE.Color(3.4, 1.25, 0.30), COLD = new THREE.Color(0.42, 0.80, 1.0), BOLT = new THREE.Color(0.9, 1.1, 3.0), SPARK = new THREE.Color(1.6, 2.1, 5.0);
const roll = (low: number, high: number) => low + Math.random() * (high - low);
const over = (t: number) => { const s = Math.min(1, Math.max(0, t)) - 1; return 1 + 2.1 * s ** 3 + 1.1 * s * s; };
const CUTS = 3, MOST_ICE = 260;

/** A crystal that stands in a field of ice: when it comes, how large it is, and whether it has burst. */
export interface Stands { at: THREE.Vector3; turn: THREE.Quaternion; wide: number; long: number; seed: number; cut: number; comes: number }
/** A piece of it that flies off at the end. */
interface Chip { piece: Piece; speed: THREE.Vector3; axis: THREE.Vector3; turns: number; age: number; life: number; floor: number }
interface Shown { field: Field; vapour: Vapour; crystals: Stands[]; grown: number; due: number; burst: boolean }

/** Turns a crystal's point from straight up towards a way over the ground, by so many radians, and around itself. */
function leaning(way: THREE.Vector3, much: number, round: number): THREE.Quaternion {
  const axis = new THREE.Vector3(way.z, 0, -way.x);
  return (axis.lengthSq() > 1e-6 ? new THREE.Quaternion().setFromAxisAngle(axis.normalize(), much) : new THREE.Quaternion()).multiply(new THREE.Quaternion().setFromAxisAngle(UP, round));
}

/** Where the crystals of a field of ice stand. A wall, a ring and a dome are closed, and everything else is full of them. */
export function crystalsOf(field: Field, height: (x: number, z: number) => number, share = 1): Stands[] {
  const { shape: { long, wide, high, outline = "line" }, id } = field, all: Stands[] = [], of = (i: number, k: number) => chance(i + 1 + k * 31.7, id * 1.7 + k * 5.3 + 2.1);
  const put = (x: number, z: number, lean: THREE.Vector3, much: number, tall: number, thick: number, i: number, lift = 0) => {
    // A crystal reaches from a quarter of its length below its middle to seven tenths above it. Its foot is in the ground.
    const long = tall / 0.76;
    all.push({ at: new THREE.Vector3(x, height(x, z) + lift + long * (lift ? 0.2 : 0.06), z), turn: leaning(lean, much, of(i, 9) * 6.28), wide: thick, long, seed: of(i, 8), cut: Math.floor(of(i, 7) * CUTS), comes: turnOf(field, x, z) });
  };
  if (outline === "dome") {
    // Blades that lie over each other like scales, from the ground to the top.
    const radius = long / 2, rows = Math.max(3, Math.min(6, Math.round(radius * 0.55 + high * 0.25))), blade = Math.hypot(radius, high) / rows * 1.5;
    for (let row = 0, i = 0; row < rows; row++) {
      const up = (row + 0.05) / rows * Math.PI / 2, r = Math.cos(up) * radius, y = Math.sin(up) * high, thick = blade * 2.3, many = Math.max(3, Math.min(34, Math.round(r * 6.283 / (thick * 0.155))));
      for (let k = 0; k < many; k++, i++) {
        const turn = (k + (row % 2) * 0.5 + (of(i, 1) - 0.5) * 0.35) / many * 6.283, x = field.x + Math.cos(turn) * r, z = field.z + Math.sin(turn) * r, slope = Math.atan2(Math.cos(up) * high, Math.sin(up) * radius + 1e-3);
        // Its point follows the curve of the dome, and sticks out of it a little.
        put(x, z, new THREE.Vector3(-Math.cos(turn), 0, -Math.sin(turn)), Math.PI / 2 - slope - 0.16 - of(i, 2) * 0.14, blade * (0.85 + 0.4 * of(i, 3)), thick * (0.8 + 0.4 * of(i, 4)), i, y);
        all[all.length - 1].comes = (row + of(i, 5) * 0.7) / (rows + 0.7);
      }
    }
    return all.slice(0, MOST_ICE);
  }
  const closed = outline === "wall" || outline === "ring", run = outline === "ring" ? (long - wide) * Math.PI : long;
  if (closed) {
    // A row of thick blades shoulder to shoulder, and small ones at their feet on both sides.
    const many = Math.max(5, Math.min(110, Math.round(run / Math.max(0.40, high * 0.115)))), each = run / many;
    for (let i = 0; i < many; i++) {
      const t = (i + 0.5 + (of(i, 1) - 0.5) * 0.3) / many, { x, z, way } = spotIn(field, t, (of(i, 2) - 0.5) * 0.5), tall = high * (0.78 + 0.36 * of(i, 3));
      put(x, z, new THREE.Vector3(way.x, 0, way.z), (of(i, 4) - 0.5) * 0.30, tall, Math.max(each * 1.9 / 0.15, tall * 1.5) * (0.85 + 0.35 * of(i, 5)), i);
    }
    const feet = Math.round(many * 1.1 * (0.4 + 0.6 * share));
    for (let i = 0; i < feet; i++) {
      const k = i + 500, side = i % 2 ? 1 : -1, { x, z, way } = spotIn(field, (i + of(k, 1)) / feet, side * (0.75 + 0.5 * of(k, 2))), tall = high * (0.16 + 0.30 * of(k, 3) ** 2);
      put(x, z, new THREE.Vector3(-way.z * side, 0, way.x * side), 0.25 + 0.5 * of(k, 4), tall, tall * (1.1 + 0.6 * of(k, 5)), k);
    }
    return all.slice(0, MOST_ICE);
  }
  if (outline === "path") {
    // On both sides of every step, with the middle left free. Chance goes by the place, so what stands stays as it is while the path goes on.
    const { trail = [] } = field, every = Math.max(1, Math.ceil(trail.length * 4 / MOST_ICE));
    let behind = 0;
    for (let i = trail.length - 1; i > 0; i--) {
      const a = trail[i - 1], b = trail[i], far = Math.hypot(b.x - a.x, b.z - a.z) || 1e-6, way = { x: (b.x - a.x) / far, z: (b.z - a.z) / far }, own = a.x * 7.31 + a.z * 3.17;
      for (let k = 0; k < 4 && i % every === 0; k++) {
        const roll = (n: number) => chance(own + k * 3.1, n + 0.5), side = k % 2 ? 1 : -1, across = side * wide / 2 * (0.50 + 0.52 * roll(1)), x = a.x + way.x * far * roll(2) - way.z * across, z = a.z + way.z * far * roll(2) + way.x * across, tall = high * (k < 2 ? 0.34 + 0.62 * roll(3) ** 1.4 : 0.14 + 0.24 * roll(3));
        put(x, z, new THREE.Vector3(-way.z * side, 0, way.x * side), 0.10 + 0.45 * roll(4), tall, tall * (1.15 + 0.6 * roll(5)), Math.floor(roll(6) * 999));
        // How many metres ago somebody was here.
        all[all.length - 1].comes = behind + far * (1 - roll(2));
      }
      behind += far;
    }
    return all;
  }
  // Sharp crystals all over it that lean away from whoever cast it, and the closer to its edge the smaller.
  const size = covers(field), many = Math.round(Math.min(MOST_ICE * 0.8, Math.max(8, size * 1.15)) * (0.45 + 0.55 * share)), grand = Math.max(1, (size / many) ** 0.5 / 1.3);
  for (let i = 0; i < many; i++) {
    const t = outline === "cone" ? Math.sqrt((i + of(i, 1)) / many) : (i + of(i, 1)) / many, side = (of(i, 2) * 2 - 1) * 0.96;
    const { x, z, way } = spotIn(field, t, side), inner = 1 - 0.45 * Math.abs(side) ** 2, tall = Math.min(high, high * inner * (0.30 + 0.75 * of(i, 3) ** 1.3) * (outline === "cone" ? 0.40 + 0.85 * t : 1));
    const lean = new THREE.Vector3(way.x - way.z * side * 0.8, 0, way.z + way.x * side * 0.8);
    put(x, z, lean, 0.12 + 0.5 * of(i, 4), tall, tall * (1.05 + 0.6 * of(i, 5)) * Math.min(1.8, grand), i);
  }
  return all;
}

/** What of a stage such fields need, so that one can also be shown while it's set up. */
export type SpaceStage = Pick<Stage, "group" | "around" | "pictured" | "share" | "height" | "dye" | "shake" | "wear"> & { motes: Pick<Motes, "put">; lights: Pick<SpellLights, "set"> };


/** Fields of ice, fire, lightning and mist, in every outline. Dark glass has a class of its own. */
export class Spaces {
  private shown = new Map<number, Shown>();
  /** What hung over a field that is gone, kept for the next one, so it needn't be built again. */
  private idle = new Map<Hangs, Vapour[]>();
  private glass: Glass[] | null = null;
  private splinters: Glass | null = null;
  private chips: Chip[] = [];
  private arcs: Arcs | null = null;

  constructor(private stage: SpaceStage) {}

  get busy() { return this.shown.size > 0 || this.chips.length > 0 || Boolean(this.arcs?.busy); }

  happen(event: Happening) {
    if (event.what === "zaps") this.zap(event.field, event.foe);
    if ((event.what !== "opens" && event.what !== "closes") || !event.field.of || event.field.of === "dark") return;
    const { x, z, of, shape } = event.field;
    this.stage.shake(of === "mist" ? 0 : event.what === "opens" ? 0.28 : of === "ice" ? 0.24 : 0.05, new THREE.Vector3(x, this.stage.height(x, z) + 1, z));
    if (event.what === "closes" && of === "ice") this.shatter(event.field, shape.high);
  }

  private take(hangs: Hangs): Vapour {
    const { around, pictured, share, group } = this.stage, known = this.idle.get(hangs)?.pop();
    const one = known ?? new Vapour(hangs, around, pictured, Math.round((hangs === "fire" ? 16 : 10) + (hangs === "fire" ? 38 : hangs === "ice" ? 8 : 22) * share), (this.shown.size * 0.37 + 0.13) % 1);
    if (!known) group.add(one);
    return one;
  }

  update(delta: number, fields: readonly Field[], eye: THREE.Vector3, whose: "friend" | "enemy" = "friend") {
    const { height } = this.stage, mine = fields.filter(({ of }) => of && of !== "dark" && of !== "ghost" && of !== "thing" && of !== "stone");
    for (const [id, { field, vapour }] of this.shown) if (!mine.includes(field)) {
      vapour.visible = false;
      this.idle.set(field.of as Hangs, [...(this.idle.get(field.of as Hangs) ?? []), vapour]);
      this.shown.delete(id);
    }
    const pieces: Piece[][] = Array.from({ length: CUTS }, () => []);
    for (const field of mine) {
      this.stage.wear({ element: field.of as Hangs, look: field.look });
      if (field.age <= RISES * 0.5) { this.gathers(field, delta); continue; }
      let one = this.shown.get(field.id);
      if (!one) this.shown.set(field.id, one = { field, vapour: this.take(field.of as Hangs), crystals: [], grown: -1, due: 0, burst: false });
      one.vapour.show(field, height, eye, this.stage.dye, whose);
      if (field.of === "ice") this.freeze(one, pieces);
      if (delta > 0) this.live(one, delta, eye);
    }
    if (pieces.some((each) => each.length) || this.glass) {
      this.glass ??= this.cut();
      this.glass.forEach((glass, i) => glass.show(pieces[i]));
    }
    this.fly(delta);
    this.arcs?.update();
  }

  private cut(): Glass[] {
    const { around, pictured, group } = this.stage, made = Array.from({ length: CUTS }, (_, k) => new Glass(shardSides(k * 5 + 2), MOST_ICE, around, pictured));
    group.add(...made);
    return made;
  }

  /** Before it comes, its own element is drawn together at the feet of whoever cast it. */
  private gathers({ x, z, of, look }: Field, delta: number) {
    const { motes, height } = this.stage;
    for (let i = 0; i < 60 * delta; i++) {
      const turn = roll(0, 6.28), far = roll(0.7, 1.9), at = new THREE.Vector3(x + Math.cos(turn) * far, height(x, z) + roll(0.05, 0.4), z + Math.sin(turn) * far), speed = new THREE.Vector3(-Math.cos(turn) * far * 2.6, roll(0.1, 0.8), -Math.sin(turn) * far * 2.6);
      motes.put(of === "mist" ? { at, speed, size: 0.4, grows: 0.9, life: roll(0.4, 0.8), colour: this.pale(look), thick: 0.2, drag: 1.5, turns: roll(-1, 1), fadeIn: 0.2 }
        : { at, speed, size: roll(0.02, 0.05), life: roll(0.25, 0.5), colour: (of === "fire" ? EMBER : of === "ice" ? COLD.clone().multiplyScalar(3) : SPARK).clone(), shines: 1, tile: TILE.glow, streak: 0.03 });
    }
  }
  private pale(look?: SpellLook) {
    const tint = tintOf(look);
    const { skyLight: { value: s }, sunLight: { value: l } } = this.stage.around; return new THREE.Color(s.r * 0.8 + l.r * 0.05, s.g * 0.8 + l.g * 0.05, s.b * 0.8 + l.b * 0.05).multiply(tint);
  }

  private freeze(one: Shown, pieces: Piece[][]) {
    const { field, crystals } = one, { trail } = field, mark = trail ? Math.round(covers(field) * 2) : 1;
    // On a path they grow where the player has just been.
    if (one.grown !== mark) { one.grown = mark; one.crystals = crystalsOf(field, this.stage.height, this.stage.share); }
    if (one.burst || fallen(field) > 0) return;
    const now = come(field), since = field.age - RISES;
    for (const { at, turn, wide, long, seed, cut, comes } of one.crystals.length ? one.crystals : crystals) {
      const t = trail ? Math.min(1, comes * 0.8, since * 2) : Math.min(1, Math.max(0, (now - comes) * 5)), grown = over(t);
      if (t <= 0) continue;
      pieces[cut].push({ at: at.clone().addScaledVector(UP, -long * 0.5 * (1 - grown)), turn, wide: wide * (0.4 + 0.6 * grown), long: long * grown, seed, there: 1, glow: 0.13 + 0.7 * (1 - t), frost: 0.16 + 0.2 * seed, dye: this.stage.dye });
    }
  }

  /** All of it bursts at once: splinters, and frost in the air. */
  private shatter(field: Field, high: number) {
    const one = this.shown.get(field.id), { motes, height, share, around, pictured, group } = this.stage;
    if (!one || one.burst) return;
    one.burst = true;
    if (!this.splinters) group.add(this.splinters = new Glass(chipSides(4), Math.round(160 + 340 * share), around, pictured));
    const each = Math.max(1, Math.round((90 + 260 * share) / Math.max(1, one.crystals.length)));
    for (const { at, turn, long, wide } of one.crystals) for (let i = 0; i < each; i++) {
      const on = new THREE.Vector3(0, roll(-0.2, 0.75) * long, 0).applyQuaternion(turn).add(at), big = Math.min(1.1, Math.max(0.12, wide * 0.16 * roll(0.5, 1.3)));
      const piece: Piece = { at: on, turn: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3().randomDirection(), roll(0, 6)), wide: big * roll(0.5, 1), long: big, seed: Math.random(), there: 1, glow: 0.2, frost: 0.3, dye: this.stage.dye };
      this.chips.push({ piece, speed: new THREE.Vector3(roll(-1.8, 1.8), roll(0.2, 2.6), roll(-1.8, 1.8)), axis: new THREE.Vector3().randomDirection(), turns: roll(2, 9), age: 0, life: roll(1.1, 2.6), floor: height(on.x, on.z) + big * 0.12 });
      if (Math.random() < 0.6) motes.put({ at: on.clone(), speed: new THREE.Vector3(roll(-2, 2), roll(0, 2.5), roll(-2, 2)), size: roll(0.02, 0.06), life: roll(0.5, 1.4), colour: COLD.clone().multiplyScalar(roll(0.8, 2)), shines: 0.8, tile: TILE.glint, drag: 1, lift: -6, turns: roll(-6, 6), floor: height(on.x, on.z) });
    }
    for (let i = 0; i < 26; i++) { const { x, z } = spotIn(field, Math.random(), roll(-1, 1)); motes.put({ at: new THREE.Vector3(x, height(x, z) + roll(0, high * 0.5), z), speed: new THREE.Vector3(roll(-1, 1), roll(0.1, 0.8), roll(-1, 1)), size: roll(0.8, 1.6), grows: 1.2, life: roll(1, 2.2), colour: new THREE.Color(0.66, 0.84, 1), thick: 0.16, drag: 1.2, turns: roll(-0.6, 0.6), fadeIn: 0.1 }); }
  }

  private fly(delta: number) {
    if (!this.splinters) return;
    this.chips = this.chips.filter((chip) => (chip.age += delta) < chip.life);
    for (const { piece, speed, axis, turns, age, life, floor } of this.chips) {
      if (piece.at.y > floor || speed.y > 0) {
        speed.y -= 9.8 * delta;
        piece.at.addScaledVector(speed, delta);
        piece.turn.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, turns * delta));
        if (piece.at.y < floor) { piece.at.y = floor; speed.set(speed.x * 0.3, Math.abs(speed.y) > 1.5 ? -speed.y * 0.25 : 0, speed.z * 0.3); }
      }
      piece.there = Math.min(1, (life - age) * 2.5);
    }
    this.splinters.show(this.chips.map(({ piece }) => piece));
  }

  private strike(arcs: readonly Arc[]) {
    const { around, pictured, group, dye } = this.stage;
    if (!this.arcs) group.add(this.arcs = new Arcs(2600, around, pictured));
    this.arcs.strike(arcs, 0, dye);
  }

  /** A bolt out of the field into somebody. */
  private zap(field: Field, { x, y, z, tall }: Foe) {
    const { height } = this.stage, from = spotIn(field, Math.random(), roll(-1, 1)), start = new THREE.Vector3(from.x, height(from.x, from.z) + field.shape.high * roll(0.7, 1.1), from.z), to = new THREE.Vector3(x, y + tall * roll(0.35, 0.8), z);
    this.strike(fork(start, to, 0.035, 4, 5));
    for (let i = 0; i < 14; i++) this.stage.motes.put({ at: to.clone(), speed: new THREE.Vector3().randomDirection().multiplyScalar(roll(1, 5)), size: roll(0.015, 0.04), life: roll(0.2, 0.6), colour: SPARK.clone(), shines: 1, tile: TILE.glow, streak: 0.04, lift: -6, drag: 1 });
  }

  /** A place on the outside of a field: over its ground, or on the curve of a dome. `up` is how high, from 0 to 1. Null where it hasn't come yet. */
  private onIt(field: Field, t: number, up: number): THREE.Vector3 | null {
    const { shape: { high, outline, long } } = field, at = t - Math.floor(t), { height } = this.stage;
    if (outline === "dome") {
      const turn = at * 6.283, rise = up * Math.PI / 2, r = Math.cos(rise) * long / 2, x = field.x + Math.cos(turn) * r, z = field.z + Math.sin(turn) * r;
      return up <= come(field) ? new THREE.Vector3(x, height(x, z) + Math.sin(rise) * high, z) : null;
    }
    const { x, z } = spotIn(field, outline === "cone" ? Math.sqrt(at) : at, roll(-0.9, 0.9));
    return turnOf(field, x, z) <= come(field) ? new THREE.Vector3(x, height(x, z) + high * (0.05 + 0.95 * up), z) : null;
  }

  /** What a field does while it's there: sparks, embers and smoke, and its light on whatever is near the eye. */
  private live(one: Shown, delta: number, eye: THREE.Vector3) {
    const { field } = one, { of, shape: { high, outline }, shape } = field, { motes, height, lights, share, around } = this.stage, now = come(field), size = covers(field), here = stands(field) ? 1 - fallen(field) : fallen(field) > 0 ? 0 : 1;
    const spot = (edges = false) => {
      const t = Math.random() * (outline === "ring" || outline === "wall" ? 1 : now), { x, z } = spotIn(field, outline === "cone" ? Math.sqrt(t) : t, edges ? (Math.random() < 0.5 ? -1 : 1) * roll(0.8, 1.05) : roll(-1, 1));
      return turnOf(field, x, z) <= now ? new THREE.Vector3(x, height(x, z), z) : null;
    };
    // The place in it that is nearest to the eye gives its light.
    let near: THREE.Vector3 | null = null, away = Infinity;
    for (let i = 0; i < 9; i++) { const { x, z } = spotIn(field, (i + 0.5) / 9, 0), d = Math.hypot(x - eye.x, z - eye.z); if (d < away && turnOf(field, x, z) <= now) { away = d; near = new THREE.Vector3(x, height(x, z) + high * 0.45, z); } }
    if (of === "fire" && here) {
      if (near) lights.set(1, near, FLAME, 0.8 * (0.85 + 0.25 * Math.sin(around.time.value * 11) * Math.sin(around.time.value * 7.3)));
      const many = Math.min(90, 10 + size * 1.2) * (0.3 + 0.7 * share);
      for (let i = 0; i < many * delta; i++) {
        const at = spot();
        if (!at) continue;
        at.y += roll(0.1, 0.8) * high;
        motes.put({ at, speed: new THREE.Vector3(roll(-0.5, 0.5), roll(1.4, 3.6), roll(-0.5, 0.5)), size: roll(0.012, 0.035), life: roll(0.8, 2.2), colour: EMBER.clone(), shines: 1, tile: TILE.glow, drag: 0.5, lift: 0.8 });
      }
      for (let i = 0; i < Math.min(16, 3 + size * 0.14) * delta * (0.4 + 0.6 * share); i++) {
        const at = spot();
        if (at) { at.y += high * roll(0.9, 1.25); motes.put({ at, speed: new THREE.Vector3(roll(-0.3, 0.3), roll(1.2, 2.2), roll(-0.3, 0.3)), size: roll(0.5, 1.0), grows: roll(0.8, 1.5), life: roll(1.4, 2.8), colour: SMOKE, thick: 0.26, drag: 0.5, lift: 0.6, turns: roll(-0.7, 0.7), fadeIn: 0.35 }); }
      }
    } else if (of === "lightning" && here) {
      // It stands like a curtain: bolts run down to the ground, arcs leap from one place to the next at any height, and small ones crawl over the ground.
      for (one.due -= delta; one.due <= 0; one.due += 1 / Math.min(130, 55 + size * 1.3) / (0.45 + 0.55 * share)) {
        const t = Math.random(), [a, b] = [this.onIt(field, t, Math.random()), this.onIt(field, t + roll(-1, 1) * 2.4 / Math.max(4, outline === "ring" || outline === "dome" ? shape.long * 3 : shape.long), Math.random())];
        if (!a || !b) continue;
        const kind = Math.random(), foot = new THREE.Vector3(a.x + roll(-0.4, 0.4), 0, a.z + roll(-0.4, 0.4));
        foot.y = height(foot.x, foot.z) + 0.03;
        if (kind < 0.20) this.strike(fork(this.onIt(field, t, 1) ?? a, foot, 0.022, 3, 5).map((arc) => ({ ...arc, quick: 1 })));
        else if (kind < 0.72) this.strike([{ points: crooked(a, b, 0.24, 4), wide: roll(0.007, 0.018), power: roll(0.5, 0.95), quick: 1, from: 0, to: 1 }]);
        else this.strike([{ points: crooked(foot, new THREE.Vector3(b.x, height(b.x, b.z) + 0.05, b.z), 0.3, 4), wide: roll(0.005, 0.012), power: roll(0.4, 0.8), quick: 1, from: 0, to: 1 }]);
        if (kind < 0.3) for (let i = 0; i < 3; i++) motes.put({ at: foot.clone(), speed: new THREE.Vector3(roll(-2, 2), roll(0.5, 3.4), roll(-2, 2)), size: roll(0.012, 0.03), life: roll(0.2, 0.6), colour: SPARK.clone(), shines: 1, tile: TILE.glow, streak: 0.035, lift: -7, floor: foot.y });
      }
      if (near) lights.set(1, near, BOLT, 0.35 + 0.9 * Math.max(0, Math.sin(around.time.value * 37) * Math.sin(around.time.value * 23.1)) ** 2);
    } else if (of === "ice" && here) {
      for (let i = 0; i < Math.min(30, 6 + size * 0.3) * delta * (0.4 + 0.6 * share); i++) {
        const at = spot();
        if (at) motes.put({ at: at.setY(at.y + roll(0, 1) * high), speed: new THREE.Vector3(roll(-0.2, 0.2), roll(-0.35, 0.05), roll(-0.2, 0.2)), size: roll(0.014, 0.04), life: roll(1, 2.6), colour: COLD.clone().multiplyScalar(roll(0.7, 1.6)), shines: 0.8, tile: Math.random() < 0.5 ? TILE.flake : TILE.glint, drag: 0.5, turns: roll(-2, 2), fadeIn: 0.3 });
      }
    }
  }

  dispose() {
    for (const { vapour } of this.shown.values()) vapour.dispose();
    for (const all of this.idle.values()) for (const one of all) one.dispose();
    for (const glass of this.glass ?? []) glass.dispose();
    this.splinters?.dispose();
    this.arcs?.dispose();
  }
}
