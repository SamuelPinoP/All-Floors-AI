import * as THREE from "three";
import type { Cast, Happening } from "../../engine/fight";
import { TIMING, type Bolt, type Spell } from "../../engine/spells";
import type { Foe } from "../../engine/foes";
import { Flames, type Ball } from "./flames";
import type { Stage } from "./magic";
import { TRACE } from "./marks";
import { TILE } from "./motes";

const GLOW = new THREE.Color(1.0, 0.42, 0.10), SPARK = new THREE.Color(5.2, 1.9, 0.42), EMBER = new THREE.Color(3.6, 0.95, 0.16), SMOKE = new THREE.Color(0.075, 0.066, 0.062), UP = new THREE.Vector3(0, 1, 0);
const roll = (low: number, high: number) => low + Math.random() * (high - low);
const around = (radius: number) => new THREE.Vector3().randomDirection().multiplyScalar(radius * Math.cbrt(Math.random()));
const over = (t: number) => { const s = Math.min(1, Math.max(0, t)) - 1; return 1 + 2.2 * s ** 3 + 1.2 * s * s; };

/** Flames that stay on a body: how far round it, how high up, and how large. */
const LICKS = Array.from({ length: 9 }, (_, i) => ({ turn: i * 2.399963, up: 0.24 + 0.70 * ((i * 0.618034) % 1), size: 0.75 + 0.5 * ((i * 0.37) % 1) }));

interface Flying { ball: Ball; size: number; run: number }

/** How fire looks: balls that flare up around the hand, roar off with sparks behind them, and blow up in flames that turn to smoke. */
export class Fire {
  private flames: Flames;
  private flying = new Map<Bolt, Flying>();
  /** Flames that a blast leaves in the air for a moment. */
  private blasts: { ball: Ball; age: number; life: number; size: number }[] = [];
  /** The spell that set somebody alight, and the one that was cast last. */
  private lit = new WeakMap<Foe, Spell>();
  private last: Spell | null = null;
  private burns = new Map<Foe, { due: number; smoke: number; licks: Ball[]; age: number }>();
  private flash = { power: 0, at: new THREE.Vector3() };
  private near = { power: 0, at: new THREE.Vector3() };
  private flicker = 0;

  constructor(private stage: Stage) {
    this.flames = new Flames(72, stage.around, stage.pictured, Math.round(10 + 12 * stage.share));
    stage.group.add(this.flames);
  }

  get busy() { return this.flying.size + this.blasts.length + this.burns.size > 0; }

  happen(event: Happening) {
    if (event.what === "cast") this.last = event.cast.spell;
    if (event.what === "lands" && event.cast.target) this.lit.set(event.cast.target, event.cast.spell);
    if (event.what === "forms") this.form(event.cast, event.bolt);
    else if (event.what === "leaves") this.leave(event.bolt);
    else if (event.what === "lands") this.land(event.cast, event.bolt);
    else if (event.what === "end") this.end(event.cast);
  }

  /** A puff of flame that cools down to smoke. */
  private flame(at: THREE.Vector3, speed: THREE.Vector3, size: number, life: number, heat: number, grows = size * 1.6, streak = 0) {
    this.stage.motes.put({ at, speed, size, grows, life, heat, colour: SMOKE, thick: 0.62, drag: 2.6, lift: 1.5, turns: roll(-2.2, 2.2), streak, fadeIn: 0.06 });
  }

  private sparks(at: THREE.Vector3, way: THREE.Vector3, count: number, fast: number) {
    const floor = this.stage.height(at.x, at.z), many = count * (0.3 + 0.7 * this.stage.share);
    for (let i = 0; i < many; i++) this.stage.motes.put({ at: at.clone().add(around(0.15)), speed: way.clone().multiplyScalar(fast * roll(0.2, 0.9)).add(around(fast)), size: roll(0.016, 0.045), life: roll(0.35, 1.1), colour: SPARK.clone().multiplyScalar(roll(0.5, 1.3)), shines: 1, tile: TILE.glow, drag: 1.5, lift: -6.5, streak: 0.03, floor });
    for (let i = 0; i < many * 0.35; i++) this.stage.motes.put({ at: at.clone().add(around(0.5)), speed: around(1.6).addScaledVector(UP, roll(0.8, 2.6)), size: roll(0.014, 0.035), life: roll(1.2, 3), colour: EMBER.clone().multiplyScalar(roll(0.6, 1.4)), shines: 1, tile: TILE.glow, drag: 1.1, lift: 0.7 });
  }

  private form(cast: Cast, bolt: Bolt) {
    // A few large ones, or many small ones.
    const at = new THREE.Vector3(...bolt.at), size = (0.12 + 0.14 / Math.sqrt(Math.max(1, cast.spell.count / 5))) * (0.9 + bolt.seed * 0.25) * (cast.spell.look?.size ?? 1);
    this.flying.set(bolt, { ball: { at, reach: 0.01, back: new THREE.Vector3(), seed: bolt.seed, power: 0, dye: this.stage.dye }, size, run: 0 });
    for (let i = 0; i < 6; i++) { const off = around(0.7); this.stage.motes.put({ at: at.clone().add(off), speed: off.multiplyScalar(-3), size: roll(0.02, 0.045), life: roll(0.25, 0.42), colour: SPARK, shines: 1, tile: TILE.glow, streak: 0.03 }); }
  }

  private leave(bolt: Bolt) {
    const at = new THREE.Vector3(...bolt.at), way = new THREE.Vector3(...bolt.way);
    for (let i = 0; i < 4; i++) this.flame(at.clone().add(around(0.12)), way.clone().multiplyScalar(-roll(0.5, 2.2)).add(around(0.6)), 0.26, roll(0.3, 0.55), 0.85);
    this.sparks(at, way.clone().negate(), 8, 2.4);
  }

  private land(cast: Cast, bolt: Bolt) {
    const shown = this.flying.get(bolt), { motes, marks, share, height } = this.stage, at = new THREE.Vector3(...bolt.at), back = new THREE.Vector3(...bolt.way).negate();
    this.flying.delete(bolt);
    this.stage.trails.end(bolt);
    if (!shown) return;
    const big = shown.size / 0.26, ground = height(at.x, at.z), blast = at.clone().addScaledVector(back, 0.25);
    this.flash.at.copy(blast).addScaledVector(back, 0.4);
    this.flash.power = Math.min(3.0, this.flash.power + 1.7 * big);
    this.stage.shake(0.30 * big, at);
    for (let i = 0; i < 2; i++) this.blasts.push({ ball: { at: blast.clone().add(around(0.25 * big)), reach: 0.1, back: new THREE.Vector3(0, 0.3, 0), seed: Math.random(), power: 1, dye: this.stage.dye }, age: -i * 0.05, life: roll(0.30, 0.42), size: roll(0.62, 0.86) * big });
    motes.put({ at: blast.clone(), size: 2.0 * big, life: 0.12, colour: new THREE.Color(1.9, 0.8, 0.22), shines: 1, tile: TILE.glow, fadeIn: 0.05, grows: 10 });
    const many = Math.round((7 + 9 * share) * Math.min(1.2, 0.5 + big * 0.6));
    for (let i = 0; i < many; i++) {
      const way = around(1).normalize().addScaledVector(back, 0.7).addScaledVector(UP, 0.35);
      this.flame(blast.clone().addScaledVector(way, 0.25 * big), way.multiplyScalar(roll(1.4, 5) * big), roll(0.35, 0.6) * big, roll(0.45, 0.95), roll(0.85, 1.1), roll(1.1, 2) * big);
    }
    for (let i = 0; i < many * 0.35; i++) motes.put({ at: blast.clone().add(around(0.4 * big)), speed: around(0.9).addScaledVector(UP, roll(0.7, 1.7)), size: roll(0.5, 0.8) * big, grows: roll(0.8, 1.4) * big, life: roll(1.4, 2.8), heat: 0.35, colour: SMOKE, thick: 0.34, drag: 1.3, lift: 0.45, turns: roll(-0.8, 0.8), fadeIn: 0.15 });
    this.sparks(blast, back, 26 * big, 6.5);
    if (at.y - ground < 1.3) marks?.leave({ at: new THREE.Vector3(at.x, ground, at.z), reach: roll(1.0, 1.35) * big, high: 1.5, spreads: 0.12, stays: 6, goes: 4, trace: TRACE.soot });
  }

  /** What the balls left over goes up together, and fire runs over the ground. */
  private end(cast: Cast) {
    const { motes, marks, share, height } = this.stage, [x, , z] = cast.goal, ground = height(x, z), foe = cast.target, tall = foe?.tall ?? 1.4, wide = foe ? foe.wide * 0.36 : 0.9, big = Math.min(1, 0.45 + cast.spell.count / 12);
    const middle = new THREE.Vector3(x, ground + tall * 0.4, z), many = Math.round(30 * big * (0.35 + 0.65 * share));
    marks?.leave({ at: new THREE.Vector3(x, ground, z), reach: 1.7 + 1.5 * big, high: 1.7, spreads: 0.25, stays: 8, goes: 4, trace: TRACE.soot });
    this.flash.at.copy(middle);
    this.flash.power = Math.max(this.flash.power, 3.4 * big);
    this.stage.shake(0.5 * big, middle);
    for (let i = 0; i < 3; i++) this.blasts.push({ ball: { at: new THREE.Vector3(x + roll(-0.5, 0.5), ground + tall * (0.2 + i * 0.25), z + roll(-0.5, 0.5)), reach: 0.1, back: new THREE.Vector3(0, 0.9, 0), seed: Math.random(), power: 1, dye: this.stage.dye }, age: -i * 0.06, life: roll(0.45, 0.6), size: roll(0.95, 1.25) * (0.6 + 0.4 * big) });
    for (let i = 0; i < many; i++) {
      const turn = i / many * Math.PI * 2 + roll(-0.15, 0.15), fast = roll(3, 6.5) * (0.6 + 0.4 * big);
      this.flame(new THREE.Vector3(x + Math.cos(turn) * wide, ground + roll(0.1, 0.4), z + Math.sin(turn) * wide), new THREE.Vector3(Math.cos(turn) * fast, roll(0.1, 0.9), Math.sin(turn) * fast), roll(0.3, 0.95), roll(0.5, 1.1), roll(0.75, 1.05), roll(1, 2.4));
    }
    for (let i = 0; i < many * 0.5; i++) motes.put({ at: middle.clone().add(around(tall * 0.35)), speed: around(0.8).addScaledVector(UP, roll(1.2, 2.8)), size: roll(0.7, 1.1), grows: roll(1, 1.8), life: roll(1.8, 3.6), heat: 0.5, colour: SMOKE, thick: 0.36, drag: 0.9, lift: 0.4, turns: roll(-0.6, 0.6), fadeIn: 0.12 });
    this.sparks(middle, UP, 60 * big, 5.5);
  }

  /** Flames climb up an enemy for as long as it burns. */
  private burn(foe: Foe, delta: number, shown: Ball[]) {
    this.stage.wear(this.lit.get(foe) ?? null);
    let burn = this.burns.get(foe);
    if (!burn) this.burns.set(foe, burn = { due: 0, smoke: 0, age: 0, licks: LICKS.map((_, i) => ({ at: new THREE.Vector3(), reach: 0, back: new THREE.Vector3(), seed: i * 0.13 + Math.random(), power: 0 })) });
    const { share, motes } = this.stage, strong = Math.min(1, foe.burning / 1.2) * (0.45 + 0.55 * foe.charred);
    const place = (low: number, high: number) => { const turn = roll(0, 6.28), up = roll(low, high), far = foe.wide * (0.24 + 0.14 * Math.sin(Math.min(1, up * 1.2) * Math.PI)); return new THREE.Vector3(foe.x + Math.sin(turn) * far, foe.y + foe.tall * up, foe.z + Math.cos(turn) * far); };
    burn.age += delta;
    LICKS.forEach(({ turn, up, size }, i) => {
      const lick = burn.licks[i], wave = 0.78 + 0.22 * Math.sin(burn.age * (3.1 + i * 0.7) + i * 2), long = foe.tall * 0.34 * size * wave, far = foe.wide * (0.20 + 0.10 * Math.sin(Math.min(1, up * 1.15) * Math.PI));
      lick.at.set(foe.x + Math.sin(foe.turn + turn) * far, foe.y + foe.tall * up, foe.z + Math.cos(foe.turn + turn) * far);
      lick.reach = foe.tall * 0.085 * size * (0.4 + 0.6 * strong);
      lick.back.set(-foe.push.x * 0.1, long * (0.5 + 0.5 * strong), -foe.push.z * 0.1);
      lick.dye = this.stage.dye;
      lick.power = Math.min(1, burn.age * 3) * Math.min(1, foe.burning * 1.3) * (0.75 + 0.35 * wave);
      shown.push(lick);
    });
    burn.due += delta * (14 + 34 * share) * strong;
    for (; burn.due > 1; burn.due--) this.flame(place(0.12, 0.95), new THREE.Vector3(roll(-0.3, 0.3), roll(1.1, 2.4), roll(-0.3, 0.3)), roll(0.26, 0.5) * foe.tall / 3.4, roll(0.4, 0.8), roll(0.8, 1.02), 0.3, 0.16);
    burn.smoke += delta * (3 + 5 * share) * strong;
    for (; burn.smoke > 1; burn.smoke--) {
      motes.put({ at: place(0.7, 1.05), speed: new THREE.Vector3(roll(-0.2, 0.2), roll(1.1, 1.9), roll(-0.2, 0.2)), size: roll(0.4, 0.7), grows: roll(0.7, 1.1), life: roll(1.3, 2.4), colour: SMOKE, thick: 0.26, drag: 0.5, turns: roll(-0.6, 0.6), fadeIn: 0.3 });
      motes.put({ at: place(0.3, 1), speed: around(0.9).addScaledVector(UP, 1.6), size: roll(0.014, 0.032), life: roll(0.9, 2.2), colour: EMBER, shines: 1, tile: TILE.glow, drag: 0.8, lift: 0.9 });
    }
  }

  update(delta: number, casts: readonly Cast[], foes: readonly Foe[], eye: THREE.Vector3) {
    const { trails, lights } = this.stage, shown: Ball[] = [], way = new THREE.Vector3();
    let bright = 0;
    this.near.at.set(0, 0, 0);
    for (const cast of casts) for (const bolt of cast.bolts) {
      const item = this.flying.get(bolt);
      if (!item) continue;
      this.stage.wear(cast.spell);
      const { ball, size } = item, flies = bolt.state === "flies", grown = over((cast.time - bolt.born) / TIMING.fire.grows), ready = Math.max(0, (cast.time - bolt.leaves + 0.2) / 0.2);
      way.set(...bolt.way);
      ball.at.set(...bolt.at);
      ball.reach = Math.max(0.01, size * grown * (1 + 0.06 * Math.sin(cast.time * 23 + bolt.seed * 9)));
      ball.power = Math.min(1, grown * 1.4) * (flies ? 1.15 : 0.95 + 0.25 * Math.min(1, ready));
      // Still, its flames go up. Flying, they lie behind it.
      const want = flies ? way.clone().multiplyScalar(-size * 4.2) : new THREE.Vector3(0, size * 1.9 * grown, 0);
      ball.back.lerp(want, 1 - Math.exp(-delta * (flies ? 16 : 8)));
      shown.push(ball);
      bright += grown * size / 0.26;
      this.near.at.add(ball.at);
      item.run += delta;
      if (flies) {
        trails.follow(bolt, ball.at.clone().addScaledVector(way, -size), size * 0.55, GLOW);
        if (item.run > 0.022) {
          item.run = 0;
          const tail = ball.at.clone().addScaledVector(way, -size * 1.4);
          this.flame(tail.add(around(size * 0.4)), way.clone().multiplyScalar(roll(1, 4)).add(around(0.5)), size * roll(0.8, 1.2), roll(0.28, 0.6), roll(0.7, 0.95), size * 2.4);
          this.stage.motes.put({ at: ball.at.clone().add(around(size)), speed: way.clone().multiplyScalar(roll(1, 6)).add(around(1.6)), size: roll(0.015, 0.04), life: roll(0.3, 0.9), colour: SPARK, shines: 1, tile: TILE.glow, drag: 1.4, lift: -3, streak: 0.03 });
        }
      } else if (item.run > 0.09) {
        item.run = roll(0, 0.05);
        this.stage.motes.put({ at: ball.at.clone().add(around(size)), speed: around(0.4).addScaledVector(UP, roll(0.6, 1.4)), size: roll(0.012, 0.028), life: roll(0.4, 1.1), colour: EMBER, shines: 1, tile: TILE.glow, lift: 0.8 });
      }
    }
    for (let i = this.blasts.length - 1; i >= 0; i--) {
      const blast = this.blasts[i], t = (blast.age += delta) / blast.life;
      if (t >= 1) { this.blasts.splice(i, 1); continue; }
      if (t < 0) continue;
      blast.ball.reach = blast.size * (0.35 + 0.65 * (1 - (1 - t) ** 3));
      blast.ball.power = 1.1 * (1 - t) ** 1.3;
      blast.ball.at.y += delta * 0.8;
      shown.push(blast.ball);
    }
    let warm: Foe | null = null;
    for (const foe of foes) if (foe.burning > 0 && !foe.beaten) { this.burn(foe, delta, shown); if (!warm || foe.burning > warm.burning) warm = foe; } else this.burns.delete(foe);
    this.flames.show(shown, eye);
    this.flicker += delta;
    const count = this.flying.size, flutter = 0.86 + 0.09 * Math.sin(this.flicker * 17) + 0.05 * Math.sin(this.flicker * 41 + 1);
    if (count) this.near.at.divideScalar(count);
    else if (warm) this.near.at.set(warm.x, warm.y + warm.tall * 0.6, warm.z);
    const want = count ? Math.min(1.5, bright * 0.42) : warm ? 0.95 * Math.min(1, warm.burning) : 0;
    this.near.power += (want - this.near.power) * (1 - Math.exp(-delta * 8));
    this.flash.power *= Math.exp(-delta * 6);
    this.stage.wear(count || !warm ? this.last : this.lit.get(warm) ?? this.last);
    lights.set(0, this.near.at, GLOW, this.near.power * flutter);
    lights.set(1, this.flash.at, GLOW, this.flash.power);
  }

  dispose() { this.flames.removeFromParent(); this.flames.dispose(); }
}
