import type { Ground, Spot } from "./ground";

/** Somebody else on the ground, whom nobody walks through. */
export interface Body { x: number; z: number; vx: number; vz: number }
export interface Route {
  /** Places to go to one after another, x and z in metres. They stand at the first one now. */
  points: readonly Spot[];
  /** What happens at the last one: walk back, go round again, or stay. */
  ends: "back" | "round" | "stop";
}

/** Metres between the middles of two people who pass shoulder to shoulder. */
const APART = 0.62;
/** How far ahead people look out for each other, in metres. */
const SIGHT = 5;
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const turnTo = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** Someone who walks: along their route, or here and there around the place they live. */
export class Stroller implements Body {
  vx = 0;
  vz = 0;
  /** Radians, facing +z at 0. */
  heading: number;
  speed = 0;
  private way: Spot[] = [];
  private rest: number;
  private stop = 1;
  private step = 1;
  private stuck = 0;

  constructor(public x: number, public z: number, heading: number, private pace: number, private route: Route | null, private random: () => number) {
    this.heading = heading;
    // Not everybody sets off at the same moment.
    this.rest = route ? 0.4 : random() * 5;
  }

  /** Whether they stand at the last place of their route. */
  get arrived(): boolean { return this.stop < 0 && !this.way.length && this.speed === 0; }

  /** Slows down and stands, for as long as this is called instead of `walk`. */
  wait(delta: number) {
    this.speed *= Math.exp(-delta * 6);
    if (this.speed < 0.05) this.speed = 0;
    this.vx = this.vz = 0;
  }

  /** The next place to walk to, or null to stay. */
  private aim(ground: Ground, home: Spot): Spot | null {
    if (this.route) {
      const { points, ends } = this.route, last = points.length - 1;
      if (last < 1 || this.stop < 0) return null;
      const to = points[this.stop];
      this.rest = 0;
      if (this.stop + this.step > last || this.stop + this.step < 0) {
        if (ends === "stop") { this.stop = -1; return to; }
        // They look around for a moment before they turn back.
        if (ends === "back") { this.step = -this.step; this.rest = 1.5 + this.random() * 2; }
        else this.stop = -this.step;
      }
      this.stop += this.step;
      return to;
    }
    for (let tries = 0; tries < 6; tries++) {
      const turn = this.random() * Math.PI * 2, far = 12 + this.random() * 45, to = ground.near([home[0] + Math.sin(turn) * far, home[1] + Math.cos(turn) * far], 8);
      // Pavements and paths are nicer to end up on than somebody's lawn.
      if (to && Math.hypot(to[0] - this.x, to[1] - this.z) > 6 && (ground.paved(...to) || tries > 3)) return to;
    }
    return null;
  }

  /** Walks for a moment, round whoever is in the way. */
  walk(delta: number, ground: Ground, home: Spot, others: Iterable<Body>) {
    if (!this.way.length) {
      this.rest -= delta;
      if (this.rest <= 0) {
        this.rest = 3 + this.random() * 9;
        const to = this.aim(ground, home), way = to && ground.way([this.x, this.z], to);
        this.way = way ? way.slice(1) : [];
        if (!way) this.rest = Math.max(this.rest, 1);
      }
    }
    let wish = 0, toward = this.heading;
    if (this.way.length) {
      const [x, z] = this.way[0], left = Math.hypot(x - this.x, z - this.z);
      toward = Math.atan2(x - this.x, z - this.z);
      wish = this.pace;
      // Slows down for sharp corners and before stopping.
      if (this.way.length === 1) wish *= clamp(left / 0.9, 0.25, 1);
      if (left < (this.way.length === 1 ? 0.18 : 0.5)) this.way.shift();
      const goX = Math.sin(toward) * this.pace, goZ = Math.cos(toward) * this.pace;
      let aside = 0;
      for (const other of others) {
        if (other === this) continue;
        const dx = other.x - this.x, dz = other.z - this.z, away = Math.hypot(dx, dz);
        if (away > SIGHT) continue;
        // How close the two will come, and how soon, if both go on like this.
        const vx = goX - other.vx, vz = goZ - other.vz, closing = vx * vx + vz * vz, soon = closing > 0.01 ? (dx * vx + dz * vz) / closing : -1;
        if (soon <= 0 || soon > 3) continue;
        const missX = dx - vx * soon, missZ = dz - vz * soon, miss = Math.hypot(missX, missZ);
        if (miss > APART * 1.5) continue;
        // Past whoever is on one side already, and otherwise everyone to their right, so two who meet don't dance from side to side.
        const side = missX * Math.cos(toward) - missZ * Math.sin(toward), near = (1 - soon / 3) * (1 - miss / (APART * 1.5) + 0.35);
        aside += (side > 0.12 ? -1 : side < -0.12 ? 1 : -1) * near * 1.5;
        if (away < APART * 1.6) wish *= 0.6;
      }
      toward += clamp(aside, -1.1, 1.1);
      wish *= clamp(1.25 - Math.abs(turnTo(this.heading, toward)) * 0.9, 0.12, 1);
    }
    const turn = turnTo(this.heading, toward);
    this.heading += clamp(turn, -delta * 4.2, delta * 4.2) * (this.way.length ? 1 : 0);
    this.speed += (wish - this.speed) * (1 - Math.exp(-delta * 5));
    if (this.speed < 0.03) this.speed = 0;
    const fromX = this.x, fromZ = this.z;
    let stepX = Math.sin(this.heading) * this.speed * delta, stepZ = Math.cos(this.heading) * this.speed * delta;
    // Nobody pushes through anybody. What is left of the step goes round them.
    for (const other of others) {
      if (other === this) continue;
      const dx = other.x - this.x, dz = other.z - this.z, away = Math.hypot(dx, dz) || 1, into = (stepX * dx + stepZ * dz) / away;
      if (into <= 0 || away - into >= APART) continue;
      stepX -= (dx / away) * into;
      stepZ -= (dz / away) * into;
    }
    // Slides along whatever it can't go through.
    const nextX = this.x + stepX, nextZ = this.z + stepZ, held = !ground.open(this.x, this.z);
    if (held || ground.open(nextX, this.z)) this.x = nextX;
    if (held || ground.open(this.x, nextZ)) this.z = nextZ;
    if (delta > 0) { this.vx = (this.x - fromX) / delta; this.vz = (this.z - fromZ) / delta; }
    // Whoever gets nowhere for a while looks for another way.
    const moving = this.way.length && Math.hypot(this.vx, this.vz) < this.pace * 0.2;
    this.stuck = moving ? this.stuck + delta : 0;
    if (this.stuck > 2.5) {
      const goal = this.way.at(-1)!;
      this.way = ground.way([this.x, this.z], goal)?.slice(1) ?? [];
      this.stuck = 0;
    }
  }
}
