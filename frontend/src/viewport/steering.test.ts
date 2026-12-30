import * as THREE from "three";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { faster, heading, Steering, topSpeed } from "./steering";

describe("flying", () => {
  it("goes the way the keys point, never faster on a slant", () => {
    expect(heading(new Set(["w"]))).toEqual([0, 0, 1]);
    expect(heading(new Set(["a", "e"])).map((value) => value.toFixed(2))).toEqual(["-0.71", "0.71", "0.00"]);
    expect(heading(new Set(["w", "s"]))).toEqual([0, 0, 0]);
    expect(Math.hypot(...heading(new Set(["w", "d", "e", "shift"])))).toBeCloseTo(1);
  });

  it("changes speed with the wheel, from a walk to a jet", () => {
    expect(faster(20, -100)).toBeGreaterThan(20);
    expect(faster(20, 100)).toBeLessThan(20);
    let slow = 20, fast = 20;
    for (let i = 0; i < 60; i++) { slow = faster(slow, 1); fast = faster(fast, -1); }
    expect([slow, fast]).toEqual([1, 400]);
  });
});

describe("looking around with the right button", () => {
  afterEach(() => vi.unstubAllGlobals());

  function studio(canHold = true) {
    vi.stubGlobal("window", new EventTarget());
    const page = Object.assign(new EventTarget(), { pointerLockElement: null as unknown, exitPointerLock: () => hold(null) });
    const hold = (what: unknown) => { page.pointerLockElement = what; page.dispatchEvent(new Event("pointerlockchange")); };
    const element = Object.assign(new EventTarget(), { ownerDocument: page, style: { cursor: "" }, setPointerCapture: () => undefined,
      requestPointerLock: () => { if (!canHold) return Promise.reject(new Error("no")); hold(element); send("lostpointercapture"); return Promise.resolve(); } });
    const send = (type: string, more = {}) => element.dispatchEvent(Object.assign(new Event(type), { pointerId: 1, button: 2, buttons: 2, movementX: 0, movementY: 0, ...more }));
    const camera = new THREE.PerspectiveCamera(), controls = { target: new THREE.Vector3(0, 0, -40) } as unknown as OrbitControls, clicked = vi.fn();
    const steering = new Steering(camera, controls, element as unknown as HTMLElement,
      { ready: () => true, size: () => 400, lowest: () => -99, ahead: () => 40, onNote: () => undefined, onClick: clicked });
    return { page, element, send, hold, camera, controls, clicked, steering };
  }
  const turned = ({ target }: OrbitControls) => Math.atan2(target.x, target.z);

  it("holds the pointer, so the view goes round and round", () => {
    const { page, element, send, controls, clicked } = studio();
    send("pointerdown");
    let round = 0, last = turned(controls);
    for (let i = 0; i < 80; i++) {
      send("pointermove", { movementX: 100 });
      const now = turned(controls);
      round += Math.abs(Math.atan2(Math.sin(now - last), Math.cos(now - last)));
      last = now;
    }
    expect(page.pointerLockElement).toBe(element);
    expect(round).toBeGreaterThan(Math.PI * 4);
    send("pointerup", { buttons: 0 });
    expect(page.pointerLockElement).toBeNull();
    expect(clicked).not.toHaveBeenCalled();
    send("pointermove", { movementX: 100 });
    expect(turned(controls)).toBeCloseTo(last);
  });

  it("leaves the pointer to Play, which holds it on the same canvas", () => {
    const { page, element, send, hold } = studio();
    hold(element);
    expect(page.pointerLockElement).toBe(element);
    hold(null);
    // After a flight too, also one whose hold came late.
    send("pointerdown"); send("pointermove", { movementX: 50 }); send("pointerup", { buttons: 0 });
    expect(page.pointerLockElement).toBeNull();
    hold(element);
    expect(page.pointerLockElement).toBe(element);
  });

  it("never leaves the world behind, however fast it goes", () => {
    const { element, send, camera, steering } = studio(), key = (type: string, name: string) => window.dispatchEvent(Object.assign(new Event(type), { key: name }));
    send("pointerdown");
    for (let i = 0; i < 40; i++) element.dispatchEvent(Object.assign(new Event("wheel"), { deltaY: -1 }));
    key("keydown", "w"); key("keydown", "Shift");
    for (let i = 0; i < 60; i++) steering.update(1 / 60);
    expect(camera.position.length()).toBeLessThan(topSpeed(400));
    expect(camera.position.length()).toBeGreaterThan(80);
    for (let i = 0; i < 1200; i++) steering.update(1 / 60);
    expect(Math.hypot(camera.position.x, camera.position.z)).toBeCloseTo(880);
    expect(topSpeed(5000)).toBe(400);
  });

  it("stops with Esc, leaves a click alone, and works where the pointer can't be held", () => {
    const { page, send, hold, clicked, steering } = studio();
    send("pointerdown"); send("pointerup", { buttons: 0 });
    expect(page.pointerLockElement).toBeNull();
    expect(clicked).toHaveBeenCalledOnce();
    send("pointerdown"); send("pointermove", { movementX: 50 }); hold(null);
    expect(steering.flying).toBe(false);
    const free = studio(false), before = turned(free.controls);
    free.send("pointerdown"); free.send("pointermove", { movementX: 50 });
    expect(turned(free.controls)).not.toBeCloseTo(before);
    expect(free.steering.flying).toBe(true);
  });
});
