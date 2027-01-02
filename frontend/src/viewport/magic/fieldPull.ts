import * as THREE from "three";
import type { FieldShape } from "../../engine/fields";
import { fit, pulledTo, type Knob, type Side } from "./fieldFrame";

/** Pixels from a knob within which a press takes hold of it. */
const NEAR = 24;
const SAYS: Record<Side, string> = { long: "long", wide: "wide", high: "high" };
/** What one side of a field measures, in words. */
export const sizeSaid = ({ outline = "line" }: Pick<FieldShape, "outline">, side: Side, size: number) => `${size} m ${side === "long" && (outline === "ring" || outline === "dome") ? "across" : side === "wide" && (outline === "ring" || outline === "wall") ? "thick" : SAYS[side]}`;

/** What the field in the world gives the pointer to hold. */
export interface Pulled { shape: FieldShape; knobs: readonly Knob[]; /** The one that the pointer is over. */ lit: Side | null }
interface Hooks { field: () => Pulled | null; pull: (side: Side, size: number, done: boolean) => void; hold: (on: boolean) => void; note: (note: string | null) => void }

/** Pulls a field spell longer, wider and higher at its knobs, with a mouse, a pen or a finger. */
export class FieldPull {
  private ray = new THREE.Raycaster();
  private from: { id: number; knob: Knob; was: number; now: number; off: number } | null = null;

  constructor(private canvas: HTMLCanvasElement, private camera: THREE.PerspectiveCamera, private hooks: Hooks) {
    // Before the view's own listeners, which would turn the camera.
    canvas.addEventListener("pointerdown", this.down, true);
    canvas.addEventListener("pointermove", this.move, true);
    canvas.addEventListener("pointerup", this.up, true);
    canvas.addEventListener("pointercancel", this.stop, true);
    window.addEventListener("keydown", this.key, true);
  }

  get holding() { return this.from !== null; }

  /** The knob under the pointer. */
  private near(event: PointerEvent, knobs: readonly Knob[]): Knob | null {
    const rect = this.canvas.getBoundingClientRect();
    let best: Knob | null = null, least = NEAR;
    for (const knob of knobs) {
      const spot = knob.at.clone().project(this.camera), far = Math.hypot(rect.left + (spot.x + 1) / 2 * rect.width - event.clientX, rect.top + (1 - spot.y) / 2 * rect.height - event.clientY);
      if (spot.z < 1 && far < least) { least = far; best = knob; }
    }
    return best;
  }

  private at(event: PointerEvent, knob: Knob): number | null {
    const rect = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2), this.camera);
    return pulledTo(this.ray.ray, knob);
  }

  private down = (event: PointerEvent) => {
    const field = this.hooks.field(), knob = field && event.button === 0 ? this.near(event, field.knobs) : null;
    if (!field || !knob) return;
    event.stopImmediatePropagation();
    // It stays where it was under the pointer, instead of jumping to its middle. Its line stays as well, while the field grows around it.
    const was = field.shape[knob.side];
    this.from = { id: event.pointerId, knob, was, now: was, off: was - (this.at(event, knob) ?? was) };
    this.canvas.setPointerCapture(event.pointerId);
    this.hooks.hold(true);
    this.hooks.note(sizeSaid(field.shape, knob.side, was));
  };

  private move = (event: PointerEvent) => {
    const field = this.hooks.field();
    if (!this.from || !field) {
      const near = field ? this.near(event, field.knobs)?.side ?? null : null;
      if (field && field.lit !== near) { field.lit = near; this.canvas.style.cursor = near ? "grab" : ""; }
      return;
    }
    event.stopImmediatePropagation();
    const { knob } = this.from, at = this.at(event, knob);
    if (event.pointerId !== this.from.id || at === null) return;
    const size = fit(field.shape, knob.side, at + this.from.off);
    if (size === this.from.now) return;
    this.from.now = size;
    this.hooks.pull(knob.side, size, false);
    this.hooks.note(sizeSaid(field.shape, knob.side, size));
  };

  private up = (event: PointerEvent) => {
    if (!this.from || event.pointerId !== this.from.id) return;
    event.stopImmediatePropagation();
    const { knob: { side }, was, now } = this.from;
    this.end();
    if (now !== was) this.hooks.pull(side, now, true);
  };

  /** Gives it up: the field is as large as it was. */
  private stop = () => {
    if (!this.from) return;
    const { knob: { side }, was } = this.from;
    this.end();
    this.hooks.pull(side, was, true);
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
