import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { River } from "../../types";
import { surroundings } from "../surroundings";
import { banksOf, ledOn, riversBeyond } from "./beyond";
import { riverMesh } from "./courses";

const n = 65, size = 400, half = size / 2, cell = size / (n - 1);
/** A river that crosses the world from west to east, 0.01 metres down for each metre. */
const river = (more: Partial<River> = {}): River => ({
  id: "river_1", label: "River", width_m: 14, widths_m: Array.from({ length: 41 }, () => 14),
  points: Array.from({ length: 41 }, (_, i) => [-half + i * 10, 6 - i * 0.1, 8 * Math.sin(i / 5)] as [number, number, number]), ...more,
});
const world = (preset: string, height: (x: number, z: number) => number) => ({
  resolution: n, size_m: size, relief_m: 90, preset, seed: 7, heights: Array.from({ length: n * n }, (_, i) => height((i % n) * cell - half, Math.floor(i / n) * cell - half)),
});
/** Land that is higher the further it lies from the river, and goes on like that. */
const valley = (x: number, z: number) => 8 + Math.abs(z) * 0.2 + Math.sin(x / 40) * 2;
const between = <T,>(list: T[]) => list.slice(1).map((next, i) => [list[i], next] as const);

describe("rivers past the edge of the world", () => {
  it("lead on from both ends: down where a river leaves, up to where it comes from", () => {
    const [down, up] = riversBeyond([river()], size, valley, null);
    expect(down.points[0]).toEqual(river().points[40]);
    expect(up.points[0]).toEqual(river().points[0]);
    for (const [a, b] of between(down.points)) { expect(b[1]).toBeLessThanOrEqual(a[1]); expect(Math.hypot(b[0] - a[0], b[2] - a[2])).toBeCloseTo(12, 3); }
    for (const [a, b] of between(up.points)) expect(b[1]).toBeGreaterThanOrEqual(a[1]);
    // Both get away from the world, and thin out where nobody can see them any more.
    for (const { points, widths } of [down, up]) {
      const [x, , z] = points[points.length - 1];
      expect(Math.max(Math.abs(x), Math.abs(z))).toBeGreaterThan(size);
      expect(widths[1]).toBeCloseTo(14, 1);
      expect(widths[widths.length - 1]).toBeLessThan(4);
    }
    expect(riversBeyond([river()], size, valley, null)).toEqual([down, up]);
  });

  it("leave a river alone that ends inside the world or in the sea, and stop at the shore", () => {
    const short = river({ points: river().points.slice(6, 30), widths_m: river().widths_m!.slice(6, 30) });
    expect(riversBeyond([short], size, valley, null)).toEqual([]);
    expect(riversBeyond([river()], size, valley, 2)).toHaveLength(1);
    const coast = riversBeyond([river()], size, (x) => 9 - x * 0.03, 0.5)[0], mouth = coast.points[coast.points.length - 1];
    expect(mouth[1]).toBeCloseTo(0.5, 5);
    expect(9 - mouth[0] * 0.03).toBeLessThan(0.5);
  });

  it("lie in a bed with dry banks, and leave the world's own edge as it is", () => {
    const hills = (x: number, z: number) => valley(x, z) + Math.max(0, x - half) * 0.1, streams = riversBeyond([river()], size, hills, null), banks = banksOf(streams, false);
    const ground = (x: number, z: number) => { const edge = Math.max(Math.abs(x), Math.abs(z)) - half; return banks.bed(x, z, banks.valley(x, z, hills(x, z), edge), edge); };
    for (const { points, widths } of streams) for (let i = 3; i < points.length - 8; i++) {
      const [x, y, z] = points[i], [bx, , bz] = points[i + 1], long = Math.hypot(bx - x, bz - z), aside = widths[i] / 2 + 3.5;
      expect(ground(x, z)).toBeLessThan(y - 0.7);
      for (const side of [-1, 1]) expect(ground(x - (bz - z) / long * aside * side, z + (bx - x) / long * aside * side)).toBeGreaterThan(y + 0.4);
    }
    expect(ground(half, 3)).toBe(hills(half, 3));
    expect(ground(half + 90, half + 600)).toBe(hills(half + 90, half + 600));
  });

  it("run through the land's own triangles without a gap between them", () => {
    const terrain = world("hills", valley), bare = surroundings(terrain, null, 0.13), land = surroundings(terrain, null, 0.13, [river()]);
    expect(land.streams).toHaveLength(2);
    expect(land.riverside).toHaveLength(land.positions.length / 3);
    expect(land.indices.length).toBeLessThan(bare.indices.length * 1.4);
    // Seen from above, the triangles cover as much as before, and every side has one on its other side.
    const area = ({ positions: p, indices }: typeof land) => {
      let sum = 0;
      for (let i = 0; i < indices.length; i += 3) { const [a, b, c] = [indices[i] * 3, indices[i + 1] * 3, indices[i + 2] * 3], one = ((p[b + 2] - p[a + 2]) * (p[c] - p[a]) - (p[b] - p[a]) * (p[c + 2] - p[a + 2])) / 2; expect(one).toBeGreaterThan(0); sum += one; }
      return sum;
    };
    expect(area(land) / area(bare)).toBeCloseTo(1, 4);
    const alone = new Map<string, [number, number]>();
    for (let i = 0; i < land.indices.length; i += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]].map(([k, l]) => [land.indices[i + k], land.indices[i + l]].sort((s, t) => s - t))) { const key = `${a}-${b}`; if (!alone.delete(key)) alone.set(key, [a, b]); }
    // Where a divided triangle meets a whole one, its small sides lie on the large one.
    const at = (i: number) => new THREE.Vector3().fromArray(land.positions, i * 3), whole = bare.positions.length / 3, rim = (p: THREE.Vector3) => Math.max(Math.abs(p.x), Math.abs(p.z)) < half + 0.01;
    const sides = [...alone.values()].map(([a, b]) => ({ a, b, p: at(a), q: at(b) })), large = sides.filter(({ a, b }) => a < whole && b < whole).map(({ p, q }) => new THREE.Line3(p, q)), spot = new THREE.Vector3();
    const small = sides.filter(({ a, b, p, q }) => (a >= whole || b >= whole) && !(rim(p) && rim(q)));
    expect(small.length).toBeGreaterThan(20);
    for (const { p, q } of small) for (const end of [p, q]) expect(Math.min(...large.map((side) => side.closestPointToPoint(end, true, spot).distanceTo(end)))).toBeLessThan(0.01);
  });

  it("make one line with the river inside, from source to mouth, and bring their own depth", () => {
    const own = river(), streams = riversBeyond([own], size, valley, null), led = ledOn(own, streams);
    expect(led.points).toHaveLength(own.points.length + streams[0].points.length + streams[1].points.length - 2);
    expect(led.widths_m).toHaveLength(led.points.length);
    for (const [a, b] of between(led.points)) expect(b[1]).toBeLessThanOrEqual(a[1] + 1e-6);
    expect(ledOn({ ...own, id: "another" }, streams).points).toEqual(own.points);
    const mesh = riverMesh({ ...own, ...led }, null, 1.3, true), deep = mesh.getAttribute("deep");
    expect(deep.count).toBe(mesh.getAttribute("position").count);
    expect(deep.getX(2)).toBeGreaterThan(2.7);
    expect(riverMesh(own, null).getAttribute("deep")).toBeUndefined();
  });
});
