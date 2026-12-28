import * as THREE from "three";
import type { FieldSpot } from "./fieldPreview";

export const LEAST_LONG = 3, MOST_LONG = 300;
/** Pixels from the knob within which a press takes hold of it. */
const NEAR = 24;

/** How long a field is when its far end is pulled to where a line of sight meets the height of the knob. Null when it never does. */
export function longAt(eye: THREE.Ray, { x, z, ahead }: FieldSpot, height: number): number | null {
  const way = new THREE.Vector3(ahead.x, 0, ahead.z), foot = new THREE.Vector3(x, height, z);
  // The point of the field's own line that is nearest to the line of sight, so it works from above and from the side.
  const between = foot.clone().sub(eye.origin), b = way.dot(eye.direction), d = way.dot(between), e = eye.direction.dot(between), under = 1 - b * b;
  if (under < 1e-4) return null;
  const far = (b * e - d) / under;
  if (eye.direction.dot(foot.addScaledVector(way, far).sub(eye.origin)) <= 0) return null;
  return Math.min(MOST_LONG, Math.max(LEAST_LONG, Math.round(far)));
}

/** What the field in the world gives the pointer to hold. */
export interface Pulled { spot: FieldSpot; /** Where the knob is. */ knob: THREE.Vector3; long: number; lit: boolean }
interface Hooks { field: () => Pulled | null; pull: (long: number, done: boolean) => void; hold: (on: boolean) => void; note: (note: string | null) => void }

/** Pulls the length of a field spell at its far end, with a mouse, a pen or a finger. */
export class FieldPull {
  private ray = new THREE.Raycaster();
  private from: { id: number; long: number; now: number; off: number } | null = null;

  constructor(private canvas: HTMLCanvasElement, private camera: THREE.PerspectiveCamera, private hooks: Hooks) {
    // Before the view's own listeners, which would turn the camera.
    canvas.addEventListener("pointerdown", this.down, true);
    canvas.addEventListener("pointermove", this.move, true);
    canvas.addEventListener("pointerup", this.up, true);
    canvas.addEventListener("pointercancel", this.stop, true);
    window.addEventListener("keydown", this.key, true);
  }

  get holding() { return this.from !== null; }

  private near(event: PointerEvent, knob: THREE.Vector3): boolean {
    const rect = this.canvas.getBoundingClientRect(), spot = knob.clone().project(this.camera);
    return spot.z < 1 && Math.hypot(rect.left + (spot.x + 1) / 2 * rect.width - event.clientX, rect.top + (1 - spot.y) / 2 * rect.height - event.clientY) < NEAR;
  }

  private at(event: PointerEvent, field: Pulled): number | null {
    const rect = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2), this.camera);
    return longAt(this.ray.ray, field.spot, field.knob.y);
  }

  private down = (event: PointerEvent) => {
    const field = this.hooks.field();
    if (!field || event.button !== 0 || !this.near(event, field.knob)) return;
    event.stopImmediatePropagation();
    // The knob stays where it was under the pointer, instead of jumping to its middle.
    this.from = { id: event.pointerId, long: field.long, now: field.long, off: field.long - (this.at(event, field) ?? field.long) };
    this.canvas.setPointerCapture(event.pointerId);
    this.hooks.hold(true);
    this.hooks.note(`${field.long} m long`);
  };

  private move = (event: PointerEvent) => {
    const field = this.hooks.field();
    if (!this.from || !field) {
      const near = Boolean(field && this.near(event, field.knob));
      if (field && field.lit !== near) { field.lit = near; this.canvas.style.cursor = near ? "grab" : ""; }
      return;
    }
    event.stopImmediatePropagation();
    const at = this.at(event, field);
    if (event.pointerId !== this.from.id || at === null) return;
    const long = Math.min(MOST_LONG, Math.max(LEAST_LONG, at + this.from.off));
    if (long === this.from.now) return;
    this.from.now = long;
    this.hooks.pull(long, false);
    this.hooks.note(`${long} m long`);
  };

  private up = (event: PointerEvent) => {
    if (!this.from || event.pointerId !== this.from.id) return;
    event.stopImmediatePropagation();
    const { long, now } = this.from;
    this.end();
    if (now !== long) this.hooks.pull(now, true);
  };

  /** Gives it up: the field is as long as it was. */
  private stop = () => {
    if (!this.from) return;
    const { long } = this.from;
    this.end();
    this.hooks.pull(long, true);
  };

  private key = (event: KeyboardEvent) => { if (event.key === "Escape" && this.from) { event.stopImmediatePropagation(); this.stop(); } };

  private end() {
    if (this.from && this.canvas.hasPointerCapture?.(this.from.id)) this.canvas.releasePointerCapture(this.from.id);
    this.from = null;
    this.canvas.style.cursor = "";
    this.hooks.hold(false);
    this.hooks.note(null);
  }

  dispose() {
    this.canvas.removeEventListener("pointerdown", this.down, true);
    this.canvas.removeEventListener("pointermove", this.move, true);
    this.canvas.removeEventListener("pointerup", this.up, true);
    this.canvas.removeEventListener("pointercancel", this.stop, true);
    window.removeEventListener("keydown", this.key, true);
  }
}
