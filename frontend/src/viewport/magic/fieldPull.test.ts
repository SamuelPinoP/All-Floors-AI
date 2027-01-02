import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FieldPull, LEAST_LONG, longAt, MOST_LONG, type Pulled } from "./fieldPull";

const spot = { x: 0, z: 0, ahead: { x: 0, z: -1 } };
const eye = (from: [number, number, number], to: [number, number, number]) => new THREE.Ray(new THREE.Vector3(...from), new THREE.Vector3(...to).sub(new THREE.Vector3(...from)).normalize());

describe("how long a field is when its end is pulled", () => {
  it("follows the line of sight along the field, from above, from the side and from behind", () => {
    expect(longAt(eye([0, 60, -20], [0, 1, -42]), spot, 1)).toBe(42);
    expect(longAt(eye([30, 5, -10], [0, 1, -25]), spot, 1)).toBe(25);
    expect(longAt(eye([2, 12, 10], [0, 1, -80]), spot, 1)).toBeCloseTo(80, -1);
  });

  it("stays within what a field can be, and says nothing when nobody could tell", () => {
    expect(longAt(eye([30, 5, 10], [0, 1, 20]), spot, 1)).toBe(LEAST_LONG);
    expect(longAt(eye([900, 5, -900], [0, 1, -900]), spot, 1)).toBe(MOST_LONG);
    expect(longAt(eye([0, 1, 10], [0, 1, -10]), spot, 1)).toBeNull();
    expect(longAt(eye([30, 5, -10], [60, 9, -10]), spot, 1)).toBeNull();
  });
});

describe("the knob at the end of a field", () => {
  const W = 800, H = 600, camera = new THREE.PerspectiveCamera(50, W / H, 0.1, 1000);
  camera.position.set(40, 30, -20);
  camera.lookAt(0, 1, -20);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  /** Where a place in the world is on the screen. */
  const seen = (x: number, y: number, z: number) => { const at = new THREE.Vector3(x, y, z).project(camera); return { clientX: (at.x + 1) / 2 * W, clientY: (1 - at.y) / 2 * H }; };
  let canvas: EventTarget & { style: { cursor: string } }, field: Pulled, said: [number, boolean][], held: boolean[], pull: FieldPull;
  const send = (type: string, at: { clientX: number; clientY: number }) => { const event = Object.assign(new Event(type, { cancelable: true }), { button: 0, pointerId: 1, ...at }); canvas.dispatchEvent(event); };

  beforeEach(() => {
    vi.stubGlobal("window", new EventTarget());
    canvas = Object.assign(new EventTarget(), { style: { cursor: "" }, getBoundingClientRect: () => ({ left: 0, top: 0, width: W, height: H }), setPointerCapture() {}, releasePointerCapture() {}, hasPointerCapture: () => true });
    field = { spot, knob: new THREE.Vector3(0, 1, -30), long: 30, lit: false };
    said = []; held = [];
    pull = new FieldPull(canvas as unknown as HTMLCanvasElement, camera, { field: () => field, pull: (...how) => said.push(how), hold: (on) => held.push(on), note: () => {} });
  });
  afterEach(() => { pull.dispose(); vi.unstubAllGlobals(); });

  it("changes the length while it's pulled and saves it once at the end", () => {
    const turned = vi.fn();
    canvas.addEventListener("pointerdown", turned);
    send("pointermove", seen(0, 1, -30));
    expect(field.lit).toBe(true);
    send("pointerdown", seen(0, 1, -30));
    send("pointermove", seen(0, 1, -36));
    send("pointermove", seen(0, 1, -44));
    send("pointerup", seen(0, 1, -44));
    expect(turned).not.toHaveBeenCalled();
    expect(said[0]).toEqual([36, false]);
    expect(said.at(-1)).toEqual([44, true]);
    expect(said.filter(([, done]) => done)).toHaveLength(1);
    expect(held).toEqual([true, false]);
  });

  it("leaves a press beside it to the view, and goes back with Escape", () => {
    const turned = vi.fn();
    canvas.addEventListener("pointerdown", turned);
    send("pointerdown", seen(0, 1, -10));
    expect(turned).toHaveBeenCalledOnce();
    expect(pull.holding).toBe(false);
    send("pointerdown", seen(0, 1, -30));
    send("pointermove", seen(0, 1, -44));
    window.dispatchEvent(Object.assign(new Event("keydown"), { key: "Escape" }));
    expect(said.at(-1)).toEqual([30, true]);
    expect(pull.holding).toBe(false);
  });
});
