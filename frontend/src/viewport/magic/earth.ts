import * as THREE from "three";
import type { Happening } from "../../engine/fight";
import type { Foe } from "../../engine/foes";
import { TILE } from "./motes";
import type { Stage } from "./magic";

/** Something heavy that came down: where, and how hard, where 1 is a golem's fists. */
export interface Thud { at: THREE.Vector3; hard: number }

const DUST = new THREE.Color(0.46, 0.40, 0.33), GRIT = new THREE.Color(0.20, 0.18, 0.16), EMBER = new THREE.Color(3.4, 1.05, 0.22);
const roll = (from: number, to: number) => from + Math.random() * (to - from);

/** What stone does to the ground: dust, grit and a view that shakes. */
export class Earth {
  constructor(private stage: Stage) {}

  happen(event: Happening) {
    if (event.what === "slams") {
      const { foe } = event, far = foe.tall * 0.52, x = foe.x + Math.sin(foe.turn) * far, z = foe.z + Math.cos(foe.turn) * far;
      this.thud({ at: new THREE.Vector3(x, this.stage.height(x, z), z), hard: 1 });
    } else if (event.what === "falls") this.breaks(event.foe);
  }

  /** Dust runs outwards over the ground, and grit jumps. */
  thud({ at, hard }: Thud) {
    const { motes, share } = this.stage, many = Math.round((6 + 26 * hard) * (0.35 + 0.65 * share));
    for (let i = 0; i < many; i++) {
      const turn = i / many * Math.PI * 2 + roll(-0.2, 0.2), fast = roll(1.2, 5.2) * (0.35 + 0.65 * hard), wide = 0.25 + 0.3 * hard;
      motes.put({ at: new THREE.Vector3(at.x + Math.cos(turn) * wide, at.y + roll(0.05, 0.2), at.z + Math.sin(turn) * wide), speed: new THREE.Vector3(Math.cos(turn) * fast, roll(0.1, 0.8) * hard, Math.sin(turn) * fast),
        size: roll(0.22, 0.5) * (0.6 + 0.6 * hard), grows: roll(0.7, 1.7) * (0.4 + 0.6 * hard), life: roll(0.8, 2.1) * (0.6 + 0.4 * hard), colour: DUST, thick: 0.16 + 0.22 * hard, drag: 3.1, turns: roll(-0.6, 0.6), fadeIn: 0.05 });
    }
    for (let i = 0; i < many * 0.9 * hard; i++) {
      const turn = roll(0, Math.PI * 2), fast = roll(0.6, 3.4) * hard;
      motes.put({ at: at.clone().add(new THREE.Vector3(Math.cos(turn) * 0.4, 0.06, Math.sin(turn) * 0.4)), speed: new THREE.Vector3(Math.cos(turn) * fast, roll(1.4, 4.6) * hard, Math.sin(turn) * fast),
        size: roll(0.02, 0.075), life: roll(0.6, 1.2), colour: GRIT, thick: 1, tile: TILE.drop, lift: -9.8, floor: at.y });
    }
    if (hard > 0.12) this.stage.shake(0.9 * hard, at);
  }

  /** What held the stones together goes out in sparks. */
  private breaks(foe: Foe) {
    const { motes, share } = this.stage, middle = new THREE.Vector3(foe.x, foe.y + foe.tall * 0.58, foe.z);
    for (let i = 0; i < 90 * (0.3 + 0.7 * share); i++) {
      const way = new THREE.Vector3().randomDirection();
      motes.put({ at: middle.clone().addScaledVector(way, roll(0.1, 0.7)), speed: way.clone().multiplyScalar(roll(0.8, 5)).add(new THREE.Vector3(0, 1.6, 0)), size: roll(0.015, 0.05), life: roll(0.5, 1.8), colour: EMBER, shines: 1, tile: TILE.glow, drag: 1.5, lift: -2.6, streak: 0.02, floor: foe.y });
    }
    motes.put({ at: middle, size: 1.8, life: 0.22, colour: EMBER, shines: 1, tile: TILE.glow, fadeIn: 0.05, grows: 8 });
    this.stage.shake(0.4, middle);
  }
}
