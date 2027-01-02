import * as THREE from "three";

const CORNERS = Array.from({ length: 8 }, (_, i) => new THREE.Vector3(i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1));
const G = 13, GRIP = 0.62, STEP = 1 / 120;
const arm = new THREE.Vector3(), slide = new THREE.Vector3(), turned = new THREE.Quaternion(), push = new THREE.Vector3(), twist = new THREE.Vector3(), one = new THREE.Vector3();

/** A box that was thrown: it bounces off the ground, tips over an edge, slides and comes to lie. It only has to look right, so nothing but the ground is in its way. */
export class Topple {
  readonly speed = new THREE.Vector3();
  /** Radians a second around each axis of the world. */
  readonly spin = new THREE.Vector3();
  /** It lies still. */
  lies = false;
  private half: THREE.Vector3;
  private light: THREE.Vector3;
  private calm = 0;
  private rest = 0;

  /** `bounces` is how much of its speed it keeps, from 0 to 1. */
  constructor(readonly at: THREE.Vector3, readonly turn: THREE.Quaternion, size: readonly [number, number, number], private bounces = 0.18) {
    this.half = new THREE.Vector3(...size).multiplyScalar(0.5);
    const { x, y, z } = this.half;
    // How easily it turns about each of its own axes, for one kilogram. A thin blade doesn't spin like a drill.
    this.light = new THREE.Vector3(3 / Math.max(0.02, y * y + z * z), 3 / Math.max(0.02, x * x + z * z), 3 / Math.max(0.02, x * x + y * y));
  }

  /** `height` is the ground at a place. Says how hard it came down in this step, in metres a second, or 0. */
  step(delta: number, height: (x: number, z: number) => number): number {
    if (this.lies) return 0;
    let hard = 0;
    for (this.rest += Math.min(delta, 0.1); this.rest >= STEP; this.rest -= STEP) hard = Math.max(hard, this.tick(height));
    this.calm = this.speed.lengthSq() + this.spin.lengthSq() * 0.3 < 0.09 ? this.calm + delta : 0;
    this.lies = this.calm > 0.3;
    return hard;
  }

  /** Turns a push at one of its corners into spin. */
  private eased(vector: THREE.Vector3): THREE.Vector3 {
    turned.copy(this.turn).invert();
    return vector.applyQuaternion(turned).multiply(this.light).applyQuaternion(this.turn);
  }

  private tick(height: (x: number, z: number) => number): number {
    const { at, turn, speed, spin, half } = this;
    let hard = 0, deepest = 0;
    speed.y -= G * STEP;
    const floors = CORNERS.map((corner) => { arm.copy(corner).multiply(half).applyQuaternion(turn); return height(at.x + arm.x, at.z + arm.z); });
    for (let round = 0; round < 3; round++) CORNERS.forEach((corner, i) => {
      arm.copy(corner).multiply(half).applyQuaternion(turn);
      const deep = floors[i] - (at.y + arm.y);
      if (deep <= 0) return;
      deepest = Math.max(deepest, deep);
      // How fast this corner goes down, and along the ground.
      slide.crossVectors(spin, arm).add(speed);
      if (!round) hard = Math.max(hard, -slide.y);
      const weight = (way: THREE.Vector3) => 1 + this.eased(one.crossVectors(arm, way)).cross(arm).dot(way);
      const back = slide.y < -1.2 && !round ? this.bounces : 0, up = Math.max(0, -slide.y * (1 + back) + Math.min(0.8, deep * 6)) / weight(push.set(0, 1, 0));
      if (up <= 0) return;
      const give = (way: THREE.Vector3, much: number) => { speed.addScaledVector(way, much); spin.add(this.eased(twist.crossVectors(arm, way)).multiplyScalar(much)); };
      give(push, up);
      slide.y = 0;
      const fast = slide.length();
      if (fast > 1e-4) { push.copy(slide).multiplyScalar(-1 / fast); give(push, Math.min(GRIP * up, fast / weight(push))); }
    });
    at.addScaledVector(speed, STEP);
    if (deepest > 0.004) at.y += (deepest - 0.004) * 0.25;
    const fast = spin.length();
    if (fast > 1e-5) turn.premultiply(turned.setFromAxisAngle(one.copy(spin).divideScalar(fast), fast * STEP)).normalize();
    spin.multiplyScalar(1 - 0.35 * STEP);
    return hard;
  }
}
