import * as THREE from "three";
import type { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { between, type View } from "./cameraPath";

const TURN = 0.0024, STEEPEST = 1.5, FAST = 4, GLIDE_MS = 650;
/** Metres a second. */
const SLOWEST = 1, FASTEST = 400;
/** The shares of a world's width that a flight covers in a second at most, and that it goes away from the middle. Beyond is only haze. */
const DASH = 0.3, AWAY = 2.2;
/** Orbiting stays above the horizon. Looking up is for flying. */
const HORIZON = Math.PI * 0.497;
const KEYS = new Set(["w", "a", "s", "d", "q", "e", "shift"]);

/** Which way the held keys fly: to the right, up and ahead, each from -1 to 1. */
export function heading(keys: ReadonlySet<string>): [number, number, number] {
  const way = (one: string, other: string) => Number(keys.has(one)) - Number(keys.has(other));
  const wanted = [way("d", "a"), way("e", "q"), way("w", "s")], length = Math.hypot(...wanted) || 1;
  return wanted.map((value) => value / length) as [number, number, number];
}

/** The highest speed in a world this wide: out of a small one, a jet would be gone in a second. */
export const topSpeed = (size: number) => Math.min(FASTEST, Math.max(60, size * DASH));

export const faster = (speed: number, wheel: number, most = FASTEST) => Math.min(most, Math.max(SLOWEST, speed * 1.2 ** -Math.sign(wheel)));

interface Hooks {
  /** Whether the view may be steered now. */
  ready: () => boolean;
  /** How wide the world is, in metres. */
  size: () => number;
  /** The lowest the camera may be at a place. */
  lowest: (x: number, z: number) => number;
  /** How far away the thing in the middle of the view is. */
  ahead: () => number | null;
  onNote: (note: string | null) => void;
  /** The right button was pressed and let go without looking around. */
  onClick: (clientX: number, clientY: number) => void;
}

/**
 * Moves the camera the way game engines do: hold the right button to look around,
 * and W A S D, Q and E to fly. Also glides to a view instead of jumping there.
 */
export class Steering {
  private keys = new Set<string>();
  /** Whether this asked to hold the pointer. Play and other uses of the same canvas ask for themselves. */
  private asked = false;
  private pointer: number | null = null;
  private speed = 20;
  private strayed = 0;
  /** How fast the mouse turns the view, next to 1. */
  mouse = 1;
  private velocity = new THREE.Vector3();
  private glide: { from: View; to: View; start: number } | null = null;

  constructor(private camera: THREE.PerspectiveCamera, private controls: OrbitControls, private element: HTMLElement, private hooks: Hooks) {
    controls.maxPolarAngle = HORIZON;
    controls.minDistance = 1;
    controls.maxDistance = 4000;
    controls.zoomToCursor = true;
    this.setBrushing(false);
    element.addEventListener("pointerdown", this.onDown);
    element.addEventListener("pointermove", this.onMove);
    for (const name of ["pointerup", "pointercancel", "lostpointercapture"] as const) element.addEventListener(name, this.onUp);
    element.ownerDocument?.addEventListener("pointerlockchange", this.onLock);
    element.addEventListener("wheel", this.onWheel, { passive: false });
    element.addEventListener("contextmenu", this.onMenu);
    window.addEventListener("keydown", this.onKeyDown, true);
    window.addEventListener("keyup", this.onKeyUp, true);
    window.addEventListener("blur", this.stop);
  }

  /** With a brush out, the left button paints instead of turning the view. */
  setBrushing(on: boolean) {
    this.controls.mouseButtons = { LEFT: on ? null : THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: null };
  }

  get flying() { return this.pointer !== null; }

  /** Goes to a view: gliding, or at once when Windows shows fewer animations. */
  go(view: View) {
    this.stop();
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) this.arrive(view);
    else this.glide = { from: [this.camera.position.toArray(), this.controls.target.toArray()], to: view, start: performance.now() };
    if (this.glide) this.controls.maxPolarAngle = Math.PI;
  }

  /** Stays where it is, or at the end of a glide. */
  settle() {
    this.stop();
    if (this.glide) this.arrive(this.glide.to);
  }

  /** One frame. Orbiting waits while this returns true. */
  update(seconds: number): boolean {
    if (this.glide) {
      const part = Math.min(1, (performance.now() - this.glide.start) / GLIDE_MS);
      if (part === 1) this.arrive(this.glide.to);
      else this.place(between(this.glide.from, this.glide.to, part));
      return false;
    }
    if (!this.flying) return false;
    const [right, up, ahead] = heading(this.keys);
    const wanted = new THREE.Vector3(right, 0, -ahead).applyQuaternion(this.camera.quaternion);
    wanted.y += up;
    wanted.multiplyScalar(this.pace);
    this.velocity.lerp(wanted, 1 - Math.exp(-seconds * 12));
    const { position } = this.camera, before = position.clone(), end = this.hooks.size() * AWAY;
    position.addScaledVector(this.velocity, seconds);
    // Only a view that is still near stops there; one that was put further away may come back.
    const out = Math.hypot(position.x, position.z), was = Math.max(end, Math.hypot(before.x, before.z));
    if (out > was) { position.x *= was / out; position.z *= was / out; }
    position.y = Math.min(position.y, Math.max(end, before.y));
    const step = position.clone().sub(before);
    const under = this.hooks.lowest(position.x, position.z) - position.y;
    if (under > 0) { position.y += under; step.y += under; }
    this.controls.target.add(step);
    return true;
  }

  dispose() {
    this.stop();
    this.element.removeEventListener("pointerdown", this.onDown);
    this.element.removeEventListener("pointermove", this.onMove);
    for (const name of ["pointerup", "pointercancel", "lostpointercapture"] as const) this.element.removeEventListener(name, this.onUp);
    this.element.ownerDocument?.removeEventListener("pointerlockchange", this.onLock);
    this.element.removeEventListener("wheel", this.onWheel);
    this.element.removeEventListener("contextmenu", this.onMenu);
    window.removeEventListener("keydown", this.onKeyDown, true);
    window.removeEventListener("keyup", this.onKeyUp, true);
    window.removeEventListener("blur", this.stop);
  }

  private arrive(view: View) {
    this.glide = null;
    // A view that looks up, into a tree or at a tower, stays as it is.
    const [[x, y, z], [tx, ty, tz]] = view, far = Math.hypot(tx - x, ty - y, tz - z);
    this.controls.maxPolarAngle = far ? Math.max(HORIZON, Math.acos((y - ty) / far) + 0.001) : HORIZON;
    this.place(view);
  }

  private place([camera, target]: View) {
    this.camera.position.set(...camera);
    this.controls.target.set(...target);
    this.controls.update();
  }

  private stop = () => {
    if (!this.flying) return;
    this.pointer = null;
    this.keys.clear();
    this.velocity.set(0, 0, 0);
    this.element.style.cursor = "";
    if (this.asked && this.locked) this.element.ownerDocument.exitPointerLock();
    this.controls.enableZoom = true;
    this.hooks.onNote(null);
    // Turn around what is in view now, and keep looking up if that is where the flight ended.
    const way = this.controls.target.clone().sub(this.camera.position), far = way.length();
    this.controls.target.copy(this.camera.position).addScaledVector(way, Math.max(2, this.hooks.ahead() ?? Math.min(far, 60)) / far);
    this.controls.maxPolarAngle = Math.max(HORIZON, Math.acos(-way.y / far) + 0.001);
  };

  private onDown = (event: PointerEvent) => {
    this.glide = null;
    if (event.button !== 2 || this.flying || !this.hooks.ready()) return;
    this.pointer = event.pointerId;
    this.strayed = 0;
    this.controls.enableZoom = false;
    this.element.setPointerCapture(event.pointerId);
  };

  private onMove = (event: PointerEvent) => {
    if (event.pointerId !== this.pointer) return;
    if (!(event.buttons & 2)) return this.stop();
    this.strayed += Math.abs(event.movementX) + Math.abs(event.movementY);
    if (this.strayed < 5) return;
    if (this.element.style.cursor !== "none") {
      this.element.style.cursor = "none";
      // A free pointer stops at the edge of the screen, and the turn with it. Where it can't be held, that is still so.
      this.asked = true;
      try { void Promise.resolve(this.element.requestPointerLock?.()).catch(() => { this.asked = false; }); } catch { this.asked = false; }
    }
    const way = this.controls.target.clone().sub(this.camera.position), far = way.length();
    const turn = Math.atan2(way.x, way.z) - event.movementX * TURN * this.mouse;
    const rise = Math.min(STEEPEST, Math.max(-STEEPEST, Math.asin(way.y / far) - event.movementY * TURN * this.mouse));
    this.controls.target.copy(this.camera.position)
      .add(way.set(Math.sin(turn) * Math.cos(rise), Math.sin(rise), Math.cos(turn) * Math.cos(rise)).multiplyScalar(far));
    this.camera.lookAt(this.controls.target);
  };

  private get locked() { return Boolean(this.element.ownerDocument) && this.element.ownerDocument.pointerLockElement === this.element; }

  /** Esc or another window lets the pointer go. A hold that comes after the button was let go isn't wanted any more. */
  private onLock = () => {
    if (!this.asked) return;
    if (this.locked && this.flying) return;
    this.asked = false;
    if (this.locked) this.element.ownerDocument.exitPointerLock();
    else this.stop();
  };

  private onUp = (event: PointerEvent) => {
    if (event.pointerId !== this.pointer) return;
    // Holding the pointer takes the capture away by itself.
    if (event.type === "lostpointercapture" && this.locked) return;
    this.stop();
    if (event.type === "pointerup" && this.strayed < 5) this.hooks.onClick(event.clientX, event.clientY);
  };

  private onWheel = (event: WheelEvent) => {
    this.glide = null;
    if (!this.flying) return;
    event.preventDefault();
    this.speed = faster(this.speed, event.deltaY, topSpeed(this.hooks.size()));
    this.say();
  };

  private onMenu = (event: Event) => event.preventDefault();

  private onKeyDown = (event: KeyboardEvent) => {
    const key = event.key.toLowerCase();
    if (!this.flying || !KEYS.has(key) || event.ctrlKey || event.metaKey) return;
    // W, E and R choose the handles when the view isn't flying.
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat) { this.keys.add(key); this.strayed = Infinity; this.say(); }
  };

  private onKeyUp = (event: KeyboardEvent) => { this.keys.delete(event.key.toLowerCase()); };

  /** How fast it goes now, in metres a second. */
  private get pace() { return Math.min(topSpeed(this.hooks.size()), this.speed * (this.keys.has("shift") ? FAST : 1)); }

  private say() {
    this.hooks.onNote(`Flying at ${Math.round(this.pace)} m/s. The wheel changes the speed.`);
  }
}
