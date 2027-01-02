import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { edge, OUTLINES, SIZES, type Field, type FieldShape, type Outline } from "../../engine/fields";
import { fit, frameLines, knobsOf, pulledTo, trailOf } from "./fieldFrame";

const spot = { x: 1, z: 2, ahead: { x: 0, z: 1 } }, level = () => 10;
const shaped = (outline: Outline, more: Partial<FieldShape> = {}): FieldShape => ({ long: SIZES[outline].long[2], wide: SIZES[outline].wide[2], high: SIZES[outline].high[2], darkness: 0.5, stays: 8, blinds: true, outline, ...more });
const laid = (shape: FieldShape): Field => ({ id: 1, shape, ...spot, age: 5, trail: shape.outline === "path" ? trailOf(shape, spot) : undefined });
/** A line of sight from far above and beside, through a place. */
const through = (at: THREE.Vector3) => { const from = new THREE.Vector3(at.x + 17, at.y + 23, at.z - 31); return new THREE.Ray(from, at.clone().sub(from).normalize()); };

describe("the lines around a field", () => {
  it("go around the whole of it, on the ground and as high as it is", () => {
    const lines = frameLines(shaped("line", { long: 30, wide: 6, high: 5 }), spot, level), all = (axis: number) => lines.filter((_, i) => i % 3 === axis);
    expect([Math.min(...all(0)), Math.max(...all(0))]).toEqual([-2, 4]);
    expect([Math.min(...all(2)), Math.max(...all(2))]).toEqual([2, 32]);
    expect(Math.max(...all(1))).toBe(15);
    expect(lines.length % 6).toBe(0);
  });

  it.each(OUTLINES)("lie on its edge: %s", (outline) => {
    const shape = shaped(outline), lines = frameLines(shape, spot, level), field = laid(shape);
    for (let i = 0; i < lines.length; i += 3) {
      expect(lines[i + 1]).toBeGreaterThanOrEqual(10);
      expect(lines[i + 1]).toBeLessThanOrEqual(10.1 + shape.high);
      // The ribs of a dome go over its middle, and both ends of a path are square.
      if (outline !== "dome") expect(Math.abs(edge(field, lines[i], lines[i + 2]))).toBeLessThan(outline === "path" ? 0.75 : 0.06);
    }
  });
});

describe("the knobs of a field", () => {
  it.each(OUTLINES)("are in reach of a hand, and say the size it has when nobody pulls: %s", (outline) => {
    const shape = shaped(outline), knobs = knobsOf(shape, spot, level);
    expect(knobs.map(({ side }) => side)).toEqual(outline === "dome" ? ["long", "high"] : ["long", "wide", "high"]);
    for (const knob of knobs) {
      expect(pulledTo(through(knob.at), knob)).toBeCloseTo(shape[knob.side], 1);
      // A metre further along its line makes it as much larger as it says.
      expect(pulledTo(through(knob.at.clone().add(knob.way)), knob)).toBeCloseTo(shape[knob.side] + knob.each, 1);
    }
  });

  it("stay on the field when it's pulled larger", () => {
    for (const outline of OUTLINES) for (const side of ["long", "wide", "high"] as const) {
      const before = knobsOf(shaped(outline), spot, level).find((knob) => knob.side === side);
      if (!before) continue;
      const size = pulledTo(through(before.at.clone().add(before.way)), before)!, after = knobsOf(shaped(outline, { [side]: size }), spot, level).find((knob) => knob.side === side)!;
      expect(after.at.distanceTo(before.at.clone().add(before.way)), `${outline} ${side}`).toBeLessThan(0.3);
    }
  });

  it("says nothing when nobody could tell", () => {
    const [knob] = knobsOf(shaped("line"), spot, level);
    expect(pulledTo(new THREE.Ray(new THREE.Vector3(1, 11.6, -9), new THREE.Vector3(0, 0, 1)), knob)).toBeNull();
    expect(pulledTo(new THREE.Ray(new THREE.Vector3(30, 20, 9), new THREE.Vector3(0.8, 0.6, 0)), knob)).toBeNull();
  });

  it("keeps every size inside what a field can be", () => {
    expect([fit({ long: 30 }, "long", 1), fit({ long: 30 }, "long", 41.4), fit({ long: 30 }, "long", 999)]).toEqual([3, 41, 300]);
    expect(fit({ long: 30 }, "high", 4.3)).toBe(4.5);
    expect(fit({ outline: "ring", long: 8 }, "wide", 9)).toBe(4);
  });
});
