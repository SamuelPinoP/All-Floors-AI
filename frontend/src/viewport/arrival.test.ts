import { Object3D } from "three";
import { describe, expect, it, vi } from "vitest";
import type { Preview } from "../types";
import { Arrival, arrivalParts } from "./arrival";

const world = (kinds: string[], wet = true) =>
  ({ objects: kinds.map((kind, i) => ({ id: `${i}`, kind })), water: { visible: wet }, rivers: [] }) as unknown as Preview;

describe("a new world appears", () => {
  it("in the order land, water, plants, buildings", () => {
    expect(arrivalParts(world(["prop", "building", "tree"]))).toEqual(["Land", "Water", "Plants", "Buildings"]);
  });

  it("without the parts it doesn't have", () => {
    expect(arrivalParts(world(["tree"], false))).toEqual(["Land", "Plants"]);
    expect(arrivalParts(world(["prop"], false))).toEqual(["Land", "Things"]);
  });

  it("one part at a time, each rising to its place", () => {
    const said = vi.fn(), trees = new Object3D(), houses = new Object3D();
    houses.position.y = 2;
    const arrival = new Arrival(said);
    arrival.start([
      { part: "Plants", seconds: 1, begin: () => ({ rise: [trees], depth: 10, later: [houses] }) },
      { part: "Buildings", seconds: 1, begin: () => ({ rise: [houses], depth: 20 }) },
    ]);
    arrival.update(0);
    expect([trees.position.y, houses.visible]).toEqual([-10, false]);
    arrival.update(5);
    arrival.update(5.5);
    expect(trees.position.y).toBeGreaterThan(-10);
    expect(trees.position.y).toBeLessThan(0);
    arrival.update(6);
    expect(trees.position.y).toBeCloseTo(0);
    arrival.update(6.1);
    expect([houses.visible, houses.position.y]).toEqual([true, -18]);
    arrival.update(6.2);
    arrival.update(7.2);
    expect(houses.position.y).toBeCloseTo(2);
    expect(arrival.active).toBe(false);
    expect(said.mock.calls.map(([part]) => part)).toEqual(["Plants", "Plants", "Buildings", null]);
  });

  it("all at once when it is cut short", async () => {
    const trees = new Object3D(), houses = new Object3D();
    const arrival = new Arrival(() => undefined);
    arrival.start([{ part: "Plants", seconds: 1, begin: () => ({ rise: [trees], depth: 10, later: [houses] }) }]);
    arrival.update(0);
    const settled = arrival.settled();
    arrival.stop();
    await settled;
    expect([trees.position.y, houses.visible, arrival.active]).toEqual([0, true, false]);
  });
});
