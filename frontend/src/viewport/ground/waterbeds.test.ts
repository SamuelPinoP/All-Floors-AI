import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { Preview, WaterFeature } from "../../types";
import { groundUse } from "../groundUse";
import { canWalk, groundHeight } from "../playWorld";
import { waterLevelAt } from "../water";
import { wading } from "../walker";
import { poolMesh, streamMesh } from "../waters/courses";
import { onSolidGround } from "./pads";
import { shapeOf } from "./shape";
import type { DrawnWater } from "./waterbeds";

const SIZE = 192, N = 49;
type Height = (x: number, z: number) => number;
type Point = [number, number, number];

function world(height: Height, features: WaterFeature[], more: Partial<Preview> = {}): Preview {
  const heights = Array.from({ length: N * N }, (_, i) => height((i % N) / (N - 1) * SIZE - SIZE / 2, Math.floor(i / N) / (N - 1) * SIZE - SIZE / 2));
  return onSolidGround({ terrain: { size_m: SIZE, resolution: N, heights, water_level_m: 0 }, water: { visible: false, kind: "none", level_m: 0 }, objects: [], roads: [], rivers: [], water_features: features, ...more } as unknown as Preview);
}
const water = (kind: WaterFeature["kind"], points: Point[], more: Partial<WaterFeature> = {}): WaterFeature =>
  ({ id: "w", label: "Water", kind, points, width: 8, depth: 1, speed: 1, foam: 0.5, splash: 0.5, color: "#348f9d", opacity: 0.9, roughness: 0.18, ...more });
const drawn = (preview: Preview): DrawnWater[] => shapeOf(preview.terrain)!.drawn!.waters;

const LANDS: Record<string, Height> = {
  "a plain": () => 5,
  "a slope": (x) => 30 - x * 0.3,
  "a slope on one side": (_x, z) => 20 + z * 0.35,
  "bumps": (x, z) => 12 - x * 0.05 + Math.sin(x / 9) * 1.6 + Math.cos(z / 7 + x / 15) * 1.4,
  "hills": (x, z) => 20 - x * 0.08 + Math.sin(x / 19) * 5 + Math.cos(z / 23) * 4,
};
const WAY: Point[] = [[-70, 0, -30], [-30, 0, 5], [10, 0, -12], [60, 0, 30]];

/** The points along the edge of a mesh, which are the ends of its rows of five. */
function edges(geometry: THREE.BufferGeometry): Point[] {
  const position = geometry.getAttribute("position"), rows = position.count / 5, all: Point[] = [];
  for (let i = 0; i < position.count; i++) if (i % 5 === 0 || i % 5 === 4 || i < 5 || i >= (rows - 1) * 5) all.push([position.getX(i), position.getY(i), position.getZ(i)]);
  return all;
}

describe("a river that somebody draws", () => {
  for (const [name, land] of Object.entries(LANDS)) it(`lies in a bed between banks on ${name}`, () => {
    const preview = world(land, [water("river", WAY)]), [{ streams: [stream] }] = drawn(preview);
    // Its edge is under the ground all along, so nothing of it hangs over the land.
    for (const [x, y, z] of edges(streamMesh(stream))) expect(groundHeight(preview.terrain, x, z), `${x.toFixed(1)}, ${z.toFixed(1)}`).toBeGreaterThan(y);
    stream.points.forEach(([x, y, z], i) => {
      if (i) expect(y).toBeLessThanOrEqual(stream.points[i - 1][1] + 1e-6);
      if (i < 12 || i > stream.points.length - 4) return;
      const [ax, , az] = stream.points[i - 1], long = Math.hypot(x - ax, z - az), side = [(az - z) / long, (x - ax) / long], deep = (off: number) => y - groundHeight(preview.terrain, x + side[0] * off, z + side[1] * off);
      // Deep in the middle, shallow beside the bank.
      expect(deep(0)).toBeGreaterThan(0.75);
      expect(deep(0)).toBeLessThan(1.3);
      for (const off of [-3.4, 3.4]) expect(deep(off)).toBeLessThan(0.6);
    });
  });

  it("runs downhill whichever way it was drawn", () => {
    const up = drawn(world(LANDS["a slope"], [water("river", [...WAY].reverse())]))[0].streams[0].points, down = drawn(world(LANDS["a slope"], [water("river", WAY)]))[0].streams[0].points;
    expect(up[0][0]).toBeLessThan(up[up.length - 1][0]);
    expect(up[0][1]).toBeCloseTo(down[0][1], 1);
  });

  it("is as wide and as deep as somebody sets it", () => {
    const line: Point[] = [[-60, 0, 0], [60, 0, 0]], across = (width: number, depth: number) => {
      const { terrain } = world(() => 5, [water("river", line, { width, depth })]), wet = Array.from({ length: 600 }, (_, i) => (i - 300) / 10).filter((z) => groundHeight(terrain, 20, z) < 4.7);
      return { wide: wet.length / 10, deep: 4.7 - groundHeight(terrain, 20, 0) };
    };
    for (const [width, depth] of [[4, 0.8], [8, 1], [8, 2.5], [24, 4]]) {
      const { wide, deep } = across(width, depth);
      expect(Math.abs(wide - width)).toBeLessThan(width * 0.13 + 0.6);
      expect(deep).toBeCloseTo(depth, 0);
      expect(Math.abs(deep - depth)).toBeLessThan(depth * 0.12);
    }
  });

  it("leaves the land as it was when it's taken away, moved or changed", () => {
    const land = LANDS.bumps, plain = world(land, []), spots = Array.from({ length: 500 }, (_, i) => [(i * 0.7549 % 1 - 0.5) * 180, (i * 0.5698 % 1 - 0.5) * 180]);
    const before = spots.map(([x, z]) => groundHeight(plain.terrain, x, z)), feature = water("river", WAY);
    const dug = onSolidGround({ ...plain, water_features: [feature] }), first = spots.map(([x, z]) => groundHeight(dug.terrain, x, z));
    expect(first).not.toEqual(before);
    onSolidGround({ ...plain, water_features: [{ ...feature, width: 20, depth: 3 }] });
    onSolidGround({ ...plain, water_features: [feature] });
    expect(spots.map(([x, z]) => groundHeight(plain.terrain, x, z))).toEqual(first);
    onSolidGround({ ...plain, water_features: [] });
    expect(spots.map(([x, z]) => groundHeight(plain.terrain, x, z))).toEqual(before);
  });

  it("leaves roads and houses their ground, and gives it back with them", () => {
    const road = { id: "r", label: "Road", width_m: 6, points: [[-20, 5, -80], [-20, 5, 80]] }, house = { id: "h", label: "House", kind: "building", category: "Buildings", position: [40, 5, 40], size: [10, 6, 9], rotation_y: 0, color: "#ddd", accent: "#ddd", emissive: 0 };
    const more = { roads: [road], objects: [house] } as unknown as Partial<Preview>, plain = world(LANDS.hills, [], more), at = (x: number, z: number) => groundHeight(plain.terrain, x, z), spots: [number, number][] = [[-20, -60], [40, 40], [0, 0], [-30, 3], [10, -12]];
    const before = spots.map(([x, z]) => at(x, z));
    onSolidGround({ ...plain, water_features: [water("river", WAY)] });
    expect(at(-20, -60)).toBeCloseTo(before[0], 1);
    expect(at(40, 40)).toBeCloseTo(before[1], 1);
    expect(at(10, -12)).toBeLessThan(before[4] - 0.8);
    onSolidGround({ ...plain, water_features: [] });
    spots.forEach(([x, z], i) => expect(at(x, z)).toBeCloseTo(before[i], 2));
  });

  it("never folds over itself in a tight bend", () => {
    const [{ streams: [stream] }] = drawn(world(() => 5, [water("river", [[-40, 0, 0], [0, 0, 0], [2, 0, 6], [-38, 0, 12]], { width: 12 })])), geometry = streamMesh(stream), up = geometry.getAttribute("normal");
    for (let i = 0; i < up.count; i++) expect(up.getY(i)).toBeGreaterThan(0.9);
  });

  it("reaches a lake at the lake's height", () => {
    const preview = world((x) => 10 - x * 0.05, [water("river", [[-70, 0, 0], [40, 0, 0]]), water("surface", [[40, 0, 0], [40, 0, 24]], { id: "lake", width: 48 })]);
    const lake = drawn(preview).find((one) => one.lake)!.lake!, stream = drawn(preview).find((one) => !one.lake)!.streams[0];
    expect(lake.level - stream.points[stream.points.length - 1][1]).toBeCloseTo(0.06, 2);
    // It ends a step past the shore, so there is never water on water.
    expect(stream.points[stream.points.length - 1][0]).toBeLessThan(22);
    expect(stream.ends).toEqual([true, false]);
    for (let x = 12; x < 30; x += 0.5) expect(groundHeight(preview.terrain, x, 0)).toBeLessThan(waterLevelAt(preview, x, 0) ?? -9);
  });

  it("ends at the shore of a lake that is wider than the circle it was saved with", () => {
    const lake = { kind: "lake", center: [60, 0], radius_m: 20, level_m: 4 }, basin: Height = (x, z) => Math.hypot(x - 60, z) < 30 ? 2 : 9 - Math.max(0, x) * 0.05;
    const [{ streams: [stream] }] = drawn(world(basin, [water("river", [[-60, 0, 0], [60, 0, 0]])], { water: { visible: true, kind: "lake", level_m: 4, bodies: [lake] } as unknown as Preview["water"] })), last = stream.points[stream.points.length - 1];
    expect(last[0]).toBeGreaterThan(28);
    expect(last[0]).toBeLessThan(38);
    expect(last[1]).toBeCloseTo(3.94, 2);
  });

  it("is waded through, and stops who can't stand in it", () => {
    const shallow = world(() => 5, [water("river", WAY)]), middle = drawn(shallow)[0].streams[0].points.slice(10, 40).map(([x, , z]) => ({ x, z }));
    expect(waterLevelAt(shallow, 10, -10)).toBeCloseTo(4.7, 2);
    expect(waterLevelAt(shallow, 10, 40)).toBeNull();
    // Here and there a stone lies in the way.
    expect(middle.filter((spot) => canWalk(spot, shallow, undefined, 4)).length).toBeGreaterThan(24);
    // Nobody starts in the water.
    expect(middle.some((spot) => canWalk(spot, shallow))).toBe(false);
    const deep = world(() => 5, [water("river", WAY, { depth: 4, width: 14 })]);
    expect(middle.some((spot) => canWalk(spot, deep, undefined, 4))).toBe(false);
    expect(wading(0)).toBe(1);
    expect(wading(1)).toBeLessThan(0.5);
  });

  it("lets nothing grow in it", () => {
    const preview = world(() => 5, [water("river", WAY)]), use = groundUse(preview, 512), at = (x: number, z: number, c: number) => use[(Math.round((z / SIZE + 0.5) * 511) * 512 + Math.round((x / SIZE + 0.5) * 511)) * 4 + c];
    expect(at(10, -10, 2)).toBe(255);
    expect(at(10, 40, 2)).toBe(0);
    expect(at(10, -10, 3)).toBeLessThan(100);
  });

  it("leaves one of the world's own rivers alone until its size changes", () => {
    const own = { id: "own", label: "River", width_m: 14, points: Array.from({ length: 41 }, (_, i): Point => [-80 + i * 4, 3, Math.sin(i / 5) * 8]) }, rivers = [own] as unknown as Preview["rivers"], land: Height = (x, z) => Math.abs(z - Math.sin((x + 80) / 20) * 8) < 5 ? 2 : 5;
    const plain = world(land, [], { rivers }), at = (z: number) => groundHeight(plain.terrain, 0, z), middle = Math.sin(4) * 8, before = [0, 6, 9, 20].map((off) => at(middle + off));
    const feature = water("river", own.points.filter((_, i) => i % 2 === 0), { id: "own", width: 14 }), show = (more: Partial<WaterFeature>) => onSolidGround({ ...plain, water_features: [{ ...feature, ...more }] });
    show({ color: "#00aa44" });
    expect([0, 6, 9, 20].map((off) => at(middle + off))).toEqual(before);
    show({ depth: 3 });
    expect(at(middle)).toBeLessThan(0.4);
    show({ width: 28 });
    expect(at(middle + 9)).toBeLessThan(3);
    show({ width: 7 });
    expect(at(middle + 6)).toBeGreaterThan(3);
    expect(at(middle)).toBeLessThan(2.4);
  });
});

describe("a lake that somebody draws", () => {
  for (const [name, land] of Object.entries(LANDS)) it(`has a shore all around and is deepest in the middle on ${name}`, () => {
    const preview = world(land, [water("surface", [[5, 0, 5], [35, 0, 5]], { width: 36, depth: 3 })]), lake = drawn(preview)[0].lake!, mesh = poolMesh(lake).getAttribute("position");
    for (let i = 2; i < mesh.count; i += 2) expect(groundHeight(preview.terrain, mesh.getX(i), mesh.getZ(i))).toBeGreaterThan(lake.level);
    expect(lake.level - groundHeight(preview.terrain, 5, 5)).toBeGreaterThan(2.7);
    for (const [x, z] of lake.shore) { const beside = groundHeight(preview.terrain, 5 + (x - 5) * 0.93, 5 + (z - 5) * 0.93); expect(beside).toBeLessThan(lake.level + 0.05); expect(beside).toBeGreaterThan(lake.level - 1); }
  });
});

describe("a waterfall that somebody draws", () => {
  const cliff: Height = (x) => x < 0 ? 20 : Math.max(8, 20 - x * 1.4);

  it("leaves a cliff with rock behind it and lands in a pool", () => {
    const preview = world(cliff, [water("waterfall", [[-1, 0, 0], [12, 0, 0]], { width: 6 })]), [{ fall, streams }] = drawn(preview), [top, foot] = fall!;
    expect(top[1]).toBeGreaterThan(19);
    expect(foot[1]).toBeLessThan(8);
    expect(foot[1]).toBeGreaterThan(7);
    // The rock stands right behind the water, and the water lands where it's deep.
    expect(groundHeight(preview.terrain, top[0] - 0.6, 0)).toBeGreaterThan(19);
    expect(groundHeight(preview.terrain, top[0] + 1.6, 0)).toBeLessThan(foot[1]);
    expect(foot[1] - groundHeight(preview.terrain, foot[0], 0)).toBeGreaterThan(0.6);
    expect(streams).toHaveLength(2);
    for (const [x, y, z] of edges(streamMesh(streams[1])).slice(5)) expect(groundHeight(preview.terrain, x, z), `${x.toFixed(1)}, ${z.toFixed(1)}`).toBeGreaterThan(y);
  });

  it("goes on where a river comes to the edge", () => {
    const preview = world(cliff, [water("river", [[-80, 0, 10], [-40, 0, -4], [-1, 0, 0]], { id: "r", width: 6 }), water("waterfall", [[-1, 0, 0], [12, 0, 0]], { width: 6 })]);
    const river = drawn(preview).find(({ feature }) => feature.id === "r")!.streams[0], { fall } = drawn(preview).find((one) => one.fall)!;
    expect(river.points[river.points.length - 1][1]).toBeCloseTo(fall![0][1] - 0.06, 1);
  });
});
