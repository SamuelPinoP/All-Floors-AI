import * as THREE from "three";
import { come, covers, fallen, RISES, runs, spotIn, stands, turnOf, type Field } from "../../engine/fields";
import type { Happening } from "../../engine/fight";
import type { Foe } from "../../engine/foes";
import { DarkGlass } from "./darkGlass";
import type { Stage } from "./magic";
import { TILE } from "./motes";

const SMOKE = new THREE.Color(0.055, 0.045, 0.085), VIOLET = new THREE.Color(0.55, 0.32, 1.35);
const roll = (low: number, high: number) => low + Math.random() * (high - low);

/** Walls of dark glass that run ahead of the player, and what they do to whoever is caught in them. */
export class Dark {
  private glass: DarkGlass;
  private shown = 0;

  constructor(private stage: Stage) {
    this.glass = new DarkGlass(stage.around, stage.pictured);
    stage.group.add(this.glass);
  }

  get busy() { return this.shown > 0; }

  happen(event: Happening) {
    if ((event.what !== "opens" && event.what !== "closes") || (event.field.of ?? "dark") !== "dark") return;
    const { x, z, ahead, shape } = event.field, size = covers(event.field);
    this.stage.shake(event.what === "opens" ? 0.30 : 0.22, new THREE.Vector3(x + ahead.x * 3, this.stage.height(x, z), z + ahead.z * 3));
    if (event.what === "opens") return;
    // It bursts from its edges: splinters of glass that catch the light on their way down.
    const many = Math.round(Math.min(260, 30 + size * 0.28) * (0.3 + 0.7 * this.stage.share));
    for (let i = 0; i < many; i++) {
      const side = Math.random() < 0.5 ? -1 : 1, { x: px, z: pz, way } = spotIn(event.field, Math.random() * Math.min(1, 70 / shape.long), side), ground = this.stage.height(px, pz);
      this.stage.motes.put({ at: new THREE.Vector3(px, ground + Math.random() * shape.high, pz), speed: new THREE.Vector3(-way.z * side * roll(0.2, 2.2) + roll(-0.6, 0.6), roll(-0.4, 1.6), way.x * side * roll(0.2, 2.2) + roll(-0.6, 0.6)), size: roll(0.03, 0.11), life: roll(0.7, 1.7), colour: VIOLET.clone().multiplyScalar(roll(0.3, 1.1)), thick: 0.8, shines: 0.8, tile: TILE.flake, lift: -8, turns: roll(-9, 9), floor: ground });
    }
  }

  update(delta: number, fields: readonly Field[], foes: readonly Foe[], eye: THREE.Vector3) {
    const { motes, height, lights, share } = this.stage;
    this.glass.show(fields.filter(({ age }) => age > RISES).map((field) => ({ ...field, come: come(field), fallen: fallen(field) })), height, eye, delta);
    this.shown = fields.length;
    if (delta <= 0) return;
    for (const field of fields) {
      const { x, z, ahead, shape, age } = field, { outline = "line" } = shape, around = outline === "wall" || outline === "ring" || outline === "dome";
      if (age < RISES) {
        // Shadow gathers at the player's feet and pours forward, or to all sides.
        for (let i = 0; i < 40 * delta; i++) {
          const turn = roll(0, Math.PI * 2), way = around ? { x: Math.cos(turn), z: Math.sin(turn) } : ahead, at = new THREE.Vector3(x + roll(-1, 1), 0, z + roll(-1, 1));
          at.y = height(at.x, at.z) + roll(0.05, 0.3);
          motes.put({ at, speed: new THREE.Vector3(way.x * roll(2, 6), roll(0, 0.4), way.z * roll(2, 6)), size: 0.4, grows: 1.4, life: roll(0.5, 1.0), colour: SMOKE, thick: 0.55, drag: 2, turns: roll(-1, 1), fadeIn: 0.1 });
        }
        continue;
      }
      const now = come(field);
      if (age < RISES + runs(shape)) {
        // The front of it tears the ground open: sparks and smoke where the next pane rises.
        const front = (side: number) => spotIn(field, outline === "wall" || outline === "ring" ? 0.5 + (Math.random() < 0.5 ? -1 : 1) * now / 2 : outline === "dome" ? Math.random() : now, outline === "dome" ? 1 : side);
        const middle = front(0), at = new THREE.Vector3(middle.x, height(middle.x, middle.z) + shape.high * 0.35, middle.z);
        lights.set(1, at, VIOLET, 1.3);
        for (let i = 0; i < 150 * delta * (0.4 + 0.6 * share); i++) {
          const from = front(roll(-1, 1)), low = height(from.x, from.z), on = around ? 0 : 3;
          motes.put({ at: new THREE.Vector3(from.x, low + 0.1, from.z), speed: new THREE.Vector3(roll(-1, 1) + from.way.x * on, roll(2, 7), roll(-1, 1) + from.way.z * on), size: roll(0.02, 0.05), life: roll(0.3, 0.8), colour: VIOLET.clone().multiplyScalar(roll(1, 3)), shines: 1, tile: TILE.glow, streak: 0.03, lift: -7, drag: 1, floor: low });
        }
      }
      // Dark mist lies along its foot.
      if (stands(field)) for (let i = 0; i < Math.min(26, 6 + covers(field) * 0.02) * delta * (0.4 + 0.6 * share); i++) {
        const { x: px, z: pz } = spotIn(field, Math.random() * Math.min(1, 60 / shape.long), (Math.random() < 0.5 ? -1 : 1) * roll(0.98, 1.06));
        if (turnOf(field, px, pz) > now) continue;
        motes.put({ at: new THREE.Vector3(px, height(px, pz) + 0.15, pz), speed: new THREE.Vector3(roll(-0.25, 0.25), roll(0.02, 0.12), roll(-0.25, 0.25)), size: roll(0.5, 0.9), grows: roll(0.6, 1.2), life: roll(1.6, 3.0), colour: SMOKE, thick: 0.34 * (0.4 + 0.6 * shape.darkness), drag: 0.6, turns: roll(-0.4, 0.4), fadeIn: 0.35 });
      }
    }
    // Shadow clings to the head of whoever can't see.
    for (const foe of foes) if (foe.blind && !foe.beaten && Math.random() < delta * 14) {
      const front = foe.tall * 0.12;
      motes.put({ at: new THREE.Vector3(foe.x + Math.sin(foe.turn) * front + roll(-0.2, 0.2), foe.y + foe.tall * roll(0.68, 0.84), foe.z + Math.cos(foe.turn) * front + roll(-0.2, 0.2)), speed: new THREE.Vector3(roll(-0.2, 0.2), roll(0.1, 0.5), roll(-0.2, 0.2)), size: roll(0.2, 0.35), grows: roll(0.5, 0.9), life: roll(0.6, 1.1), colour: SMOKE, thick: 0.6, drag: 1, turns: roll(-1, 1), fadeIn: 0.2 });
    }
  }

  dispose() { this.glass.removeFromParent(); this.glass.dispose(); }
}
