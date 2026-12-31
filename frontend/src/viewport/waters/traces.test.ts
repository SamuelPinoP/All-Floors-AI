import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { Traces, type Trace, type Wet } from "./traces";
import { Wake } from "./wake";
import { waterLight } from "./below";

const dry: Wet = { deep: 0, swims: false, dive: 0, pace: 0, sinks: 0, flies: false };
/** What happens over some seconds of the same. */
const over = (traces: Traces, seconds: number, now: Partial<Wet>, stroke: ((at: number) => number) | null = null): Trace[] =>
  Array.from({ length: Math.round(seconds * 60) }, (_, i) => traces.update(1 / 60, { ...dry, ...now }, stroke ? stroke(i / 60) : null).map(({ what }) => what)).flat();

describe("what a body does to the water", () => {
  it("steps in, wades and gets out", () => {
    const traces = new Traces();
    expect(over(traces, 1, { pace: 3 })).toEqual([]);
    const shallow = over(traces, 2, { deep: 0.2, pace: 3 }), deep = over(traces, 2, { deep: 0.9, pace: 1.6 });
    expect(shallow[0]).toBe("enter");
    expect(new Set(shallow.slice(1))).toEqual(new Set(["step"]));
    expect(new Set(deep)).toEqual(new Set(["wade"]));
    expect(over(traces, 1, { pace: 3 })).toEqual(["leave"]);
    expect(over(traces, 1, {})).toEqual([]);
  });

  it("splashes when somebody falls in, the harder the louder", () => {
    const fall = (speed: number) => { const traces = new Traces(); traces.update(1 / 60, { ...dry, flies: true, sinks: speed }, null); return traces.update(1 / 60, { ...dry, deep: 1.25, swims: true, sinks: speed * 0.5 }, null); };
    expect(fall(3).map(({ what }) => what)).toEqual(["fall"]);
    expect(fall(6)[0].strength).toBeGreaterThan(fall(3)[0].strength);
  });

  it("makes a ring with each hand of a swimmer, and none under water", () => {
    const traces = new Traces(), swims = { deep: 1.25, swims: true, pace: 2 };
    traces.reset({ ...dry, ...swims });
    expect(over(traces, 4, swims, (at) => at * 0.7 % 1).filter((what) => what === "stroke")).toHaveLength(5);
    expect(over(traces, 0.05, { ...swims, dive: 1, sinks: 1 }, () => 0.2)).toEqual(["dive"]);
    expect(over(traces, 3, { ...swims, dive: 2 }, (at) => at * 0.7 % 1)).toEqual([]);
    expect(over(traces, 0.05, swims, () => 0.2)[0]).toBe("surface");
    // In the eyes of the player nobody draws a body, and the strokes are counted all the same.
    expect(over(traces, 4, swims).filter((what) => what === "stroke").length).toBeGreaterThan(3);
  });

  it("draws rings and drops for a moment, and nothing after that", () => {
    const wake = new Wake(), shown = () => wake.group.children.map((mesh) => mesh.visible);
    expect(shown()).toEqual([false, false]);
    wake.add({ what: "fall", strength: 1 }, 1, 2, 3);
    wake.update(1 / 60, null);
    expect(shown()).toEqual([true, true]);
    const place = new THREE.Matrix4(), rings = wake.group.children[0] as THREE.InstancedMesh;
    rings.getMatrixAt(0, place);
    expect([place.elements[12], place.elements[14]]).toEqual([1, 3]);
    expect(place.elements[13]).toBeCloseTo(2, 1);
    for (let i = 0; i < 300; i++) wake.update(1 / 60, null);
    expect(shown()).toEqual([false, false]);
    wake.dispose();
  });

  it("is darker the deeper one is, and at night", () => {
    const light = (depth: number, haze: number) => waterLight({ haze: [haze, haze, haze], night: haze < 0.2 ? 1 : 0 }, depth).far.reduce((sum, part) => sum + part, 0);
    expect(light(8, 0.8)).toBeLessThan(light(1, 0.8));
    expect(light(1, 0.05)).toBeLessThan(light(1, 0.8) * 0.3);
  });
});
