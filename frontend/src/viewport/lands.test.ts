import { expect, test } from "vitest";
import type { Preview } from "../types";
import { landsOf } from "./lands";
import { groundKinds, KINDS } from "./terrainSurface";
import { inBody, waterLevelAt } from "./water";

const floor = (number: number, x: number, z: number, more: object = {}) => ({ number, name: `Floor ${number}`, x, z, size_m: 200, turn: 0, theme: "natural", preset: "canyon", seed: 9, relief_m: 40, ...more });
const world = (floors: object[]) => ({ theme: "natural", terrain: { preset: "hills", seed: 3, size_m: 1000, relief_m: 60 }, floors }) as unknown as Preview;

test("every place belongs to one land: the master's or a floor's", () => {
  const [own, canyon] = landsOf(world([floor(1, 100, 100)]));
  expect([own.preset, canyon.preset, canyon.relief]).toEqual(["hills", "canyon", 40]);
  for (const [x, z, mine] of [[100, 100, false], [165, 100, false], [205, 100, false], [225, 100, true], [-300, 0, true]] as const) {
    expect(own.holds(x, z)).toBe(mine);
    expect(canyon.holds(x, z)).toBe(!mine);
  }
});

test("a floor's own places turn with it", () => {
  const out = [0, 1, 2, 3].map((turn) => landsOf(world([floor(1, 100, 50, { turn })]))[1].out(10, 0).map(Math.round));
  expect(out).toEqual([[110, 50], [100, 40], [90, 50], [100, 60]]);
});

test("floors with the same land share one kind of ground, and there is always room for the master's", () => {
  const { kinds, floors } = groundKinds(world([floor(1, 0, 0), floor(2, 300, 0), floor(3, -300, 0, { preset: "hills" })]));
  expect(kinds).toHaveLength(2);
  // The third is the master's own kind, so nothing changes there.
  expect(floors.map(([x, , , kind]) => [x, kind])).toEqual([[0, 1], [300, 1]]);
  const many = groundKinds(world(["natural", "coastal", "cyberpunk", "post_apocalyptic", "fantasy", "industrial"].flatMap((theme, i) => [floor(i * 2 + 1, i * 210 - 500, 0, { theme }), floor(i * 2 + 2, i * 210 - 500, 300, { theme, preset: "mountains" })])));
  expect(many.kinds.length).toBeLessThanOrEqual(KINDS);
  expect(many.floors.every(([, , , kind]) => kind < many.kinds.length)).toBe(true);
});

test("a lake of a floor ends at the floor", () => {
  const lake = { id: "l", kind: "lake" as const, center: [0, 0] as [number, number], radius_m: 100, level_m: 7, area: [-50, -50, 50, 50] as [number, number, number, number], apart: [[20, 20, 40, 40]] as Array<[number, number, number, number]> };
  expect([inBody(lake, 0, 0), inBody(lake, 60, 0), inBody(lake, 30, 30), inBody(lake, 45, 45)]).toEqual([true, false, false, true]);
  const preview = { water: { visible: true, kind: "lake", level_m: 7, bodies: [lake] } } as unknown as Preview;
  expect([waterLevelAt(preview, 0, 0), waterLevelAt(preview, 60, 0)]).toEqual([7, null]);
});
