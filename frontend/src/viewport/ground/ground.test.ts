import { describe, expect, it } from "vitest";
import * as THREE from "three";
import type { Preview } from "../../types";
import { groundHeight } from "../playWorld";
import { finer, gridHeight, seated, shapeGround } from "./shape";
import { groundPiece, GroundTiles } from "./tiles";

const SIZE = 192, N = 49;
function world(height: (x: number, z: number) => number, more: Partial<Preview> = {}): Preview {
  const heights = Array.from({ length: N * N }, (_, i) => height((i % N) / (N - 1) * SIZE - SIZE / 2, Math.floor(i / N) / (N - 1) * SIZE - SIZE / 2));
  return { terrain: { size_m: SIZE, resolution: N, heights, water_level_m: 0 }, water: { visible: false, kind: "none", level_m: 0 }, objects: [], roads: [], rivers: [], ...more } as unknown as Preview;
}
const hills = (x: number, z: number) => Math.sin(x / 17) * 6 + Math.cos(z / 23) * 5;

describe("the finer ground", () => {
  it("goes through a world's own points and is closer to the hill between them", () => {
    const preview = world(hills), { terrain } = preview, shape = shapeGround(preview);
    expect(shape.times).toBe(4);
    let rough = 0, fine = 0;
    for (let i = 0; i < 400; i++) {
      const x = (i * 0.7548776662 % 1 - 0.5) * SIZE * 0.9, z = (i * 0.569840291 % 1 - 0.5) * SIZE * 0.9;
      rough += Math.abs(gridHeight(terrain.heights, N, SIZE, x, z) - hills(x, z));
      fine += Math.abs(groundHeight(terrain, x, z) - hills(x, z));
    }
    expect(fine).toBeLessThan(rough / 3);
    for (const [x, z] of [[0, 0], [-40, 24], [88, -72]]) expect(groundHeight(terrain, x, z)).toBeCloseTo(hills(x, z), 4);
  });

  it("keeps flat ground beside a slope flat, so houses don't sink in or float", () => {
    const { terrain } = shapeGroundOf(world((x) => x < 20 ? 3 : 3 + (x - 20) * 0.8));
    for (let x = -90; x <= 20; x += 0.7) expect(groundHeight(terrain, x, 11.3)).toBeCloseTo(3, 5);
  });

  it("is straight along the rim, where the land outside begins", () => {
    const { terrain } = shapeGroundOf(world(hills));
    for (let z = -96; z <= 96; z += 1) expect(groundHeight(terrain, -96, z)).toBeCloseTo(gridHeight(terrain.heights, N, SIZE, -96, z), 4);
  });

  it("gives a river that crosses the points at an angle two even banks", () => {
    // Only the points inside the river were lowered, as in the backend: a staircase of holes.
    const way = [0.8, 0.6], off = (x: number, z: number) => Math.abs(x * way[1] - z * way[0]), bed = (x: number, z: number) => off(x, z) < 5 ? -1 : 0.9;
    const rivers = [{ id: "r", width_m: 10 + 4 * 0.9, points: [[-80, 0, -60], [0, 0, 0], [80, 0, 60]] }] as unknown as Preview["rivers"];
    const smooth = shapeGroundOf(world(bed, { rivers })).terrain, plain = world(bed).terrain;
    const spread = (terrain: Preview["terrain"], away: number) => {
      const levels = Array.from({ length: 80 }, (_, i) => (i - 40) * 1.5).map((along) => groundHeight(terrain, along * way[0] + away * way[1], along * way[1] - away * way[0]));
      return Math.max(...levels) - Math.min(...levels);
    };
    expect(spread(plain, 6)).toBeGreaterThan(1);
    for (const [away, most] of [[6, 0.7], [-6, 0.7], [7.5, 0.25], [-7.5, 0.25]]) expect(spread(smooth, away), `${away} m from the middle`).toBeLessThan(most);
    expect(groundHeight(smooth, 0, 0)).toBeLessThan(-0.7);
  });

  it("raises no banks where a river runs into a lake", () => {
    const rivers = [{ id: "r", width_m: 13.6, points: [[-80, 0, 0], [80, 0, 0]] }] as unknown as Preview["rivers"];
    const water = { visible: true, kind: "lake", level_m: 0, bodies: [{ kind: "lake", center: [50, 0], radius_m: 45, level_m: 0 }] } as unknown as Preview["water"];
    const { terrain } = shapeGroundOf(world((x) => x > 10 ? -3 : 1, { rivers, water }));
    for (let x = 20; x < 80; x += 3) for (const z of [-9, -7, 7, 9]) expect(groundHeight(terrain, x, z)).toBeLessThan(-2);
  });

  it("carries trees along, and leaves what hangs in the air", () => {
    const { terrain } = shapeGroundOf(world(hills)), x = 13.1, z = -21.7, y = gridHeight(terrain.heights, N, SIZE, x, z);
    expect(seated({ position: [x, y, z] }, terrain).position[1]).toBeCloseTo(groundHeight(terrain, x, z), 5);
    expect(seated({ position: [x, y + 8, z] }, terrain).position[1]).toBe(y + 8);
  });

  it("keeps its shape while the land stays the same", () => {
    const before = world(hills), shape = shapeGround(before), after = { ...before, terrain: { ...before.terrain, heights: [...before.terrain.heights] } };
    expect(shapeGround(after, before)).toBe(shape);
    expect(shapeGround({ ...after, terrain: { ...after.terrain, heights: after.terrain.heights.map((h) => h + 1) } })).not.toBe(shape);
  });
});

function shapeGroundOf(preview: Preview): Preview { shapeGround(preview); return preview; }

describe("the drawn ground", () => {
  it("is where feet are", () => {
    const preview = world(hills), piece = groundPiece(shapeGround(preview), 0, 0, 192, 192, 1, false), at = piece.getAttribute("position");
    const mesh = new THREE.Mesh(piece), ray = new THREE.Raycaster();
    for (const [x, z] of [[3.3, 7.9], [-50.2, 61.7], [90.4, -90.1]]) {
      ray.set(new THREE.Vector3(x, 100, z), new THREE.Vector3(0, -1, 0));
      expect(100 - ray.intersectObject(mesh)[0].distance).toBeCloseTo(groundHeight(preview.terrain, x, z), 3);
    }
    expect(at.count).toBe(193 * 193);
  });

  it("has more points near the viewer and no gaps between tiles", () => {
    const ground = new GroundTiles(shapeGround(world(hills)), new THREE.MeshBasicMaterial(), "medium");
    expect(ground.update(new THREE.Vector3(-90, 5, -90))).toBe(true);
    const counts = ground.children.map((tile) => (tile as THREE.Mesh).geometry.index!.count);
    expect(counts[0]).toBeGreaterThan(counts.at(-1)! * 3);
    expect(ground.update(new THREE.Vector3(-90, 5, -89))).toBe(false);
    const ray = new THREE.Raycaster();
    ground.updateMatrixWorld(true);
    for (let x = -95.5; x < 96; x += 3.7) {
      ray.set(new THREE.Vector3(x, 60, -32), new THREE.Vector3(0, -1, 0));
      expect(ray.intersectObject(ground, true).length).toBeGreaterThan(0);
    }
    ground.dispose();
  });
});

describe("a big world", () => {
  it("has ground as fine as a small one near the viewer, without many more triangles in all", () => {
    expect([finer(193, 600), finer(257, 800), finer(513, 2000), finer(257, 2000), finer(257, 1200)]).toEqual([3, 3, 4, 8, 4]);
    const n = 257, size = 2000, heights = Array.from({ length: n * n }, (_, i) => Math.sin(i % n / 9) * 8);
    const preview = { terrain: { size_m: size, resolution: n, heights, water_level_m: 0 }, water: { visible: false, kind: "none", level_m: 0 }, objects: [], roads: [], rivers: [] } as unknown as Preview;
    const shape = shapeGround(preview), tiles = new GroundTiles(shape, new THREE.MeshBasicMaterial(), "medium");
    expect(shape.side).toBeGreaterThan(1025);
    tiles.update(new THREE.Vector3(0, 10, 0));
    const drawn = tiles.children.map((tile) => (tile as THREE.Mesh).geometry), triangles = drawn.reduce((sum, geometry) => sum + geometry.index!.count / 3, 0);
    expect(tiles.children.length).toBeLessThanOrEqual(256);
    expect(triangles).toBeLessThan(800_000);
    tiles.dispose();
  });
});
