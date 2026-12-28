import * as THREE from "three";
import type { Cast, Happening } from "../../engine/fight";
import type { Foe } from "../../engine/foes";
import type { Bolt, Spell } from "../../engine/spells";
import { Arcs, crooked, fork, type Arc } from "./arcs";
import { dyed } from "./dye";
import type { Stage } from "./magic";
import { TRACE } from "./marks";
import { TILE } from "./motes";

const BLUE = new THREE.Color(0.52, 0.64, 1.0), SPARK = new THREE.Color(2.6, 3.6, 6.4), HOT = new THREE.Color(5.0, 2.4, 0.7), SMOKE = new THREE.Color(0.30, 0.31, 0.34), UP = new THREE.Vector3(0, 1, 0);
const roll = (low: number, high: number) => low + Math.random() * (high - low);
const around = (radius: number) => new THREE.Vector3().randomDirection().multiplyScalar(radius * Math.cbrt(Math.random()));

/** How lightning looks: the air crackles where it will strike, it comes down in forks, and sparks run over whoever it hit. */
export class Lightning {
  private arcs: Arcs;
  private crackles = new Map<Foe, number>();
  private flashes: { at: THREE.Vector3; age: number; power: number; spell: Spell }[] = [];
  /** The spell whose sparks still run over somebody. */
  private hit = new WeakMap<Foe, Spell>();
  private gather = { at: new THREE.Vector3(), power: 0, due: 0 };

  constructor(private stage: Stage) {
    this.arcs = new Arcs(Math.round(1200 + 4800 * stage.share), stage.around, stage.pictured);
    stage.group.add(this.arcs);
  }

  get busy() { return this.arcs.busy || this.flashes.length + this.crackles.size > 0 || this.gather.power > 0.01; }

  happen(event: Happening, cast: Cast | null) {
    if (event.what === "lands" && cast) this.land(cast, event.bolt);
    else if (event.what === "forms" && cast?.spell.way === "throw") this.small(new THREE.Vector3(...event.bolt.at), 0.5, 3);
  }

  private strike(arcs: readonly Arc[]) { this.arcs.strike(arcs, 0, this.stage.dye); }

  /** A few short sparks around a place. */
  private small(at: THREE.Vector3, reach: number, count: number) {
    const arcs: Arc[] = [];
    for (let i = 0; i < count; i++) { const from = at.clone().add(around(reach * 0.4)); arcs.push({ points: crooked(from, from.clone().add(around(1).normalize().multiplyScalar(reach * roll(0.5, 1.2))), 0.3, 3), wide: 0.010, power: 0.8, quick: 1, from: 0, to: 0 }); }
    this.strike(arcs);
  }

  private land(cast: Cast, bolt: Bolt) {
    const { motes, marks, share, height, shake } = this.stage, foe = cast.target, at = new THREE.Vector3(...bolt.at), falls = cast.spell.way === "fall";
    // From the clouds it hits the top of a head, or the ground.
    if (falls && foe) at.set(foe.x + (at.x - foe.x) * 0.5, foe.y + foe.tall * roll(0.82, 0.98), foe.z + (at.z - foe.z) * 0.5);
    const from = falls ? at.clone().add(new THREE.Vector3(roll(-9, 9), roll(30, 38), roll(-9, 9))) : new THREE.Vector3(...(bolt.from ?? bolt.at)), big = Math.min(1, 0.45 + 1.6 / Math.sqrt(cast.bolts.length)) * (cast.spell.look?.size ?? 1);
    if (foe) this.hit.set(foe, cast.spell);
    this.strike(fork(from, at, (falls ? 0.055 : 0.030) * (0.6 + 0.4 * big), Math.round((falls ? 7 : 3) * (0.4 + 0.6 * share)), falls ? 6 : 5));
    const ground = foe ? new THREE.Vector3(foe.x, height(foe.x, foe.z), foe.z) : at.clone();
    if (foe) {
      // It finds its way through the body and into the ground.
      const down: Arc[] = [];
      for (let i = 0; i < 4 + 4 * share; i++) {
        const turn = roll(0, 6.28), far = foe.wide * roll(0.35, 0.9), x = foe.x + Math.sin(turn) * far, z = foe.z + Math.cos(turn) * far;
        down.push({ points: crooked(at.clone().lerp(new THREE.Vector3(foe.x, foe.y + foe.tall * 0.5, foe.z), roll(0, 1)), new THREE.Vector3(x, height(x, z) + 0.03, z), 0.22, 4), wide: 0.014, power: 0.7, quick: 0, from: 0.9, to: 1 });
      }
      this.strike(down);
    }
    this.flashes.push({ at: at.clone().add(new THREE.Vector3(0, 1.2, 0)), age: 0, power: 4.2 * Math.min(1.6, big), spell: cast.spell });
    shake(0.6 * Math.min(1.6, big), at);
    motes.put({ at: at.clone(), size: 3.4 * big, life: 0.10, colour: new THREE.Color(3.2, 4.0, 6.5), shines: 1, tile: TILE.glint, fadeIn: 0.05, grows: 6 });
    motes.put({ at: at.clone(), size: 2.2 * big, life: 0.16, colour: new THREE.Color(1.6, 2.1, 3.8), shines: 1, tile: TILE.glow, fadeIn: 0.05, grows: 10 });
    const floor = ground.y, many = Math.round(42 * big * (0.3 + 0.7 * share));
    for (let i = 0; i < many; i++) {
      const cool = i % 3 > 0, start = i % 2 ? at : ground;
      motes.put({ at: start.clone().add(around(0.25)), speed: around(5.5).addScaledVector(UP, roll(1, 6)), size: roll(0.014, 0.04), life: roll(0.35, 1.2), colour: (cool ? SPARK : HOT).clone().multiplyScalar(roll(0.6, 1.2)), shines: 1, tile: TILE.glow, drag: 1.1, lift: -9, streak: 0.028, floor });
    }
    for (let i = 0; i < 10 * big * (0.4 + 0.6 * share); i++) motes.put({ at: at.clone().add(around(0.4)), speed: around(0.8).addScaledVector(UP, roll(0.3, 1.2)), size: roll(0.35, 0.6), grows: roll(0.8, 1.5), life: roll(0.8, 1.9), colour: SMOKE, thick: 0.26, drag: 1.4, lift: 0.3, turns: roll(-0.8, 0.8), fadeIn: 0.15 });
    marks?.leave({ at: ground, reach: roll(1.9, 2.7) * (0.6 + 0.4 * big), high: 0.6, spreads: 0.05, stays: 5, goes: 3, trace: TRACE.forks });
  }

  update(delta: number, casts: readonly Cast[], foes: readonly Foe[], calm: boolean) {
    const { stage, gather } = this, { motes, lights, share } = stage;
    // The air is charged where it will strike.
    const next = casts.find((cast) => cast.spell.element === "lightning" && cast.bolts.some(({ state }) => state !== "landed")), waits = next ? Math.min(1, next.time / 0.5) : 0;
    gather.power += (waits - gather.power) * (1 - Math.exp(-delta * 12));
    if (next) {
      stage.wear(next.spell);
      const [x, y, z] = next.goal, tall = next.target?.tall ?? 0.4, wide = next.target ? next.target.wide * 0.6 : 1.2;
      gather.at.set(x, y + tall * 0.5, z);
      for (gather.due += delta * 50 * waits * (0.3 + 0.7 * share); gather.due > 1; gather.due--) {
        const turn = roll(0, 6.28), far = wide * roll(0.7, 2.2), at = new THREE.Vector3(x + Math.cos(turn) * far, y + roll(0.05, 0.4), z + Math.sin(turn) * far);
        motes.put({ at, speed: new THREE.Vector3((x - at.x) * 0.5, roll(1.5, 4.5), (z - at.z) * 0.5), size: roll(0.012, 0.03), life: roll(0.3, 0.7), colour: SPARK, shines: 1, tile: TILE.glow, lift: 3, streak: 0.02 });
        if (Math.random() < 0.22) this.small(new THREE.Vector3(x + Math.cos(turn) * wide, y + roll(0, tall), z + Math.sin(turn) * wide), 0.8, 1);
      }
    }
    // Sparks keep running over whoever was hit.
    for (const foe of foes) {
      if (foe.stunned <= 0 || foe.beaten) { this.crackles.delete(foe); continue; }
      stage.wear(this.hit.get(foe) ?? null);
      let due = (this.crackles.get(foe) ?? 0) + delta * (8 + 14 * share) * Math.min(1, foe.stunned);
      for (; due > 1; due--) {
        const on = () => { const turn = roll(0, 6.28), up = roll(0.08, 1), far = foe.wide * (0.20 + 0.18 * Math.sin(Math.min(1, up * 1.15) * Math.PI)); return new THREE.Vector3(foe.x + Math.sin(turn) * far, foe.y + foe.tall * up, foe.z + Math.cos(turn) * far); };
        const from = on(), to = on();
        if (from.distanceTo(to) > foe.tall * 0.6) to.lerp(from, 0.5);
        this.strike([{ points: crooked(from, to, 0.34, 4), wide: 0.012, power: 0.9, quick: 1, from: 0, to: 0 }]);
        if (Math.random() < 0.5) motes.put({ at: to, speed: around(2.2), size: roll(0.012, 0.028), life: roll(0.2, 0.6), colour: SPARK, shines: 1, tile: TILE.glow, lift: -5, streak: 0.03 });
      }
      this.crackles.set(foe, due);
    }
    this.arcs.update();
    let most = 0, flare = 0, brightest: Spell | null = null;
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const flash = this.flashes[i], t = (flash.age += delta);
      if (t > 0.7) { this.flashes.splice(i, 1); continue; }
      // It flickers like the strokes do, but only once and softly for eyes that ask for calm.
      const now = flash.power * (calm ? 0.35 * Math.exp(-t * 5) : Math.exp(-t * 13) + (t > 0.085 ? 0.7 * Math.exp(-(t - 0.085) * 14) : 0) + (t > 0.17 ? 0.5 * Math.exp(-(t - 0.17) * 8) : 0));
      flare = Math.max(flare, now);
      if (now > most) { most = now; brightest = flash.spell; stage.wear(brightest); lights.set(1, flash.at, BLUE, now); }
    }
    stage.wear(brightest);
    stage.around.flare.value.copy(dyed(BLUE, stage.dye)).multiplyScalar(lights.share * flare * 0.055 * Math.max(0.4, lights.bright));
    const stunned = foes.find((foe) => foe.stunned > 0 && !foe.beaten);
    stage.wear((stunned ? this.hit.get(stunned) : next?.spell ?? brightest) ?? null);
    if (stunned) lights.set(0, new THREE.Vector3(stunned.x, stunned.y + stunned.tall * 0.6, stunned.z), BLUE, Math.min(1, stunned.stunned) * roll(0.15, 0.7));
    else if (gather.power > 0.02) lights.set(0, gather.at, BLUE, gather.power * roll(0.25, 0.6));
  }

  dispose() { this.arcs.removeFromParent(); this.arcs.dispose(); }
}
