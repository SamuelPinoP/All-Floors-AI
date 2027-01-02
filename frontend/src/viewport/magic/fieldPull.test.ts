import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FieldShape } from "../../engine/fields";
import { knobsOf, type Side } from "./fieldFrame";
import { FieldPull, sizeSaid, type Pulled } from "./fieldPull";

const spot = { x: 0, z: 0, ahead: { x: 0, z: -1 } };
const shape: FieldShape = { long: 30, wide: 8, high: 5, darkness: 0.7, stays: 9, blinds: true };

describe("the knobs of a field that is set up", () => {
  const W = 800, H = 600, camera = new THREE.PerspectiveCamera(50, W / H, 0.1, 1000);
  camera.position.set(40, 30, -20);
  camera.lookAt(0, 1, -20);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  /** Where a place in the world is on the screen. */
  const seen = (x: number, y: number, z: number) => { const at = new THREE.Vector3(x, y, z).project(camera); return { clientX: (at.x + 1) / 2 * W, clientY: (1 - at.y) / 2 * H }; };
  let canvas: EventTarget & { style: { cursor: string } }, field: Pulled, said: [Side, number, boolean][], held: boolean[], pull: FieldPull;
  const send = (type: string, at: { clientX: number; clientY: number }) => { const event = Object.assign(new Event(type, { cancelable: true }), { button: 0, pointerId: 1, ...at }); canvas.dispatchEvent(event); };

  beforeEach(() => {
    vi.stubGlobal("window", new EventTarget());
    canvas = Object.assign(new EventTarget(), { style: { cursor: "" }, getBoundingClientRect: () => ({ left: 0, top: 0, width: W, height: H }), setPointerCapture() {}, releasePointerCapture() {}, hasPointerCapture: () => true });
    field = { shape, knobs: knobsOf(shape, spot, () => 0), lit: null };
    said = []; held = [];
    pull = new FieldPull(canvas as unknown as HTMLCanvasElement, camera, { field: () => field, pull: (...how) => said.push(how), hold: (on) => held.push(on), note: () => {} });
  });
  afterEach(() => { pull.dispose(); vi.unstubAllGlobals(); });

  it("changes the length while it's pulled and saves it once at the end", () => {
    const turned = vi.fn();
    canvas.addEventListener("pointerdown", turned);
    send("pointermove", seen(0, 1.6, -30));
    expect(field.lit).toBe("long");
    send("pointerdown", seen(0, 1.6, -30));
    send("pointermove", seen(0, 1.6, -36));
    send("pointermove", seen(0, 1.6, -44));
    send("pointerup", seen(0, 1.6, -44));
    expect(turned).not.toHaveBeenCalled();
    expect(said[0]).toEqual(["long", 36, false]);
    expect(said.at(-1)).toEqual(["long", 44, true]);
    expect(said.filter(([, , done]) => done)).toHaveLength(1);
    expect(held).toEqual([true, false]);
  });

  it("leaves a press beside it to the view, and goes back with Escape", () => {
    const turned = vi.fn();
    canvas.addEventListener("pointerdown", turned);
    send("pointerdown", seen(0, 1.6, -10));
    expect(turned).toHaveBeenCalledOnce();
    expect(pull.holding).toBe(false);
    send("pointerdown", seen(0, 1.6, -30));
    send("pointermove", seen(0, 1.6, -44));
    window.dispatchEvent(Object.assign(new Event("keydown"), { key: "Escape" }));
    expect(said.at(-1)).toEqual(["long", 30, true]);
    expect(pull.holding).toBe(false);
  });

  it("makes it wider at its side and higher on top, each by itself", () => {
    send("pointerdown", seen(4, 1.6, -8));
    send("pointermove", seen(6, 1.6, -8));
    send("pointerup", seen(6, 1.6, -8));
    send("pointerdown", seen(0, 5, 0));
    send("pointermove", seen(0, 8, 0));
    send("pointerup", seen(0, 8, 0));
    expect(said.filter(([, , done]) => done)).toEqual([["wide", 12, true], ["high", 8, true]]);
  });

  it("says what each side measures", () => {
    expect([sizeSaid({}, "long", 30), sizeSaid({ outline: "dome" }, "long", 12), sizeSaid({ outline: "ring" }, "wide", 2), sizeSaid({ outline: "cone" }, "wide", 9), sizeSaid({}, "high", 5)]).toEqual(["30 m long", "12 m across", "2 m thick", "9 m wide", "5 m high"]);
  });
});
