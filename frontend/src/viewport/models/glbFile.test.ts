import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { toWorkOn } from "./dress";
import { closeGlb, openGlb, under, withNamedPictures, without, type Glb } from "./glbFile";

const { readFile } = await import("node:fs/promises" as string) as { readFile: (path: string) => Promise<Uint8Array> };
const open = async (path: string) => new Uint8Array(await readFile(`public/models/${path}`)).buffer;
const triangles = ({ json }: Glb) => json.meshes!.flatMap(({ primitives }) => primitives).reduce((sum, { indices }) => sum + (json.accessors![indices!].count as number) / 3, 0);

describe("a model's file", () => {
  it("comes out as it went in", async () => {
    const file = await open("cars/sedan.glb"), again = openGlb(closeGlb(openGlb(file)).buffer);
    expect(again.json).toEqual(openGlb(file).json);
    expect(again.data.length).toBeGreaterThanOrEqual(openGlb(file).json.buffers![0].byteLength);
  });

  it("is one level with plain part names when somebody wants to change it", async () => {
    const file = await open("cars/sedan.glb"), whole = openGlb(file), made = toWorkOn(file), one = openGlb(made.buffer), names = one.json.nodes!.map(({ name }) => name!);
    expect(names).toEqual(expect.arrayContaining(["Body", "Door_FL", "Wheel_RR", "SteeringWheel"]));
    expect(names.some((name) => /LOD|UCX/.test(name))).toBe(false);
    expect(triangles(one)).toBeLessThan(triangles(whole));
    // What only the lighter copies needed is gone from the file too.
    expect(made.length).toBeLessThan(file.byteLength * 0.95);
    for (const { byteOffset = 0, byteLength } of one.json.bufferViews!) expect(byteOffset + byteLength).toBeLessThanOrEqual(one.data.length);
    // The same corners, in the same places.
    const corner = (glb: Glb, node: string) => {
      const { mesh } = glb.json.nodes!.find(({ name }) => name!.replace("_LOD0", "") === node)!, at = glb.json.accessors![glb.json.meshes![mesh!].primitives[0].attributes.POSITION], view = glb.json.bufferViews![at.bufferView!];
      const start = glb.data.byteOffset + (view.byteOffset ?? 0) + ((at.byteOffset as number | undefined) ?? 0);
      return Array.from(new Uint8Array(glb.data.buffer.slice(start, start + 24)));
    };
    for (const part of ["Body", "Door_FL", "Wheel_RR"]) expect(corner(one, part)).toEqual(corner(whole, part));
  });

  it("keeps a skeleton whole, and only stops drawing what isn't wanted", () => {
    const glb: Glb = { data: new Uint8Array(4), json: { scenes: [{ nodes: [0, 1] }], nodes: [{ name: "Body" }, { name: "UCX_Body" }], skins: [{ joints: [0] }] } };
    expect(without(glb, (name) => name.startsWith("UCX")).json).toMatchObject({ scenes: [{ nodes: [0] }], nodes: [{ name: "Body" }, { name: "UCX_Body" }] });
  });

  it("stands at the origin at the size it has in the world", () => {
    const glb: Glb = { data: new Uint8Array(), json: { scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: "Statue" }] } }, { json } = under(glb, "Grandpa", [2, 3, 2], [-1, -0.5, 0]);
    expect(json.scenes![0].nodes).toEqual([1]);
    const { translation, scale, children } = json.nodes![1], place = new THREE.Matrix4().compose(new THREE.Vector3(...translation!), new THREE.Quaternion(), new THREE.Vector3(...scale!));
    expect(children).toEqual([0]);
    expect(new THREE.Vector3(1, 0.5, 0).applyMatrix4(place).length()).toBeCloseTo(0);
  });

  it("calls its pictures what they show", () => {
    const { json } = withNamedPictures({ data: new Uint8Array(), json: { textures: [{ name: "T_brick_Normal", source: 1 }], images: [{}, {}] } });
    expect(json.images).toEqual([{}, { name: "T_brick_Normal" }]);
  });
});
