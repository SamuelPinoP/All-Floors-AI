import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { closeGlb, openGlb, type Glb } from "./glbFile";
import { checkRoundTrip } from "./roundTrip";

// The studio's own code has no types for Node, which only tests run in.
const { readFile } = await import("node:fs/promises" as string) as { readFile: (path: string) => Promise<Uint8Array> };
/** Files that Blender wrote: art/round_trip.py. */
const files = Object.fromEntries(await Promise.all(["crate", "crate_back", "crate_lost"].map(async (name) => [name, new Uint8Array(await readFile(`src/viewport/models/fixtures/${name}.glb`)).buffer] as const)));
const open = (name: string) => openGlb(files[name]);
const size = async (glb: Glb) => {
  const plain = structuredClone(glb.json);
  // There is no page here to draw pictures on.
  delete plain.materials; delete plain.textures; delete plain.images;
  for (const { primitives } of plain.meshes!) for (const part of primitives) delete part.material;
  const { scene } = await new GLTFLoader().parseAsync(closeGlb({ json: plain, data: glb.data }).buffer, "");
  return new THREE.Box3().setFromObject(scene).getSize(new THREE.Vector3()).toArray().map((side) => Number(side.toFixed(2)));
};

describe("a model that comes back from another program (#449)", () => {
  it("is taken as it is when nothing got lost in Blender", () => {
    const back = open("crate_back"), { file, mended, lost } = checkRoundTrip(open("crate"), back);
    expect([mended, lost]).toEqual([[], []]);
    expect(file).toEqual(back);
  });

  it("had its lighter copy and the shape to bump into made again by Blender, from what changed", () => {
    const width = (name: string, at: string) => { const { json } = open(name), node = json.nodes!.find((each) => each.name === at)!; return (json.accessors![json.meshes![node.mesh!].primitives[0].attributes.POSITION] as { max: number[] }).max[0]; };
    for (const part of ["SM_Crate_LOD0", "SM_Crate_LOD1", "UCX_SM_Crate_01"]) expect(width("crate_back", part) / width("crate", part), part).toBeCloseTo(1.5, 1);
  });

  it("gets its size back, and says what is gone for good", async () => {
    const first = open("crate"), back = open("crate_lost"), { file, mended, lost } = checkRoundTrip(first, back);
    expect(mended).toEqual(["It came back 100 times as large, because that program counts in another unit. It has its size again.", "Its lighter copies for the distance are gone. The studio makes new ones."]);
    expect(lost).toEqual([
      "The picture of its color, its bumps and the picture of its roughness and metal are gone. The file no longer says where on the model pictures go (its UVs), so they can't be put back.",
      "Lid and SM_Crate aren't there by their names any more.",
    ]);
    expect((await size(back))[0]).toBe(150);
    expect((await size(file))[0]).toBe(1.5);
  });

  it("gets its pictures back from the first one while it still knows where they go", () => {
    const first = open("crate"), back = open("crate_back"), { json } = back;
    // A program that only keeps the color.
    for (const material of json.materials!) { delete material.normalTexture; delete (material.pbrMetallicRoughness as Record<string, unknown>).metallicRoughnessTexture; }
    const { file, mended, lost } = checkRoundTrip(first, back), [material] = file.json.materials!;
    expect(lost).toEqual([]);
    expect(mended).toEqual(["Its bumps and the picture of its roughness and metal were missing, and came back from the first model."]);
    const bytes = ({ json: { textures, images, bufferViews }, data }: Glb, index: number) => { const { byteOffset = 0, byteLength } = bufferViews![images![textures![index].source!].bufferView!]; return data.slice(byteOffset, byteOffset + byteLength); };
    const at = (one: typeof material) => [(one.normalTexture as { index: number }).index, (one.pbrMetallicRoughness as { metallicRoughnessTexture: { index: number } }).metallicRoughnessTexture.index];
    const now = at(material), then = at(first.json.materials![0]);
    now.forEach((index, i) => expect(bytes(file, index)).toEqual(bytes(first, then[i])));
    // One that writes no surfaces at all gets the only one there was.
    delete json.materials;
    for (const { primitives } of json.meshes!) for (const part of primitives) delete part.material;
    const bare = checkRoundTrip(first, back);
    expect(bare.lost).toEqual([]);
    expect(bare.file.json.materials).toHaveLength(1);
    expect(openGlb(closeGlb(bare.file).buffer).json.images!.length).toBeGreaterThanOrEqual(3);
  });

  it("may have changed a lot without being taken for another unit", () => {
    const first = open("crate"), larger = (by: number) => { const glb = open("crate"); for (const node of glb.json.nodes!) { node.scale = [by, by, by]; node.translation = node.translation!.map((value) => value * by); } return checkRoundTrip(first, glb).mended; };
    expect(larger(3)).toEqual([]);
    expect(larger(0.3)).toEqual([]);
    expect(larger(20)).toEqual([]);
    expect(larger(0.01)[0]).toMatch(/^It came back 100 times smaller/);
    expect(larger(0.0254)[0]).toMatch(/^It came back 39 times smaller/);
  });
});
