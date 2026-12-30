import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { Preview, SceneObject } from "../../types";
import { bridgeAs, bridgeEdit, bridgeOf, bridgeShapeOf } from "../../lib/bridges";
import { Shape } from "../buildings/shape";
import { hollowOf } from "../buildings/rooms";
import { canWalk, floorAt } from "../playWorld";
import { bridgeBlocks, deckAt, isBridge, KINDS, planBridge, raiseBridge, type BridgeKind } from "./bridges";

const bridge = (material: BridgeKind, size: SceneObject["size"] = [24, 2.2, 3], more: Partial<SceneObject> = {}, fall = 0) => ({
  id: `b-${material}-${size}-${fall}`, kind: "prop", label: "Bridge", position: [0, 1, 0], rotation_y: 0, size, color: KINDS[material].color,
  asset: { archetype: "bridge", params: { material, fall, seed: 1 }, materials: { body: KINDS[material].color } }, ...more,
}) as unknown as SceneObject;

/** Flat land at 1 m with a channel 16 m wide and 5 m deep through its middle, and the sea at 0. */
function world(...objects: SceneObject[]): Preview {
  const n = 65, size = 128, heights = Array.from({ length: n * n }, (_, i) => (Math.abs((i % n) * 2 - 64) < 8 ? -5 : 1));
  return { terrain: { resolution: n, size_m: size, heights, water_level_m: 0 }, water: { visible: true, level_m: 0, kind: "sea", coverage: 0.2, bodies: [] },
    objects, rivers: [], roads: [], water_features: [] } as unknown as Preview;
}

describe("bridges", () => {
  it.each(Object.keys(KINDS) as BridgeKind[])("a %s bridge has a deck from end to end, and a shape with few triangles from far away", (material) => {
    const object = bridge(material), counts = [2, 0].map((fine) => {
      const shape = new Shape();
      raiseBridge(shape, { w: 24, h: 2.2, d: 3, body: new THREE.Color("#888888"), fine, params: object.asset!.params } as never);
      const made = shape.build();
      let points = 0;
      const box = new THREE.Box3();
      for (const part of ["walls", "leaves", "backs"] as const) { const geometry = made[part]; if (!geometry) continue; points += geometry.attributes.position.count; geometry.computeBoundingBox(); box.union(geometry.boundingBox!); }
      expect(box.min.x).toBeCloseTo(-12, 0); expect(box.max.x).toBeCloseTo(12, 0);
      expect(box.max.z - box.min.z).toBeLessThan(3.6);
      return points;
    });
    expect(counts[1]).toBeGreaterThan(20);
    expect(counts[1]).toBeLessThanOrEqual(counts[0]);
    const plan = planBridge(object.size, object.asset!.params), { floors, blocks } = bridgeBlocks(plan);
    expect(Math.min(...floors.map((floor) => floor.x0))).toBeCloseTo(-12);
    expect(Math.max(...floors.map((floor) => floor.x1))).toBeCloseTo(12);
    for (let i = 1; i < floors.length; i++) expect(Math.abs(floors[i].y1 - floors[i - 1].y1)).toBeLessThan(0.3);
    expect(blocks).toHaveLength(floors.length * 2);
  });

  it("carries somebody over water that is too deep to walk through", () => {
    const over = world(bridge("wood")), without = world();
    let feet = 1;
    for (let x = -14; x <= 14; x += 0.4) {
      const point = { x, z: 0 };
      expect(canWalk(point, over, undefined, feet), `at ${x}`).toBe(true);
      feet = Math.max(1, floorAt(over, x, 0, feet).height);
    }
    expect(feet).toBeCloseTo(1, 0);
    expect(floorAt(over, 0, 0, 2).height).toBeGreaterThan(1.1);
    expect(canWalk({ x: 0, z: 0 }, without, undefined, 1)).toBe(false);
    // Beside the bridge it is as deep as ever, and its railing keeps people on it.
    expect(canWalk({ x: 0, z: 4 }, over, undefined, 1)).toBe(false);
    expect(canWalk({ x: 0, z: 1.45 }, over, undefined, 1.8)).toBe(false);
  });

  it("follows the ground when one bank is higher, and a rope bridge hangs", () => {
    const plan = planBridge([20, 4.19, 2], { material: "wood", fall: 3 });
    expect(deckAt(plan, 10) - deckAt(plan, -10)).toBeCloseTo(3);
    const rope = planBridge([20, 1.79, 2], { material: "rope", fall: 0 });
    expect(deckAt(rope, 0)).toBeLessThan(deckAt(rope, 10));
    expect(hollowOf(bridge("stone"))!.floors.length).toBeGreaterThan(10);
    expect(isBridge(bridge("stone"))).toBe(true);
  });

  it("is changed by hand, and keeps a colour that somebody chose", () => {
    const object = bridge("wood", [12, 2, 2.6], {}, 0.5), shape = bridgeShapeOf(object);
    expect(shape).toMatchObject({ material: "wood", long: 12, wide: 2.6 });
    expect(bridgeAs(object, shape).size).toEqual(object.size);
    expect(bridgeOf(shape, "stone").color).toBe(KINDS.stone.color);
    expect(bridgeOf({ ...shape, color: "#ff0000" }, "stone").color).toBe("#ff0000");
    expect(bridgeEdit(object, { ...shape, long: 20 })).toMatchObject({ type: "update_object", bridge: { material: "wood" }, size: [20, 2, 2.6] });
  });
});
