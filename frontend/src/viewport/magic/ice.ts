import * as THREE from "three";
import { TIMING, type Bolt, type Spell } from "../../engine/spells";
import { freezes, type Cast, type Happening } from "../../engine/fight";
import type { Foe } from "../../engine/foes";
import { chipSides, shardSides } from "./crystal";
import { Glass, type Piece } from "./glass";
import type { Stage } from "./magic";
import { TILE } from "./motes";

const COLD = new THREE.Color(0.42, 0.80, 1.0), MIST = new THREE.Color(0.66, 0.84, 1.0), UP = new THREE.Vector3(0, 1, 0);
/** The breath of new ice lets the light through, so it stands out brighter than what is behind it. */
const BREATH = MIST.clone().multiplyScalar(1.45);
/** The mist of a whole freeze would cover everything in white, so it is bluer and darker than a breath. */
const COLD_AIR = new THREE.Color(0.50, 0.68, 0.86);
const CUTS = 4;

/** Something frozen that stands or sticks for a while. */
interface Held { piece: Piece; cut: number; cast: Cast; until: number; age: number; grows: number; wide: number; long: number; on: { foe: Foe; bone: THREE.Object3D; at: THREE.Vector3; turn: THREE.Quaternion } | null; spike: boolean }
/** A small piece that flies off. */
interface Chip { piece: Piece; speed: THREE.Vector3; axis: THREE.Vector3; turns: number; age: number; life: number; floor: number; size: number }

const roll = (low: number, high: number) => low + Math.random() * (high - low);
const around = (radius: number, out = new THREE.Vector3()) => out.set(roll(-1, 1), roll(-1, 1), roll(-1, 1)).normalize().multiplyScalar(radius * Math.cbrt(Math.random()));
const over = (t: number) => { const s = Math.min(1, Math.max(0, t)) - 1; return 1 + 2.4 * s ** 3 + 1.4 * s * s; };
const spun = new THREE.Quaternion();

/** How ice looks: shards that grow out of cold air, fly, bite, and burst into splinters, frost and mist. */
export class Ice {
  private glass: Glass[];
  private chips: Glass;
  private flying = new Map<Bolt, { piece: Piece; cut: number; wide: number; long: number; roll: number; run: number; drips: number }>();
  private held: Held[] = [];
  private loose: Chip[] = [];
  private forming = 0;
  /** How brightly the last landings light up what is around them, and where. */
  private flash = { power: 0, at: new THREE.Vector3() };
  private near = { power: 0, at: new THREE.Vector3() };
  /** The spell that was cast last. Its light is the one that is seen. */
  private last: Spell | null = null;

  constructor(private stage: Stage) {
    const { around: light, pictured, share } = stage, most = Math.round(40 + 60 * share);
    this.glass = Array.from({ length: CUTS }, (_, k) => new Glass(shardSides(k * 5 + 2), most, light, pictured));
    this.chips = new Glass(chipSides(4), Math.round(120 + 380 * share), light, pictured);
    stage.group.add(...this.glass, this.chips);
  }

  get busy() { return this.flying.size + this.held.length + this.loose.length > 0; }

  happen(event: Happening) {
    if (event.what === "cast") this.last = event.cast.spell;
    if (event.what === "forms") this.form(event.cast, event.bolt);
    else if (event.what === "leaves") this.leave(event.bolt);
    else if (event.what === "lands") this.land(event.cast, event.bolt);
    else if (event.what === "end") this.end(event.cast);
    else if (event.what === "thaws") { for (const item of this.held) if (item.spike || item.on?.foe === event.foe) item.until = item.age + roll(0, 0.32); }
    else if (event.what === "falls") { for (const item of this.held) if (item.on?.foe === event.foe) item.until = item.age; }
  }

  private piece(at: THREE.Vector3): Piece {
    return { at: at.clone(), turn: new THREE.Quaternion(), wide: 0, long: 0, seed: Math.random(), there: 1, glow: 0, frost: 0, dye: this.stage.dye };
  }

  private form(cast: Cast, bolt: Bolt) {
    const { motes } = this.stage, at = new THREE.Vector3(...bolt.at), big = (0.86 + bolt.seed * 0.34) * (cast.spell.look?.size ?? 1);
    this.flying.set(bolt, { piece: this.piece(at), cut: bolt.index % CUTS, wide: big * 0.92, long: big, roll: bolt.seed * 6.28, run: 0, drips: 0 });
    // Cold air is drawn together where the ice will be.
    for (let i = 0; i < 5; i++) {
      const off = around(0.55);
      motes.put({ at: at.clone().add(off), speed: off.multiplyScalar(-2.6), size: roll(0.35, 0.6), grows: 0.5, life: roll(0.4, 0.75), colour: BREATH, thick: 0.15, fadeIn: 0.4, drag: 1.5, turns: roll(-2, 2) });
    }
    for (let i = 0; i < 4; i++) {
      const off = around(0.8);
      motes.put({ at: at.clone().add(off), speed: off.multiplyScalar(-3.4), size: roll(0.02, 0.05), life: roll(0.22, 0.4), colour: COLD.clone().multiplyScalar(3.2), shines: 1, tile: TILE.glow, streak: 0.03 });
    }
    motes.put({ at: at.clone(), size: 0.5, life: 0.26, colour: COLD.clone().multiplyScalar(1.6), shines: 1, tile: TILE.glint, turns: 1.4, fadeIn: 0.3 });
  }

  private leave(bolt: Bolt) {
    const { motes } = this.stage, at = new THREE.Vector3(...bolt.at), way = new THREE.Vector3(...bolt.way);
    for (let i = 0; i < 3; i++) motes.put({ at: at.clone().add(around(0.1)), speed: way.clone().multiplyScalar(-roll(0.6, 1.8)).add(around(0.5)), size: 0.18, grows: 0.7, life: roll(0.4, 0.7), colour: BREATH, thick: 0.20, drag: 2.5, turns: roll(-1, 1) });
  }

  /** Splinters fly from a place, mostly along a way. */
  private burst(at: THREE.Vector3, way: THREE.Vector3, count: number, size: number, speed: number) {
    const floor = this.stage.height(at.x, at.z), many = Math.max(1, Math.round(count * (0.35 + 0.65 * this.stage.share)));
    for (let i = 0; i < many; i++) {
      const piece = this.piece(at.clone().add(around(0.12))), big = size * roll(0.35, 1) ** 1.6;
      piece.wide = big * roll(0.22, 0.75); piece.long = big; piece.glow = 0.25;
      piece.turn.setFromAxisAngle(around(1).normalize(), roll(0, 6.28));
      this.loose.push({ piece, speed: way.clone().multiplyScalar(speed * roll(0.2, 0.9)).add(around(speed * 0.75)).add(UP.clone().multiplyScalar(roll(0.4, 2.4))), axis: around(1).normalize(), turns: roll(4, 18), age: 0, life: roll(0.9, 2.3), floor: floor + big * 0.12, size: big });
    }
    for (let i = 0; i < many * 0.8; i++) {
      this.stage.motes.put({ at: at.clone(), speed: way.clone().multiplyScalar(speed * roll(0.3, 1.3)).add(around(speed)), size: roll(0.012, 0.035), life: roll(0.25, 0.7), colour: COLD.clone().multiplyScalar(roll(1.2, 4)), shines: 1, tile: TILE.glow, drag: 2.4, lift: -7, streak: 0.028, floor });
    }
  }

  private land(cast: Cast, bolt: Bolt) {
    const shown = this.flying.get(bolt), { motes, marks, bodies } = this.stage, at = new THREE.Vector3(...bolt.at), way = new THREE.Vector3(...bolt.way), back = way.clone().negate();
    this.flying.delete(bolt);
    this.stage.trails.end(bolt);
    if (!shown) return;
    const { piece, cut, wide, long } = shown, last = bolt.index % 3 === 2;
    this.flash.at.copy(at).addScaledVector(back, 0.35);
    this.flash.power = Math.min(0.8, this.flash.power + 0.35);
    this.stage.shake(0.10, at);
    // Most of them stick; every third one breaks on the spot.
    if (!last) {
      const bone = cast.target && bodies.boneAt(cast.target, at), item: Held = { piece, cut, cast, until: Infinity, age: 0, grows: 0, wide, long, on: null, spike: false };
      piece.at.addScaledVector(back, long * (0.10 + bolt.seed * 0.16));
      piece.glow = 1.4;
      if (bone && cast.target) {
        bone.updateWorldMatrix(true, false);
        const inside = bone.matrixWorld.clone().invert();
        item.on = { foe: cast.target, bone, at: piece.at.clone().applyMatrix4(inside), turn: new THREE.Quaternion().setFromRotationMatrix(inside).multiply(piece.turn) };
      }
      this.held.push(item);
    }
    this.burst(at, back, last ? 16 : 8, (last ? 0.26 : 0.15) * (cast.spell.look?.size ?? 1) ** 0.7, last ? 5.5 : 4.4);
    motes.put({ at: at.clone().addScaledVector(back, 0.1), size: 1.5, life: 0.13, colour: new THREE.Color(1.5, 2.6, 3.6), shines: 1, tile: TILE.glint, fadeIn: 0.05, grows: 3 });
    motes.put({ at: at.clone().addScaledVector(back, 0.1), size: 0.9, life: 0.10, colour: new THREE.Color(1.3, 2.4, 3.2), shines: 1, tile: TILE.glow, fadeIn: 0.05, grows: 5 });
    for (let i = 0; i < 4; i++) motes.put({ at: at.clone().add(around(0.15)), speed: back.clone().multiplyScalar(roll(0.6, 2.4)).add(around(1.3)), size: roll(0.2, 0.35), grows: roll(1.1, 2.0), life: roll(0.5, 1.1), colour: MIST, thick: 0.24, drag: 3.4, turns: roll(-1.2, 1.2) });
    if (!cast.target) marks?.leave({ at: new THREE.Vector3(at.x, this.stage.height(at.x, at.z), at.z), reach: roll(0.6, 1.0), high: 0.6, spreads: 0.35, stays: 3.4, goes: 2.6 });
  }

  /** All that stuck bursts at once, ice breaks out of the ground, and the cold runs outwards. */
  private end(cast: Cast) {
    const { motes, marks, share, height } = this.stage, [x, , z] = cast.goal, ground = height(x, z), foe = cast.target, wide = foe ? foe.wide * 0.42 : 1.1, tall = foe ? foe.tall : 1.2, big = Math.min(1, 0.35 + cast.spell.count / 24);
    const middle = new THREE.Vector3(x, ground + tall * 0.45, z), stays = foe && freezes(foe) && foe.health ? Infinity : 1.7;
    for (const item of this.held) if (item.cast === cast && !item.spike) item.until = item.age + roll(0, 0.10);
    // Larger shards leave larger spikes, but not as much larger.
    const tower = (cast.spell.look?.size ?? 1) ** 0.6, spikes = Math.round((9 + 13 * big) * (0.6 + 0.4 * share)), first = roll(0, 6.28);
    for (let i = 0; i < spikes; i++) {
      const ring = i % 3, turn = first + i / spikes * Math.PI * 2 * 3 + roll(-0.2, 0.2), far = wide * (0.62 + ring * 0.30) + roll(-0.08, 0.12), sx = x + Math.cos(turn) * far, sz = z + Math.sin(turn) * far;
      const piece = this.piece(new THREE.Vector3(sx, height(sx, sz), sz)), lean = 0.22 + ring * 0.24 + roll(-0.1, 0.12), long = (ring === 0 ? roll(1.7, 2.7) : ring === 1 ? roll(1.2, 2.0) : roll(0.6, 1.2)) * (0.6 + 0.4 * big) * tower;
      piece.turn.setFromUnitVectors(UP, new THREE.Vector3(Math.cos(turn) * lean, 1, Math.sin(turn) * lean).normalize()).multiply(spun.setFromAxisAngle(UP, roll(0, 6.28)));
      piece.glow = 1.6; piece.frost = roll(0.1, 0.45);
      this.held.push({ piece, cut: i % CUTS, cast, until: stays + roll(0, 0.35), age: -ring * 0.045 - roll(0, 0.04), grows: 0.17, wide: long * roll(0.8, 1.25), long, on: null, spike: true });
    }
    marks?.leave({ at: new THREE.Vector3(x, ground, z), reach: 2.2 + 2.3 * big, high: 1.1, spreads: 0.7, stays: 4.5, goes: 3.5 });
    this.flash.at.copy(middle);
    this.flash.power = 1.1;
    this.stage.shake(0.55 * big, middle);
    this.burst(middle, UP, 60 * big, 0.30, 6.5);
    motes.put({ at: middle.clone(), size: 3.2, life: 0.18, colour: new THREE.Color(1.6, 2.9, 4.2), shines: 1, tile: TILE.glint, fadeIn: 0.05, grows: 9 });
    motes.put({ at: middle.clone(), size: 2.4, life: 0.22, colour: new THREE.Color(0.7, 1.5, 2.3), shines: 1, tile: TILE.glow, fadeIn: 0.05, grows: 14 });
    const many = Math.round(40 * big * (0.4 + 0.6 * share));
    for (let i = 0; i < many; i++) {
      // A wave of cold runs over the ground, and stays there as mist.
      const turn = i / many * Math.PI * 2 + roll(-0.1, 0.1), fast = roll(4.5, 8), at = new THREE.Vector3(x + Math.cos(turn) * wide * 0.6, ground + roll(0.1, 0.35), z + Math.sin(turn) * wide * 0.6);
      motes.put({ at, speed: new THREE.Vector3(Math.cos(turn) * fast, roll(-0.1, 0.35), Math.sin(turn) * fast), size: roll(0.5, 0.8), grows: roll(1.6, 2.6), life: roll(1.6, 3.6), colour: COLD_AIR, thick: 0.30, drag: 2.7, turns: roll(-0.7, 0.7), fadeIn: 0.05 });
    }
    for (let i = 0; i < many * 0.6; i++) motes.put({ at: middle.clone().add(around(tall * 0.4)), speed: around(2.6).add(new THREE.Vector3(0, 1.2, 0)), size: roll(0.5, 0.9), grows: roll(1.6, 2.6), life: roll(0.7, 1.7), colour: COLD_AIR, thick: 0.20, drag: 2.8, turns: roll(-1, 1), fadeIn: 0.05 });
    for (let i = 0; i < many * 1.5; i++) motes.put({ at: middle.clone().add(around(1.2)), speed: around(4).add(new THREE.Vector3(0, 2.2, 0)), size: roll(0.03, 0.08), life: roll(1.6, 4.2), colour: new THREE.Color(0.9, 1.15, 1.4), thick: 0.9, shines: 0.7, tile: TILE.flake, drag: 1.7, lift: -0.75, turns: roll(-3, 3), floor: ground });
  }

  private shatter(item: Held) {
    this.stage.wear(item.cast.spell);
    const { piece, long } = item, middle = piece.at.clone().addScaledVector(UP.clone().applyQuaternion(piece.turn), item.spike ? long * 0.3 : 0);
    this.burst(middle, UP, item.spike ? 9 : 8, 0.30 * Math.min(1.3, long), item.spike ? 2.6 : 4.2);
    for (let i = 0; i < 2; i++) this.stage.motes.put({ at: middle.clone().add(around(0.2)), speed: around(0.9), size: 0.35, grows: 1.3, life: roll(0.6, 1.3), colour: MIST, thick: 0.30, drag: 2.6, turns: roll(-1, 1) });
  }

  update(delta: number, casts: readonly Cast[]) {
    const { motes, trails } = this.stage, shown: Piece[][] = this.glass.map(() => []), up = new THREE.Vector3(), tail = new THREE.Vector3();
    this.forming = 0;
    this.near.at.set(0, 0, 0);
    for (const cast of casts) for (const bolt of cast.bolts) {
      const item = this.flying.get(bolt);
      if (!item) continue;
      this.stage.wear(cast.spell);
      const { piece } = item, flying = bolt.state === "flies", grown = (cast.time - bolt.born) / TIMING.ice.grows;
      item.roll += delta * (flying ? 9 : 0.5);
      up.set(...bolt.way);
      piece.at.set(...bolt.at);
      piece.turn.setFromUnitVectors(UP, up).multiply(spun.setFromAxisAngle(UP, item.roll));
      piece.wide = item.wide * over(grown * 0.85);
      piece.long = item.long * over(grown ** 0.7);
      piece.frost = 0.75 * Math.max(0, 1 - grown * 0.8);
      piece.glow = flying ? 0.75 : 0.16 + 1.5 * Math.exp(-Math.max(0, grown) * 2.6) + 0.35 * Math.max(0, (cast.time - bolt.leaves + 0.2) / 0.2);
      shown[item.cut].push(piece);
      this.forming += Math.min(1, grown);
      this.near.at.add(piece.at);
      tail.copy(piece.at).addScaledVector(up, -item.long * 0.30);
      if (flying) {
        trails.follow(bolt, tail, 0.10, COLD);
        item.run += delta;
        if (item.run * (cast.spell.look?.trail ?? 1) > 0.028) { item.run = 0; motes.put({ at: tail.clone().add(around(0.05)), speed: up.clone().multiplyScalar(roll(1, 4)).add(around(0.4)), size: 0.13, grows: 0.75, life: roll(0.3, 0.6), colour: MIST, thick: 0.20, drag: 4, turns: roll(-1, 1) }); }
      } else if ((item.drips += delta) > 0.11) {
        // Cold air sinks from the ice.
        item.drips = roll(0, 0.05);
        motes.put({ at: piece.at.clone().add(around(0.12)), speed: new THREE.Vector3(roll(-0.1, 0.1), roll(-0.55, -0.2), roll(-0.1, 0.1)), size: 0.28, grows: 0.5, life: roll(0.7, 1.3), colour: MIST, thick: 0.13, fadeIn: 0.3, drag: 0.8, turns: roll(-1, 1) });
      }
    }
    for (let i = this.held.length - 1; i >= 0; i--) {
      const item = this.held[i], { piece, on } = item;
      item.age += delta;
      if (item.age >= item.until) { this.shatter(item); this.held.splice(i, 1); continue; }
      if (item.age < 0) continue;
      const grown = item.grows ? over(item.age / item.grows) : 1, left = item.cast.ended ? 1 : Math.min(1, Math.max(0, (item.cast.time - item.cast.ends + 0.3) / 0.3));
      piece.wide = item.wide * grown;
      piece.long = item.long * grown;
      piece.glow = (item.spike ? 0.10 : 0.08) + 1.5 * Math.exp(-item.age * 5) + (item.cast.ends < Infinity && !item.spike ? left * 1.8 : 0);
      if (on) {
        on.bone.updateWorldMatrix(true, false);
        piece.at.copy(on.at).applyMatrix4(on.bone.matrixWorld);
        piece.turn.setFromRotationMatrix(on.bone.matrixWorld).multiply(on.turn);
      }
      shown[item.cut].push(piece);
      if (item.spike && Math.random() < delta * 0.9 && this.stage.wear(item.cast.spell)) motes.put({ at: piece.at.clone().add(around(0.25)), speed: new THREE.Vector3(roll(-0.12, 0.12), 0.05, roll(-0.12, 0.12)), size: 0.35, grows: 0.35, life: roll(1.4, 2.6), colour: MIST, thick: 0.16, drag: 0.5, turns: roll(-0.4, 0.4), fadeIn: 0.35 });
    }
    for (let i = this.loose.length - 1; i >= 0; i--) {
      const chip = this.loose[i], { piece, speed } = chip;
      if ((chip.age += delta) > chip.life) { this.loose.splice(i, 1); continue; }
      speed.y -= 9.8 * delta;
      piece.at.addScaledVector(speed, delta);
      if (piece.at.y < chip.floor) {
        piece.at.y = chip.floor;
        speed.set(speed.x * 0.55, Math.abs(speed.y) * 0.32, speed.z * 0.55);
        chip.turns *= 0.55;
      }
      piece.turn.premultiply(spun.setFromAxisAngle(chip.axis, chip.turns * delta));
      // It melts away.
      const left = Math.min(1, (chip.life - chip.age) / 0.5);
      piece.long = chip.size * left; piece.wide = Math.min(piece.wide, chip.size * left);
      piece.glow = 0.3 * Math.exp(-chip.age * 3);
    }
    this.glass.forEach((glass, i) => glass.show(shown[i]));
    this.chips.show(this.loose.map(({ piece }) => piece));
    const count = this.flying.size, { lights } = this.stage;
    if (count) this.near.at.divideScalar(count); else this.near.at.copy(this.flash.at);
    this.near.power += ((count ? 0.35 + 0.65 * Math.min(1, this.forming / 12) : 0) - this.near.power) * (1 - Math.exp(-delta * 9));
    this.flash.power *= Math.exp(-delta * 6.5);
    const spikes = this.held.some(({ spike }) => spike) ? 0.10 : 0;
    this.stage.wear(this.last);
    lights.set(0, this.near.at, COLD, this.near.power * 0.6);
    lights.set(1, this.flash.at, COLD, this.flash.power + spikes);
  }

  dispose() { for (const glass of [...this.glass, this.chips]) { glass.removeFromParent(); glass.dispose(); } }
}
