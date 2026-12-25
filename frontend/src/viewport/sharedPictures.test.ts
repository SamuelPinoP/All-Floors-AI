import { describe, expect, it } from "vitest";
import { sharePictures } from "./sharedPictures";

/** A model file with one shape and some pictures, the way the exporter lays them out. */
function model(shape: number[], pictures: Record<string, number[]>): Uint8Array {
  const parts = [shape, ...Object.values(pictures)], bin: number[] = [];
  const bufferViews = parts.map((part) => {
    const view = { buffer: 0, byteOffset: bin.length, byteLength: part.length };
    bin.push(...part, ...Array.from({ length: -part.length & 3 }, () => 0));
    return view;
  });
  const names = Object.keys(pictures);
  const json = new TextEncoder().encode(JSON.stringify({
    buffers: [{ byteLength: bin.length }], bufferViews, accessors: [{ bufferView: 0 }],
    images: names.map((_, i) => ({ mimeType: "image/jpeg", bufferView: i + 1 })), textures: names.map((name, source) => ({ source, name })),
  }));
  const text = [...json, ...Array.from({ length: -json.length & 3 }, () => 0x20)], head = new Uint8Array(20), view = new DataView(head.buffer);
  [0x46546c67, 2, 28 + text.length + bin.length, text.length, 0x4e4f534a].forEach((value, i) => view.setUint32(i * 4, value, true));
  const between = new Uint8Array(8);
  new DataView(between.buffer).setUint32(0, bin.length, true);
  new DataView(between.buffer).setUint32(4, 0x004e4942, true);
  return new Uint8Array([...head, ...text, ...between, ...bin]);
}

function read(glb: Uint8Array) {
  const view = new DataView(glb.buffer, glb.byteOffset), length = view.getUint32(12, true), start = 28 + length;
  const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + length)));
  const part = (at: number) => { const { byteOffset, byteLength } = json.bufferViews[at]; return [...glb.subarray(start + byteOffset, start + byteOffset + byteLength)]; };
  return { json, part, size: view.getUint32(8, true) };
}

const brick = [1, 2, 3, 4, 5], door = [9, 8, 7], shape = [40, 41, 42, 43, 44, 45];

describe("pictures that several models share", () => {
  it("go into a folder once, and each model still finds its own shape and pictures", () => {
    const { files, textures } = sharePictures([
      { name: "SM_House", bytes: model(shape, { T_brick: brick, T_door: door }) }, { name: "SM_Shop", bytes: model([50, 51], { T_brick: brick }) },
    ]);
    expect([...textures]).toEqual([["T_brick.jpg", new Uint8Array(brick)]]);
    const house = read(files[0].bytes), shop = read(files[1].bytes);
    expect(house.size).toBe(files[0].bytes.length);
    expect(house.json.images).toEqual([{ mimeType: "image/jpeg", name: "T_brick", uri: "Textures/T_brick.jpg" }, { mimeType: "image/jpeg", name: "T_door", bufferView: 1 }]);
    expect(house.part(house.json.accessors[0].bufferView)).toEqual(shape);
    expect(house.part(house.json.images[1].bufferView)).toEqual(door);
    expect(house.json.buffers).toEqual([{ byteLength: 12 }]);
    expect(shop.part(shop.json.accessors[0].bufferView)).toEqual([50, 51]);
  });
  it("keep apart when two different ones have the same name", () => {
    const one = model(shape, { T_wall: brick }), other = model(shape, { T_wall: door });
    const { files, textures } = sharePictures([one, one, other, other].map((bytes, i) => ({ name: `SM_${i}`, bytes })));
    expect([...textures.keys()]).toEqual(["T_wall.jpg", "T_wall_2.jpg"]);
    expect(files.map(({ bytes }) => read(bytes).json.images[0].uri)).toEqual(["Textures/T_wall.jpg", "Textures/T_wall.jpg", "Textures/T_wall_2.jpg", "Textures/T_wall_2.jpg"]);
  });
  it("stay inside a model that is alone", () => {
    const { files, textures } = sharePictures([{ name: "SM_House", bytes: model(shape, { T_brick: brick }) }]);
    expect(textures.size).toBe(0);
    expect(read(files[0].bytes).part(1)).toEqual(brick);
  });
});
