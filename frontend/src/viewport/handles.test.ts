import * as THREE from "three";
import type { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Handles, type HandleMode } from "./handles";
import type { Pose } from "./poses";

const WIDTH = 1000, HEIGHT = 800;
const house: Pose = { id: "house", position: [10, 0, 0], size: [10, 6, 8], rotation_y: 0 };
const tree: Pose = { id: "tree", position: [20, 0, 0], size: [4, 9, 4], rotation_y: 0 };

/** As much of a canvas as the controls touch, since these tests run without a page. */
class Canvas extends EventTarget {
  style = {};
  ownerDocument = {};
  getBoundingClientRect = () => ({ left: 0, top: 0, width: WIDTH, height: HEIGHT });
  setPointerCapture() {}
  releasePointerCapture() {}
}

function setup() {
  const canvas = new Canvas(), orbit = { enabled: true };
  const camera = new THREE.PerspectiveCamera(50, WIDTH / HEIGHT, 0.5, 5000);
  camera.position.set(10, 60, 60);
  camera.lookAt(10, 0, 0);
  camera.updateMatrixWorld();
  const hooks = { onChange: vi.fn<(poses: Pose[]) => void>(), onDone: vi.fn<(from: Pose[], to: Pose[]) => void>(), onCancel: vi.fn(), onNote: vi.fn() };
  const handles = new Handles(camera, canvas as unknown as HTMLCanvasElement, orbit as OrbitControls, hooks);
  const draw = () => handles.render({ render: (scene: THREE.Scene) => scene.updateMatrixWorld() } as unknown as THREE.WebGLRenderer);
  const send = (type: string, at: THREE.Vector3) => {
    const seen = at.clone().project(camera);
    canvas.dispatchEvent(Object.assign(new Event(type), {
      clientX: ((seen.x + 1) / 2) * WIDTH, clientY: ((1 - seen.y) / 2) * HEIGHT, button: type === "pointermove" ? -1 : 0, pointerId: 1, pointerType: "mouse",
    }));
  };
  /** Drags a handle from one point in the world to another, in steps. */
  const drag = (from: number[], to: number[], drop = true) => {
    const start = new THREE.Vector3(...from), end = new THREE.Vector3(...to);
    // The page draws between pointer events, and the controls look again at each frame.
    draw();
    send("pointermove", start);
    draw();
    send("pointerdown", start);
    draw();
    for (const part of [0.5, 1]) send("pointermove", start.clone().lerp(end, part));
    if (drop) send("pointerup", end);
  };
  const select = (poses: Pose[], mode: HandleMode = "move") => {
    handles.setMode(mode);
    handles.select(poses, { ground: () => 0, half: 100 });
  };
  return { handles, orbit, hooks, drag, select, send };
}

let at: ReturnType<typeof setup>;
beforeEach(() => {
  vi.stubGlobal("document", {});
  at = setup();
});
afterEach(() => { vi.unstubAllGlobals(); });
const result = () => at.hooks.onDone.mock.calls[0][1];
/** The length of a handle's arm: the controls keep it the same size on the screen. */
const ARM = 1.15 * (Math.hypot(60, 60) * Math.min(1.9 * Math.tan((Math.PI * 50) / 360), 7)) / 4;

describe("handles", () => {
  it("move along one arrow in whole metres, as one change", () => {
    at.select([house]);
    at.drag([10 + ARM * 0.5, 0, 0], [10 + ARM * 0.5 + 7.3, 0, 0]);
    expect(at.hooks.onDone).toHaveBeenCalledTimes(1);
    expect(result()[0].position).toEqual([17, 0, 0]);
  });

  it("turn in steps of 15 degrees", () => {
    at.select([house], "turn");
    const ring = (angle: number) => [10 + Math.sin(angle) * ARM * 0.5, 0, Math.cos(angle) * ARM * 0.5];
    at.drag(ring(0), ring(0.55));
    expect((result()[0].rotation_y * 180) / Math.PI).toBeCloseTo(30, 5);
  });

  it("resize one side and leave the others", () => {
    at.select([house], "resize");
    at.drag([10 + ARM * 0.5, 0, 0], [10 + ARM, 0, 0]);
    const [w, h, d] = result()[0].size;
    expect(w).toBeGreaterThan(11);
    expect([h, d]).toEqual([6, 8]);
  });

  it("move several things together", () => {
    at.select([house, tree]);
    at.drag([15 + ARM * 0.5, 0, 0], [15 + ARM * 0.5 + 5, 0, 0]);
    expect(result()[1].position[0] - result()[0].position[0]).toBe(10);
    expect(result()[0].position[0]).toBeCloseTo(15);
  });

  it("hold the camera still until the pointer is let go", () => {
    at.select([house]);
    at.drag([10 + ARM * 0.5, 0, 0], [20 + ARM * 0.5, 0, 0], false);
    expect(at.orbit.enabled).toBe(false);
    at.send("pointerup", new THREE.Vector3(20, 0, 0));
    expect(at.orbit.enabled).toBe(true);
    expect(at.handles.took()).toBe(true);
    expect(at.handles.took()).toBe(false);
  });

  it("can be given up half way, and saves nothing", () => {
    at.select([house]);
    at.drag([10 + ARM * 0.5, 0, 0], [20 + ARM * 0.5, 0, 0], false);
    expect(at.handles.cancel()).toBe(true);
    at.send("pointermove", new THREE.Vector3(40, 0, 0));
    at.send("pointerup", new THREE.Vector3(40, 0, 0));
    expect(at.hooks.onDone).not.toHaveBeenCalled();
    expect(at.hooks.onCancel).toHaveBeenCalledTimes(1);
    expect(at.orbit.enabled).toBe(true);
  });

  it("do nothing while a change is being saved", () => {
    at.select([house]);
    at.handles.setEnabled(false);
    at.drag([10 + ARM * 0.5, 0, 0], [20 + ARM * 0.5, 0, 0]);
    expect(at.hooks.onChange).not.toHaveBeenCalled();
  });
});

describe("dragging the thing itself", () => {
  const press = (point: THREE.Vector3) => {
    at.send("pointerdown", point);
    at.handles.grab({ pointerId: 1, clientX: 500, clientY: 400 } as PointerEvent, point);
  };

  it("slides it over the ground, onto whole metres", () => {
    at.select([{ ...house, position: [10.4, 0, 0] }]);
    press(new THREE.Vector3(10, 0, 0));
    at.send("pointermove", new THREE.Vector3(14.2, 0, 6.1));
    at.send("pointerup", new THREE.Vector3(14.2, 0, 6.1));
    expect(result()[0].position.map((value) => Number(value.toFixed(6)))).toEqual([15, 0, 6]);
  });

  it("is still a click when the pointer hardly moves", () => {
    at.select([house]);
    press(new THREE.Vector3(10, 0, 0));
    at.send("pointermove", new THREE.Vector3(10.05, 0, 0));
    at.send("pointerup", new THREE.Vector3(10.05, 0, 0));
    expect(at.hooks.onChange).not.toHaveBeenCalled();
    expect(at.handles.took()).toBe(false);
    expect(at.orbit.enabled).toBe(true);
  });
});
