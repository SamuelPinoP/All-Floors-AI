import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { quality } from "../quality";
import { treeShape } from "../treeShapes";
import { CloseLeaves, type NearTree } from "./closeLeaves";
import { firSpray } from "./needles";
import { sprigShape } from "./sprigs";

const tree = (at: [number, number, number], kind: "broadleaf" | "pine" = "broadleaf"): NearTree => ({
  kind, at: new THREE.Vector3(...at), turn: 0.7, width: 7, height: 11, leaf: new THREE.Color("#3f6b3b"), sprigs: treeShape(kind, 1, 0).sprigs!,
});
const leaves = (reach = 8, most = 200) => new CloseLeaves(reach, most, "", {}, 1024, true);
const drawn = (close: CloseLeaves) => close.children.map((mesh) => mesh as THREE.InstancedMesh);

describe("leaves with a shape of their own (#538)", () => {
  it("are the ones that were photographed, with far fewer corners", () => {
    for (const [make, share] of [[sprigShape, 0.2], [firSpray, 0.15]] as const) for (const look of [0, 1]) {
      const whole = make(look), spare = make(look, true), sizes = [whole, spare].map((geometry) => {
        geometry.computeBoundingBox();
        return geometry.boundingBox!.getSize(new THREE.Vector3());
      });
      expect(spare.index!.count).toBeLessThan(whole.index!.count * share);
      expect(sizes[0].distanceTo(sizes[1])).toBeLessThan(0.06);
    }
  });

  it("aren't flat: a leaf bends and folds", () => {
    const spare = sprigShape(0, true), z = Array.from({ length: spare.getAttribute("position").count }, (_, i) => spare.getAttribute("position").getZ(i));
    expect(Math.max(...z) - Math.min(...z)).toBeGreaterThan(0.2);
  });

  it("take the place of every card within reach, and of no other", () => {
    const close = leaves(8, 5000), one = tree([0, 0, 0]), eye = new THREE.Vector3(3, 6, 0);
    close.update(eye, () => [one]);
    const within = one.sprigs.filter((sprig) => {
      const heart = sprig.way.clone().multiplyScalar(0.5).add(sprig.base).multiply(new THREE.Vector3(7, 11, 7)).applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.7);
      return heart.distanceTo(eye) < 8.4;
    });
    expect(drawn(close).reduce((sum, mesh) => sum + mesh.count, 0)).toBe(within.length);
    expect(close.uniforms.leafReach.value).toBe(8);
  });

  it("are never more than the graphics card is asked for: the rest stay cards", () => {
    const close = leaves(8, 150);
    close.update(new THREE.Vector3(2, 6, 0), () => [tree([0, 0, 0]), tree([4, 0, 0], "pine")]);
    expect(drawn(close).reduce((sum, mesh) => sum + mesh.count, 0)).toBe(150);
    expect(close.uniforms.leafReach.value).toBeLessThan(8);
    expect(close.uniforms.leafReach.value).toBeGreaterThan(0);
  });

  it("are looked for again after a few steps, and are gone when no tree is near", () => {
    const close = leaves(), asked: number[] = [], near = (trees: NearTree[]) => (metres: number) => { asked.push(metres); return trees; };
    close.update(new THREE.Vector3(3, 6, 0), near([tree([0, 0, 0])]));
    close.update(new THREE.Vector3(3.1, 6, 0), near([tree([0, 0, 0])]));
    expect(asked).toHaveLength(1);
    close.update(new THREE.Vector3(30, 6, 0), near([]));
    expect(drawn(close).every((mesh) => mesh.count === 0)).toBe(true);
    expect(close.uniforms.leafReach.value).toBe(0);
  });

  it("fit into what every graphics card can take: 16 lists of corners", () => {
    const close = leaves();
    close.ready(["broadleaf", "pine"]);
    for (const mesh of drawn(close)) expect(Object.keys(mesh.geometry.attributes).length + 4 + 1).toBeLessThanOrEqual(16);
  });

  it("stay away in Low", () => {
    expect(quality("low").closeLeaves[0]).toBe(0);
    for (const name of ["medium", "high", "ultra"] as const) expect(quality(name).closeLeaves[0]).toBeGreaterThanOrEqual(6);
  });
});
