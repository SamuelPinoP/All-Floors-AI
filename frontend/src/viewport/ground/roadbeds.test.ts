import { describe, expect, it } from "vitest";
import type { Preview, SceneObject } from "../../types";
import { groundHeight } from "../playWorld";
import { Shape } from "../buildings/shape";
import { raise } from "../buildings/buildings";
import { lanesOf } from "../streets/roads";
import { onSolidGround } from "./pads";
import { gridHeight, shapeGround } from "./shape";

const SIZE = 192, N = 49;
type Height = (x: number, z: number) => number;
type Roads = Preview["roads"];

function world(height: Height, roads: Roads, more: Partial<Preview> = {}): Preview {
  const heights = Array.from({ length: N * N }, (_, i) => height((i % N) / (N - 1) * SIZE - SIZE / 2, Math.floor(i / N) / (N - 1) * SIZE - SIZE / 2));
  return { terrain: { size_m: SIZE, resolution: N, heights, water_level_m: 0 }, water: { visible: false, kind: "none", level_m: 0 }, roads, rivers: [], objects: [], ...more } as unknown as Preview;
}
/** A road as the backend saves one: on the land, with a point every eight metres. */
const road = (label: string, [ax, az]: [number, number], [bx, bz]: [number, number], land: Height, width_m = 8) => ({
  id: label, label, width_m, points: Array.from({ length: 23 }, (_, i) => { const x = ax + (bx - ax) * i / 22, z = az + (bz - az) * i / 22; return [x, land(x, z) + 0.05, z]; }),
}) as unknown as NonNullable<Roads>[number];

const LANDS: Record<string, Height> = {
  "a hillside": (_x, z) => z * 0.45,
  "steep hills": (x, z) => Math.sin(x / 13) * 7 + Math.cos(z / 17) * 6,
  "bumpy land": (x, z) => Math.sin(x / 4) * 0.9 + Math.sin(z / 5 + x / 7) * 0.8,
};
/** Where the world's rim doesn't hold the land. */
const inner = ({ x, z }: { x: number; z: number }) => Math.max(Math.abs(x), Math.abs(z)) < SIZE / 2 - 12;

describe("the land under roads", () => {
  it.each(Object.entries(LANDS))("carries the whole width of a road on %s, and never comes through", (_name, land) => {
    const roads = [road("Street 1", [-90, -20], [90, 30], land), road("Trail 1", [-90, 60], [90, 40], land, 5)], preview = onSolidGround(world(land, roads));
    for (const { sections, half, town } of lanesOf(roads, preview.terrain)) for (const s of sections.filter(inner)) for (let across = -1; across <= 1; across += 0.25) {
      const gap = s.y - groundHeight(preview.terrain, s.x + s.rx * half * across, s.z + s.rz * half * across);
      expect(gap, "land on the road").toBeGreaterThan(-0.02);
      expect(gap, "a road in the air").toBeLessThan(town ? 0.45 : 0.6);
    }
  });

  it("makes roads that a car can drive, without humps at a crossing", () => {
    const land = LANDS["steep hills"], roads = [road("Street 1", [-90, 5], [90, 5], land), road("Street 2", [10, -90], [10, 90], land)], preview = onSolidGround(world(land, roads)), lanes = lanesOf(roads, preview.terrain);
    for (const { sections } of lanes) for (let i = 2; i < sections.length; i++) if (inner(sections[i])) {
      const bend = sections[i].y - 2 * sections[i - 1].y + sections[i - 2].y;
      expect(Math.abs(bend), "a hump").toBeLessThan(0.75);
    }
    const at = (lane: (typeof lanes)[number]) => lane.sections.filter(({ x, z }) => Math.hypot(x - 10, z - 5) < 6).map(({ y }) => y);
    const both = lanes.flatMap(at);
    expect(Math.max(...both) - Math.min(...both)).toBeLessThan(0.05);
  });

  it("leaves the land further away, a river's bed and the world's rim as they were, and puts back what a road leaves", () => {
    const land = LANDS["a hillside"], rivers = [{ id: "r", width_m: 9, points: [[0, 0.2, -90], [0, 0.2, 90]] }] as unknown as Preview["rivers"], cut: Height = (x, z) => Math.abs(x) < 6 ? -1 : land(x, z) * 0.2 + 1.5;
    const plain = Array.from(shapeGround(onSolidGround(world(cut, [], { rivers }))).heights), roads = [road("Street 1", [-90, 0], [90, 0], (x, z) => Math.max(1.4, cut(x, z)))], preview = onSolidGround(world(cut, roads, { rivers })), shape = shapeGround(preview);
    const was = (x: number, z: number) => gridHeight(plain, shape.side, SIZE, x, z);
    for (const [x, z] of [[-40, 40], [50, -45], [0, 0], [0, 2], [-SIZE / 2, 0], [SIZE / 2, 3]]) expect(groundHeight(preview.terrain, x, z)).toBeCloseTo(was(x, z), 3);
    // The bridge stays over the water.
    expect(lanesOf(roads, preview.terrain)[0].sections.find(({ x }) => Math.abs(x) < 1.5)!.y).toBeGreaterThan(0.2);
    onSolidGround({ ...preview, roads: [] });
    shape.heights.forEach((height, i) => { if (Math.abs(height - plain[i]) > 1e-3) throw new Error(`point ${i} stayed at ${height} instead of ${plain[i]}`); });
  });

  it("does nothing the second time", () => {
    const land = LANDS["steep hills"], once = onSolidGround(world(land, [road("Street 1", [-90, 5], [90, 5], land)]));
    shapeGround(once).moved.length = 0;
    expect(onSolidGround(once)).toBe(once);
    expect(shapeGround(once).moved).toHaveLength(0);
  });
});

describe("a fence on a slope", () => {
  const land: Height = (x, z) => x * 0.35 + Math.sin(z / 9) * 2, turn = 0.6, [x, z] = [12, -8], w = 14, ends = [-w / 2, 0, w / 2].map((u) => land(x + u * Math.cos(turn), z - u * Math.sin(turn)));
  const fence = { id: "fence_001", label: "Garden fence 01", kind: "prop", prop_kind: "fence", category: "Gardens", position: [x, Math.min(...ends) - 0.1, z], size: [w, 1.15 + Math.max(...ends) - Math.min(...ends), 0.14], rotation_y: turn, color: "#e6dfd0", accent: "#cfc4ae", emissive: 0 } as unknown as SceneObject;

  it("stands on the ground from one end to the other, as tall everywhere", () => {
    const preview = onSolidGround(world(land, [], { objects: [fence] })), [put] = preview.objects, shape = new Shape();
    raise(shape, put, 2);
    const at = shape.build().walls!.getAttribute("position"), cos = Math.cos(turn), sin = Math.sin(turn), low = new Map<number, number>(), high = new Map<number, number>();
    for (let i = 0; i < at.count; i++) {
      const dx = at.getX(i) - x, dz = at.getZ(i) - z, u = Math.round(cos * dx - sin * dz), over = at.getY(i) - groundHeight(preview.terrain, at.getX(i), at.getZ(i));
      low.set(u, Math.min(low.get(u) ?? 9, over)); high.set(u, Math.max(high.get(u) ?? -9, over));
    }
    expect(low.size).toBeGreaterThan(12);
    for (const [u, over] of low) { expect(over, `under the boards at ${u}`).toBeGreaterThan(-0.3); expect(over).toBeLessThan(0.3); }
    for (const over of high.values()) { expect(over).toBeGreaterThan(0.85); expect(over).toBeLessThan(1.4); }
    expect(onSolidGround(preview)).toBe(preview);
  });

  it("stays in the air when it was put there", () => {
    const high = { ...fence, position: [x, 30, z] as SceneObject["position"] };
    expect(onSolidGround(world(land, [], { objects: [high] })).objects[0]).toBe(high);
  });
});
