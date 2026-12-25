import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { anyModel } from "./anyModel";

const wood = new THREE.MeshStandardMaterial({ name: "Wood" }), glass = new THREE.MeshStandardMaterial({ name: "Glass", transparent: true });
const part = (name: string, material: THREE.Material, [x, y, z]: number[], size: number[]) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
  mesh.name = name;
  mesh.position.set(x, y, z);
  return mesh;
};
const triangles = ({ index }: THREE.BufferGeometry) => index!.count / 3;

describe("a model from any program", () => {
  it("stands on the ground in a box of one metre, whatever its size and place were", () => {
    const file = new THREE.Group().add(part("Top", wood, [40, 300, 0], [200, 20, 100]), part("Foot", wood, [40, 245, 0], [20, 90, 20]));
    const { levels: [shape], also } = anyModel(file, "table");
    shape.computeBoundingBox();
    expect(also).toBeUndefined();
    expect(triangles(shape)).toBe(24);
    for (const [corner, want] of [[shape.boundingBox!.min, [-0.5, 0, -0.5]], [shape.boundingBox!.max, [0.5, 1, 0.5]]] as const) {
      corner.toArray().forEach((value, i) => expect(value).toBeCloseTo(want[i], 5));
    }
  });
  it("keeps one shape for each material, and draws what light passes through last", () => {
    const { material, also } = anyModel(new THREE.Group().add(part("Pane", glass, [0, 1, 0], [1, 1, 0.1]), part("Frame", wood, [0, 0, 0], [1, 1, 1])), "window");
    expect([material, ...also!.map((more) => more.material)]).toEqual([wood, glass]);
  });
  it("uses the lighter copies of a file made for games, and leaves out what is only there to collide with", () => {
    const fine = part("SM_Crate_LOD0", wood, [0, 0.5, 0], [1, 1, 1]), light = part("SM_Crate_LOD1", wood, [0, 0.5, 0], [1, 1, 1]), group = new THREE.Group();
    fine.geometry = new THREE.BoxGeometry(1, 1, 1, 4, 4, 4);
    group.name = "Lamp_LOD1";
    group.add(part("Bulb", glass, [0, 0.5, 0], [0.1, 0.1, 0.1]));
    const { levels, also } = anyModel(new THREE.Group().add(fine, light, group, part("UCX_SM_Crate_01", wood, [0, 5, 0], [9, 9, 9])), "crate");
    expect(levels.map(triangles)).toEqual([192, 12]);
    expect(also![0].levels.map(triangles)).toEqual([0, 12]);
  });
  it("turns a mirrored part the right way out", () => {
    const side = part("Side", wood, [2, 0, 0], [1, 1, 1]);
    side.scale.x = -1;
    const { levels: [shape] } = anyModel(new THREE.Group().add(side), "side"), at = shape.getAttribute("position"), out = new THREE.Vector3(), corners = [0, 1, 2].map(() => new THREE.Vector3());
    for (let i = 0; i < shape.index!.count; i += 3) {
      corners.forEach((corner, k) => corner.fromBufferAttribute(at, shape.index!.getX(i + k)).sub(new THREE.Vector3(0, 0.5, 0)));
      out.copy(corners[1]).sub(corners[0]).cross(corners[2].clone().sub(corners[0]));
      expect(out.dot(corners[0])).toBeGreaterThan(0);
    }
  });
  it("says so when a file holds nothing to see", () => {
    expect(() => anyModel(new THREE.Group().add(part("UBX_Crate", wood, [0, 0, 0], [1, 1, 1])), "none")).toThrow("no model");
  });
});
