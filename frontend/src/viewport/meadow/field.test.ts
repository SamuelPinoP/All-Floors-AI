import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { sortSlots } from "./field";
import { LandAhead } from "./landAhead";
import { Places } from "./places";

/** A square of 2 by 2 tiles with 3 by 3 slots each; every slot needs what `need` says. */
function square(need: (x: number, z: number) => number) {
  const side = 6, data = new Float32Array(side * side * 4);
  for (let z = 0; z < side; z++) for (let x = 0; x < side; x++) data[(z * side + x) * 4 + 3] = need(x, z);
  return data;
}

describe("sortSlots", () => {
  it("lists only slots where something grows, the least demanding first", () => {
    const slots = new Float32Array(9).fill(-1);
    // In the tile on the right below, only the middle row grows, more easily towards the right.
    const count = sortSlots(square((x, z) => x > 2 && z === 4 ? (6 - x) * 0.25 : 9), 6, 3, 1, 1, slots);
    expect([...slots.slice(0, 3)]).toEqual([5, 4, 3]);
    expect(count[64]).toBe(3);
  });

  it("counts how many plants are left when there is less room", () => {
    const count = sortSlots(square((x, z) => (z * 3 + x) / 9), 6, 3, 0, 0, new Float32Array(9));
    expect(count[0]).toBe(0);
    expect(count[32]).toBe(5); // 0, 1/9, 2/9, 3/9 and 4/9 need less than half.
    expect(count[64]).toBe(9);
    expect([...count].every((value, i) => !i || value >= count[i - 1])).toBe(true);
  });

  it("finds nothing on bare ground", () => {
    expect(sortSlots(square(() => 9), 6, 3, 0, 1, new Float32Array(9))[64]).toBe(0);
  });
});

describe("Places", () => {
  it("are drawn again when the ground under a building was levelled", () => {
    const heights = new THREE.DataTexture(new Float32Array(4), 2, 2, THREE.RedFormat, THREE.FloatType), places = new Places({ paint: { value: null } }, { value: [] }, { value: heights }, { value: new THREE.Vector3() }, new LandAhead(() => 0, 100)), before = places.stamp();
    expect(places.stamp()).toBe(before);
    heights.needsUpdate = true;
    expect(places.stamp()).not.toBe(before);
  });
});
