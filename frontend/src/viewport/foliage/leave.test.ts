import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { EACH } from "../treeHabits";
import { treeShape } from "../treeShapes";
import { crossed, LIMB, settle, withWind } from "./leave";

describe("a tree for other programs", () => {
  const { wood, leaves } = treeShape("oak", EACH, 1), tall = 12, wide = 13;

  it("keeps its shape and says how the wind moves each corner", () => {
    for (const part of [wood, leaves!]) {
      const out = withWind(part, wide, tall), { uv1, uv2, position } = out.attributes;
      expect(Object.keys(out.attributes).sort()).toEqual(["color", "normal", "position", "uv", "uv1", "uv2"]);
      expect(out.index!.count).toBe(part.index!.count);
      const high = { low: 0, top: 0 };
      for (let i = 0; i < position.count; i++) {
        for (const value of [uv1.getX(i), uv1.getY(i), uv2.getX(i), uv2.getY(i)]) { expect(value).toBeGreaterThanOrEqual(0); expect(value).toBeLessThanOrEqual(1); }
        if (position.getY(i) < 0.05) high.low = Math.max(high.low, uv1.getX(i));
        else if (position.getY(i) > 0.8) high.top = Math.max(high.top, uv1.getX(i));
      }
      // Its foot stands still and its top goes furthest.
      expect(high.low).toBeLessThan(0.01);
      expect(high.top).toBeGreaterThan(0.6);
    }
  });

  it("moves the trunk as one and a limb more the further out it is", () => {
    const { hinge, position } = wood.attributes, { uv2 } = withWind(wood, wide, tall).attributes;
    let trunk = 0, limbs = 0;
    for (let i = 0; i < position.count; i++) {
      const out = Math.hypot((position.getX(i) - hinge.getX(i)) * wide, (position.getY(i) - hinge.getY(i)) * tall, (position.getZ(i) - hinge.getZ(i)) * wide);
      expect(uv2.getX(i)).toBeCloseTo(Math.min(1, out / LIMB), 4);
      if (out < 1e-4) trunk++; else limbs++;
    }
    expect(trunk).toBeGreaterThan(20);
    expect(limbs).toBeGreaterThan(100);
  });
});

describe("the cards of a tree far away", () => {
  it("cross in its middle, face four sides and share one picture", () => {
    const { position, normal, uv, } = crossed({ wide: 3, low: -0.1, high: 8 }).attributes, index = crossed({ wide: 3, low: -0.1, high: 8 }).index!;
    expect(index.count / 3).toBe(8);
    const box = new THREE.Box3().setFromBufferAttribute(position as THREE.BufferAttribute);
    expect(box.min.toArray().map((value) => Number(value.toFixed(3)))).toEqual([-3, -0.1, -3]);
    expect(box.max.toArray().map((value) => Number(value.toFixed(3)))).toEqual([3, 8, 3]);
    const corner = (i: number) => new THREE.Vector3().fromBufferAttribute(position, index.getX(i)), cells = new Set<string>();
    for (let i = 0; i < index.count; i += 3) {
      const face = corner(i + 1).sub(corner(i)).cross(corner(i + 2).sub(corner(i))).normalize(), says = new THREE.Vector3().fromBufferAttribute(normal, index.getX(i));
      expect(face.dot(says)).toBeCloseTo(1, 5);
      const middle = [0, 1, 2].reduce((sum, k) => [sum[0] + uv.getX(index.getX(i + k)) / 3, sum[1] + uv.getY(index.getX(i + k)) / 3], [0, 0]);
      cells.add(`${Math.floor(middle[0] * 2)},${Math.floor(middle[1] * 2)}`);
    }
    expect(cells.size).toBe(4);
  });

  it("have no dark edges: what the smoothing mixed with nothing gets its colour back, and what is empty the tree's own", () => {
    const picture = Uint8Array.from([100, 120, 40, 255, 50, 60, 20, 128, 0, 0, 0, 0]);
    settle(picture, false);
    expect(Array.from(picture.slice(0, 4))).toEqual([100, 120, 40, 255]);
    expect(picture[4]).toBeCloseTo(100, -1);
    expect(picture[7]).toBe(128);
    expect(picture[9]).toBeCloseTo(120, -1);
    expect(picture[11]).toBe(48);
    const bumps = Uint8Array.from([64, 64, 128, 128, 0, 0, 0, 0]);
    settle(bumps, true);
    expect(Array.from(bumps)).toEqual([127, 127, 255, 255, 128, 128, 255, 255]);
  });
});
