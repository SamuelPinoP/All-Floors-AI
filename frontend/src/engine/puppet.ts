import { ATTACKS, type Foe } from "./foes";
import type { Pose } from "./tumble";

type Turn = [x: number, y: number, z: number, w: number];
const times = ([ax, ay, az, aw]: Turn, [bx, by, bz, bw]: Turn): Turn => [
  aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz,
];
const about = (axis: 0 | 1 | 2, angle: number): Turn => { const turn: Turn = [0, 0, 0, Math.cos(angle / 2)]; turn[axis] = Math.sin(angle / 2); return turn; };
const ease = (from: number, to: number, value: number) => { const t = Math.min(1, Math.max(0, (value - from) / (to - from))); return t * t * (3 - 2 * t); };

/** Seconds a beaten one takes to fall over, and when it begins to sink into the ground. */
const TOPPLES = 0.75, SINKS = 4.6;

/** Brings a body without joints to life: a chest that hops after the player, a lamp that flies. It is turned and lifted as one piece. */
export class Puppet {
  private time: number;
  /** How far through a hop it is, from 0 to 1. */
  private hop = 0;
  private lean = { ahead: 0, side: 0 };
  private swings = { ahead: 0, side: 0 };
  private turned: number;
  private bank = 0;

  constructor(private foe: Foe) {
    // No two of them move in step.
    this.time = Math.abs(foe.x * 1.7 + foe.z * 2.3) % 7;
    this.turned = foe.turn;
  }

  /** How it stands after `delta` seconds. It feels every hit since the last time. */
  step(delta: number): Pose {
    const { foe } = this, { tall, wide, moves } = foe, sin = Math.sin(foe.turn), cos = Math.cos(foe.turn), still = foe.frozen > 0;
    // A hit throws it back like a spring, seen from itself.
    this.swings.ahead += (foe.shaken.x * sin + foe.shaken.z * cos) * 2.2;
    this.swings.side += (foe.shaken.x * cos - foe.shaken.z * sin) * 2.2;
    foe.shaken.x = foe.shaken.z = 0;
    const steps = Math.max(1, Math.ceil(delta / 0.016)), dt = delta / steps;
    for (let i = 0; i < steps; i++) for (const way of ["ahead", "side"] as const) {
      this.swings[way] = (this.swings[way] - this.lean[way] * 130 * dt) * Math.exp(-dt * 8);
      this.lean[way] = Math.max(-0.5, Math.min(0.5, this.lean[way] + this.swings[way] * dt));
    }
    if (foe.beaten) return this.fall(tall, wide);
    if (!still) this.time += delta * (1 - foe.chill * 0.5);
    const time = this.time, going = Math.min(1, foe.pace / Math.max(0.5, foe.speed)), swerve = Math.atan2(Math.sin(foe.turn - this.turned), Math.cos(foe.turn - this.turned));
    this.turned = foe.turn;
    if (delta > 0) this.bank += (Math.max(-0.5, Math.min(0.5, swerve / delta * 0.16)) - this.bank) * (1 - Math.exp(-delta * 5));
    let up = 0, pitch: number, roll: number, yaw = 0, ahead = 0;
    if (moves === "walk") {
      // No legs, so it hops: it crouches back, flies and comes down on its front edge.
      if (!still) this.hop = going > 0.04 || this.hop > 0.04 ? (this.hop + delta * (1.5 + foe.pace * 0.45) * Math.max(0.5, going)) % 1 : 0;
      const high = Math.min(0.42, 0.10 + tall * 0.13), air = Math.sin(Math.PI * this.hop);
      up = air * high;
      pitch = Math.sin(Math.PI * 2 * this.hop) * -0.16;
      roll = Math.sin(time * 1.3) * 0.015;
    } else if (moves === "crawl") {
      yaw = Math.sin(time * 5.2) * 0.13 * going;
      roll = Math.sin(time * 5.2 + 1.1) * 0.07 * going;
      pitch = Math.sin(time * 10.4) * 0.03 * going;
    } else {
      up = Math.sin(time * (moves === "fly" ? 2.6 : 1.5)) * (moves === "fly" ? 0.16 : 0.09) * Math.min(1.5, 0.6 + tall * 0.3);
      pitch = 0.22 * going + Math.sin(time * 1.1) * 0.03;
      roll = -this.bank + Math.sin(time * 0.83) * 0.04;
    }
    if (foe.doing === "strike") {
      const { how } = foe.attack, { lands, over } = ATTACKS[how], t = foe.since, back = ease(0, lands * 0.75, t) * (1 - ease(lands * 0.82, lands, t)), down = ease(lands * 0.82, lands, t) * (1 - ease(lands + 0.25, over, t));
      pitch += back * -0.42 + down * (how === "strike" ? 0.72 : how === "charge" ? 0.34 : 0.30);
      up += back * 0.10 * tall + down * (how === "strike" ? 0.04 : 0);
      if (how === "strike") ahead = down * Math.min(0.9, 0.25 + wide * 0.3) - back * 0.15;
      if (how === "charge" && t < lands) roll += Math.sin(t * 46) * 0.05 * ease(0, lands, t);
    }
    if (foe.reels > 0) { pitch -= 0.20 * Math.min(1, foe.reels * 2.5); roll += Math.sin(time * 9) * 0.12 * Math.min(1, foe.reels * 2); }
    if (foe.sleeps > 0) { roll += 0.16 + Math.sin(time * 1.1) * 0.03; pitch += 0.10; }
    if (foe.stunned > 0) { roll += Math.sin(time * 71) * 0.06; pitch += Math.sin(time * 83) * 0.05; }
    // It shakes before it breaks out of the ice.
    if (still && foe.frozen < 0.7) roll += Math.sin(foe.frozen * 90) * 0.03 * (1 - foe.frozen / 0.7);
    return this.pose(pitch + this.lean.ahead, yaw, roll + this.lean.side, up, ahead);
  }

  /** It falls over the way the last hit pushed it, lies there and sinks. */
  private fall(tall: number, wide: number): Pose {
    const { since } = this.foe, over = ease(0, TOPPLES, since), bounce = since > TOPPLES ? Math.sin((since - TOPPLES) * 14) * 0.07 * Math.exp(-(since - TOPPLES) * 5) : 0;
    const way = this.lean.ahead < 0 ? -1 : 1, lies = Math.abs(way * (Math.PI / 2) * over ** 1.6 - bounce);
    // Lying down, its side is where its foot was.
    const pose = this.pose(way * lies, 0, this.lean.side * (1 - over), 0, way * tall * 0.3 * over);
    pose.middle[1] = this.foe.y - this.foe.lift * over ** 2 + Math.abs(Math.cos(lies)) * tall / 2 + Math.abs(Math.sin(lies)) * Math.min(wide, tall) * 0.45 - ease(SINKS, SINKS + 2.2, since) * Math.max(tall, wide);
    return pose;
  }

  /** Tips around its foot, like something that stands on the ground. In the air it tips around its middle. */
  private pose(pitch: number, yaw: number, roll: number, up: number, ahead: number): Pose {
    const { foe } = this, turned = times(times(about(1, foe.turn + yaw), about(0, pitch)), about(2, roll)), [x, y, z, w] = turned, half = foe.tall / 2;
    // Where its own upright points now.
    const tip = [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)], hangs = foe.lift > 0.2 ? 1 : 0;
    // On the ground an edge goes down when it tips, so the whole is lifted by that much.
    const edge = hangs ? 0 : (Math.abs(Math.sin(pitch)) * foe.home.size[2] + Math.abs(Math.sin(roll)) * foe.wide) * 0.5 * 0.8;
    return {
      middle: [
        foe.x + (hangs ? 0 : tip[0] * half) + Math.sin(foe.turn) * ahead, foe.y + up + edge + (hangs ? half : tip[1] * half), foe.z + (hangs ? 0 : tip[2] * half) + Math.cos(foe.turn) * ahead,
      ], turned,
    };
  }
}
