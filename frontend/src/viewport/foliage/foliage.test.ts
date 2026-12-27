import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { dice } from "../dice";
import { treeShape, type TreeDetail } from "../treeShapes";
import { branchesOf, depthIn, growCrown, type Mass } from "./crown";
import { firSpray } from "./needles";
import { sprigShape } from "./sprigs";

const masses: Mass[] = [[0, 8, 0, 1.6], [2, 6.5, 0, 1.3], [-1.6, 6, 1.4, 1.2], [0, 5.5, -2, 1.2]].map(([x, y, z, size]) => ({ at: new THREE.Vector3(x, y, z), size }));
const grow = (seed: number) => growCrown(new THREE.Vector3(0, 3, 0), [[new THREE.Vector3(0, 3.4, 0), new THREE.Vector3(0.1, 3.8, 0)]], masses, dice(seed), { buds: 200, step: 0.34, reach: 2.2, close: 0.44, stem: [0.18, 0.01] });

describe("a crown", () => {
  it("has branches in all of its masses, and none far outside them", () => {
    const joints = grow(5);
    for (const mass of masses) expect(joints.filter((joint) => joint.at.distanceTo(mass.at) < mass.size).length).toBeGreaterThan(12);
    for (const joint of joints) if (!joint.children.length) expect(depthIn(masses, joint.at)).toBeLessThan(1.35);
  });

  it("hangs together, gets thinner outwards and is the same every time", () => {
    const joints = grow(5);
    joints.forEach((joint, i) => {
      if (!i) return;
      expect(joint.parent).toBeLessThan(i);
      expect(joints[joint.parent].children).toContain(i);
      expect(joint.thick).toBeLessThanOrEqual(joints[joint.parent].thick);
      expect(joint.at.distanceTo(joints[joint.parent].at)).toBeLessThan(0.8);
    });
    expect(joints[0].thick).toBeCloseTo(0.18);
    expect(grow(5)).toEqual(joints);
    expect(grow(6)).not.toEqual(joints);
  });

  it("is drawn whole: every joint lies on one branch, and each branch starts on another", () => {
    const joints = grow(9), [first, ...rest] = branchesOf(joints), own = [first, ...rest.map((branch) => branch.slice(1))].flat();
    expect(first[0]).toBe(0);
    expect(own.slice().sort((a, b) => a - b)).toEqual(joints.map((_, i) => i));
    for (const branch of rest) expect(joints[branch[1]].parent).toBe(branch[0]);
  });
});

describe("leaves", () => {
  it("of a sprig fill its square and stay inside it", () => {
    for (const look of [0, 1]) for (const [shape, wide] of [[sprigShape, 0.6], [firSpray, 0.5]] as const) {
      const { min, max } = new THREE.Box3().setFromBufferAttribute(shape(look).getAttribute("position") as THREE.BufferAttribute);
      expect(Math.max(max.x, -min.x)).toBeLessThanOrEqual(0.5);
      expect(max.y).toBeLessThanOrEqual(1);
      expect(max.x - min.x).toBeGreaterThan(wide);
      expect(max.y - min.y).toBeGreaterThan(0.8);
    }
  });

  it("are sprigs on a tree close by and whole boughs further away", () => {
    for (const kind of ["broadleaf", "pine", "bush", "palm"] as const) for (const detail of [0, 1, 2] as TreeDetail[]) {
      const uv = treeShape(kind, 1, detail).leaves!.getAttribute("uv");
      // The stems of palm fronds take their picture from the bough at any distance.
      const above = Array.from({ length: uv.count }, (_, i) => uv.getY(i) > 0.5), high = above.filter(Boolean).length / uv.count;
      if (kind === "palm" && !detail) expect(high).toBeLessThan(0.6);
      else expect(high).toBe(detail ? 1 : 0);
    }
  });

  it("swing with the limb they grow on, around a place on thicker wood", () => {
    const { wood, leaves } = treeShape("broadleaf", 2, 0), at = new THREE.Vector3(), root = new THREE.Vector3();
    const joints = Array.from({ length: wood.getAttribute("position").count }, (_, i) => new THREE.Vector3().fromBufferAttribute(wood.getAttribute("position"), i));
    const hinges = leaves!.getAttribute("hinge"), seen = new Map<number, THREE.Vector3>();
    let still = 0;
    for (let i = 0; i < hinges.count; i++) {
      root.fromBufferAttribute(hinges, i);
      if (root.distanceTo(at.fromBufferAttribute(leaves!.getAttribute("position"), i)) === 0) still += 1;
      else seen.set(hinges.getW(i), root.clone());
    }
    expect(still / hinges.count).toBeLessThan(0.05);
    expect(seen.size).toBeGreaterThan(6);
    for (const place of seen.values()) expect(Math.min(...joints.map((joint) => joint.distanceTo(place)))).toBeLessThan(0.03);
  });
});
