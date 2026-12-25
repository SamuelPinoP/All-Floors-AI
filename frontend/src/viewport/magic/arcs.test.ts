import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { dice } from "../treeShapes";
import { crooked, fork } from "./arcs";

const from = new THREE.Vector3(3, 34, -2), to = new THREE.Vector3(0, 0, 0);

describe("lightning", () => {
  it("is crooked, but starts and ends where it should", () => {
    const line = crooked(from, to, 0.16, 6, dice(5));
    expect(line).toHaveLength(65);
    expect(line[0].distanceTo(from)).toBe(0);
    expect(line[64].distanceTo(to)).toBe(0);
    const straight = new THREE.Line3(from, to), on = new THREE.Vector3();
    const strays = line.map((point) => straight.closestPointToPoint(point, false, on).distanceTo(point));
    expect(Math.max(...strays)).toBeGreaterThan(0.6);
    expect(Math.max(...strays)).toBeLessThan(from.distanceTo(to) * 0.3);
  });

  it("branches from its main line, thinner and dimmer the further they go", () => {
    const [main, ...branches] = fork(from, to, 0.055, 7, 6, dice(9));
    expect(main.power).toBe(1);
    expect(branches.length).toBe(7 * 3);
    for (const branch of branches) {
      expect(branch.power).toBeLessThan(0.7);
      expect(branch.wide).toBeLessThan(main.wide);
      expect(branch.to).toBeGreaterThan(branch.from);
    }
    // The first branches start on the main line.
    const nearest = Math.min(...main.points.map((point) => point.distanceTo(branches[0].points[0])));
    expect(nearest).toBe(0);
  });
});
