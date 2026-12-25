import * as THREE from "three";
import { unzipSync } from "three/examples/jsm/libs/fflate.module.js";
import { describe, expect, it } from "vitest";
import { hullOf, packScene, packZip, PackNames, placementOf, trianglesOf } from "./gamePack";

const red = new THREE.MeshStandardMaterial({ name: "Red" }), blue = new THREE.MeshStandardMaterial({ name: "Blue" });
const ball = (detail: number, material: THREE.Material = red) => new THREE.Mesh(new THREE.SphereGeometry(1, detail, detail), material);

/** The smallest model file there is: a header and no parts. */
const emptyModel = new Uint8Array(new Uint32Array([0x46546c67, 2, 24, 4, 0x4e4f534a, 0x20207d7b]).buffer);

describe("a game-ready pack", () => {
  it("gives every model a name that game engines take, and never the same one twice", () => {
    const names = new PackNames();
    expect(["Café table", "Cafe Table", "橋", "Bench 3"].map((name) => names.take(name))).toEqual(["SM_Cafe_table", "SM_Cafe_Table_02", "SM_Model", "SM_Bench_3"]);
  });
  it("holds levels of detail and a shape to collide with, under the names Unity and Unreal read", () => {
    const group = packScene({ name: "SM_Ball", levels: [[ball(32), ball(16, blue)], [ball(12)], [ball(6)]] });
    expect(group.children.map(({ name }) => name)).toEqual(["SM_Ball_LOD0", "SM_Ball_LOD1", "SM_Ball_LOD2", "UCX_SM_Ball_01"]);
    const [finest, middle, lightest] = trianglesOf(group);
    expect(finest).toBeGreaterThan(middle);
    expect(middle).toBeGreaterThan(lightest);
    expect((group.children[0] as THREE.Mesh).material).toEqual([red, blue]);
  });
  it("keeps a wheel as a part of its own that turns around its hub", () => {
    const wheel = (detail: number) => { const mesh = ball(detail, blue); mesh.userData.apart = "Wheel_FL"; mesh.position.set(3, 1, 0); return mesh; };
    const group = packScene({ name: "SM_Car", levels: [[ball(16), wheel(16)], [ball(8), wheel(8)]] }), [car, simple] = group.children, [part] = car.children as THREE.Mesh[];
    expect([part.name, simple.children[0].name]).toEqual(["SM_Car_Wheel_FL_LOD0", "SM_Car_Wheel_FL_LOD1"]);
    expect(part.position.toArray()).toEqual([3, 1, 0]);
    part.geometry.computeBoundingSphere();
    expect(part.geometry.boundingSphere!.center.length()).toBeLessThan(0.01);
    expect(trianglesOf(group)[0]).toBe(2 * trianglesOf(packScene({ name: "SM_Ball", levels: [[ball(16)]] }))[0]);
    const hull = (group.children[2] as THREE.Mesh).geometry;
    hull.computeBoundingBox();
    expect(hull.boundingBox!.max.x).toBeCloseTo(4, 1);
  });
  it("collides with the walls of a building instead of with all of it, so people can walk in", () => {
    const solids = [new THREE.BoxGeometry(1, 1, 1), new THREE.BoxGeometry(2, 1, 1)], group = packScene({ name: "SM_House", levels: [[ball(12)]], solids });
    expect(group.children.map(({ name }) => name)).toEqual(["SM_House_LOD0", "UCX_SM_House_01", "UCX_SM_House_02"]);
    expect((group.children[2] as THREE.Mesh).geometry).toBe(solids[1]);
  });
  it("leaves out a level that is no lighter than the one before", () => {
    const group = packScene({ name: "SM_Box", levels: [[ball(8)], [ball(8)], [ball(4)]] });
    expect(group.children.map(({ name }) => name)).toEqual(["SM_Box_LOD0", "SM_Box_LOD1", "UCX_SM_Box_01"]);
  });
  it("wraps a simple closed shape around everything", () => {
    const hull = hullOf(ball(24))!, at = hull.getAttribute("position");
    hull.computeBoundingBox();
    expect(at.count / 3).toBeLessThan(110);
    for (const axis of ["x", "y", "z"] as const) {
      expect(hull.boundingBox!.max[axis]).toBeCloseTo(1, 1);
      expect(hull.boundingBox!.min[axis]).toBeCloseTo(-1, 1);
    }
  });
  it("says where each copy stands, in a file next to the models", async () => {
    const place = placementOf("SM_Crate", "Crate 1", new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(3, 1, -2));
    expect(place).toEqual({ model: "SM_Crate", name: "Crate 1", position: [3, 1, -2], rotation: [0, 0.7071, 0, 0.7071], scale: [1, 1, 1] });
    const zip = packZip("My town", [{ name: "SM_Crate", bytes: emptyModel }], ["  SM_Crate: 12 triangles"], [place]);
    const files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
    expect(Object.keys(files).sort()).toEqual(["Models/SM_Crate.glb", "README.txt", "placements.json"]);
    expect(JSON.parse(new TextDecoder().decode(files["placements.json"])).placements).toEqual([place]);
    expect(new TextDecoder().decode(files["README.txt"])).toContain("SM_Crate: 12 triangles");
  });
});
