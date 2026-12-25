import * as THREE from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { chooseQuality, Pace, quality, savedChoice, saveChoice } from "./quality";
import { flight, SpeedTest, summary, verdict } from "./speedTest";

describe("a speed test", () => {
  it("says how fast it is on average and at its slowest", () => {
    const { fps, slowest, gpu, gpuSlow, frames } = summary([...Array(99).fill(10), 40], [4, 5, 6, 20]);
    expect(frames).toBe(100);
    expect(fps).toBeCloseTo(97.1, 1);
    expect(slowest).toBe(25);
    expect([gpu, gpuSlow]).toEqual([6, 20]);
    expect(summary([], [])).toEqual({ frames: 0, fps: 0, slowest: 0, gpu: null, gpuSlow: null });
  });

  it("says in words what that means", () => {
    expect(verdict({ fps: 60, slowest: 48, level: "high" }).tone).toBe("good");
    expect(verdict({ fps: 60, slowest: 12, level: "high" }).tone).toBe("plain");
    expect(verdict({ fps: 14, slowest: 9, level: "high" }).text).toContain("lower picture quality");
    expect(verdict({ fps: 14, slowest: 9, level: "low" }).text).not.toContain("A lower");
  });

  it("flies once around and then looks around at eye height", () => {
    const from = new THREE.Vector3(100, 60, 0), target = new THREE.Vector3(0, 10, 0), spot = { x: 5, y: 3, z: 7, yaw: 0 };
    expect(flight(0, from, target, spot).position.distanceTo(from)).toBeLessThan(0.01);
    expect(flight(0.3, from, target, spot).position.x).toBeLessThan(0);
    const street = flight(0.8, from, target, spot);
    expect(street.position.toArray()).toEqual([5, 4.75, 7]);
    expect(street.target.z).toBeGreaterThan(7);
  });

  it("leaves out the first moments, and works without the card's own clock", () => {
    const done = vi.fn(), gl = { getExtension: () => null } as unknown as WebGL2RenderingContext, test = new SpeedTest(gl, done, 2);
    let now = 1000, share = 0, going = true;
    while (going) { share = test.begin(now); going = test.end(); now += now < 2500 ? 100 : 20; }
    expect(share).toBe(1);
    expect(done).toHaveBeenCalledOnce();
    expect(done.mock.calls[0][0]).toMatchObject({ fps: 50, gpu: null });
  });
});

describe("the quality setting", () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal("localStorage", { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value), removeItem: (key: string) => store.delete(key) });
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => null }) });
  });

  it("remembers what was picked", () => {
    expect(savedChoice()).toBe("auto");
    saveChoice("ultra");
    expect(savedChoice()).toBe("ultra");
    expect(chooseQuality()).toEqual(quality("ultra"));
    saveChoice("auto");
    expect(chooseQuality().level).toBe("low");
  });

  it("draws softer first, then goes one step down, and starts over when asked", () => {
    const pace = new Pace(), slow = (times: number) => Array.from({ length: times }, () => pace.watch(12, "high", true)).filter(Boolean);
    expect(slow(3)).toEqual([]);
    // One smooth moment in between, or a world that is still opening, starts the count again.
    pace.watch(60, "high", true);
    expect(slow(3)).toEqual([]);
    pace.watch(3, "high", false);
    expect(slow(8)).toEqual(["softer", "softer"]);
    expect(pace.sharpness).toBeCloseTo(0.6);
    expect(slow(4)).toEqual(["medium"]);
    expect(pace.sharpness).toBe(1);
    expect(chooseQuality().level).toBe("medium");
    expect(savedChoice()).toBe("auto");
    saveChoice("auto");
    expect(chooseQuality().level).toBe("low");
    expect(Array.from({ length: 30 }, () => pace.watch(5, "low", true)).filter(Boolean)).toEqual([]);
  });
});
