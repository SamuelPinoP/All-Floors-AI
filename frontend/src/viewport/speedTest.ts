import * as THREE from "three";
import type { QualityLevel } from "./quality";

export interface SpeedResult {
  level: QualityLevel;
  width: number;
  height: number;
  /** Frames per second on average, and in the slowest hundredth of the frames. The screen's own rate is the ceiling. */
  fps: number;
  slowest: number;
  /** The longest that one picture stood still, in milliseconds. An average hides it, but people feel it. */
  longest: number;
  /** Milliseconds the graphics card worked on a frame: the middle one and the slowest twentieth. Null where the browser doesn't tell. */
  gpu: number | null;
  gpuSlow: number | null;
  frames: number;
  triangles: number;
  calls: number;
}

/** Seconds of a test: once around the world, right across it while looking about, then a look around at eye height. */
export const TEST_SECONDS = 15;
/** Frames at the start that don't count: shaders and pictures are still being made. */
const WARM_UP = 1.5;

/** A picture that stands longer than this, in milliseconds, is felt as a stutter: two turns of a screen with 60 pictures a second. */
const STILL = 34;

const at = (sorted: number[], share: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];

export function summary(frames: number[], gpu: number[]): Pick<SpeedResult, "fps" | "slowest" | "longest" | "gpu" | "gpuSlow" | "frames"> {
  const times = [...frames].sort((a, b) => a - b), work = [...gpu].sort((a, b) => a - b), total = times.reduce((sum, time) => sum + time, 0);
  const slow = times.slice(Math.floor(times.length * 0.99)), round = (value: number) => Math.round(value * 10) / 10;
  return {
    frames: times.length,
    fps: total ? round(times.length * 1000 / total) : 0,
    slowest: slow.length ? round(slow.length * 1000 / slow.reduce((sum, time) => sum + time, 0)) : 0,
    longest: times.length ? Math.round(times[times.length - 1]) : 0,
    gpu: work.length ? round(at(work, 0.5)) : null,
    gpuSlow: work.length ? round(at(work, 0.95)) : null,
  };
}

/** What a result means for playing, in a sentence. */
export function verdict({ fps, slowest, longest, level }: Pick<SpeedResult, "fps" | "slowest" | "longest" | "level">): { tone: "good" | "plain" | "warn"; text: string } {
  if (fps >= 55 && slowest >= 30 && longest <= STILL) return { tone: "good", text: "This world is smooth on this PC." };
  if (fps >= 55) return { tone: "plain", text: `This world is fast on this PC, but the picture stands still for up to ${longest} ms now and then.` };
  if (fps >= 30) return { tone: "plain", text: "This world is playable on this PC, with some slower moments." };
  return { tone: "warn", text: level === "low" ? "This world is heavy for this PC, even at the lowest picture quality." : "This world is heavy for this PC. A lower picture quality will make it smoother." };
}

/** Where the camera is after a share of the test. The same world always gets the same flight. */
export function flight(share: number, from: THREE.Vector3, target: THREE.Vector3, spot: { x: number; y: number; z: number; yaw: number }) {
  if (share < 0.35) {
    const turn = share / 0.35 * Math.PI * 2, arm = from.clone().sub(target).applyAxisAngle(new THREE.Vector3(0, 1, 0), turn);
    // In towards the middle and out again.
    arm.multiplyScalar(1 - 0.45 * Math.sin(turn / 2) ** 2);
    return { position: target.clone().add(arm), target: target.clone() };
  }
  if (share < 0.7) {
    // As people fly with the right button held: straight across, looking left and right on the way.
    const way = (share - 0.35) / 0.35, across = from.clone().sub(target), ahead = Math.atan2(-across.x, -across.z);
    const position = target.clone().addScaledVector(across, 1 - way * 2), yaw = ahead + Math.sin(way * Math.PI * 6) * 1.6;
    position.y = target.y + Math.max(12, across.y * 0.6);
    return { position, target: position.clone().add(new THREE.Vector3(Math.sin(yaw) * 60, -14, Math.cos(yaw) * 60)) };
  }
  const yaw = spot.yaw + (share - 0.7) / 0.3 * Math.PI * 2, position = new THREE.Vector3(spot.x, spot.y + 1.75, spot.z);
  return { position, target: position.clone().add(new THREE.Vector3(-Math.sin(yaw) * 10, -0.6, -Math.cos(yaw) * 10)) };
}

interface TimerExtension { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number }

/** Asks the graphics card how long it worked on each frame. Answers come a few frames later. */
export class GpuClock {
  readonly times: number[] = [];
  private extension: TimerExtension | null;
  private waiting: WebGLQuery[] = [];
  private open = false;

  constructor(private gl: WebGL2RenderingContext) {
    this.extension = gl.getExtension("EXT_disjoint_timer_query_webgl2") as TimerExtension | null;
  }

  begin() {
    const query = this.extension && this.waiting.length < 8 ? this.gl.createQuery() : null;
    if (!query) return;
    this.gl.beginQuery(this.extension!.TIME_ELAPSED_EXT, query);
    this.waiting.push(query);
    this.open = true;
  }

  end() {
    if (this.open) this.gl.endQuery(this.extension!.TIME_ELAPSED_EXT);
    this.open = false;
    while (this.waiting.length && this.gl.getQueryParameter(this.waiting[0], this.gl.QUERY_RESULT_AVAILABLE)) {
      const query = this.waiting.shift()!;
      // Something else took the card away, such as a change of clock speed: that time is worth nothing.
      if (!this.gl.getParameter(this.extension!.GPU_DISJOINT_EXT)) this.times.push(this.gl.getQueryParameter(query, this.gl.QUERY_RESULT) / 1e6);
      this.gl.deleteQuery(query);
    }
  }

  dispose() {
    for (const query of this.waiting) this.gl.deleteQuery(query);
    this.waiting = [];
  }
}

/** One run over the world on screen. */
export class SpeedTest {
  private frames: number[] = [];
  private started: number | null = null;
  private last = 0;
  private clock: GpuClock;

  constructor(gl: WebGL2RenderingContext, private onDone: (result: ReturnType<typeof summary> | null) => void, readonly seconds = TEST_SECONDS) { this.clock = new GpuClock(gl); }

  /** Call before a frame is drawn, with the time in milliseconds. Returns how far the test is, from 0 to 1. */
  begin(now: number): number {
    if (this.started === null) this.started = now;
    else if (now - this.started > WARM_UP * 1000) this.frames.push(now - this.last);
    else this.clock.times.length = 0;
    this.last = now;
    this.clock.begin();
    return Math.min(1, Math.max(0, (now - this.started) / 1000 - WARM_UP) / this.seconds);
  }

  /** Call after the frame. Returns false when that was the last one. */
  end(): boolean {
    this.clock.end();
    if (this.started === null || this.last - this.started < (WARM_UP + this.seconds) * 1000) return true;
    this.clock.dispose();
    this.onDone(summary(this.frames, this.clock.times));
    return false;
  }

  cancel() {
    this.clock.dispose();
    this.onDone(null);
  }
}
