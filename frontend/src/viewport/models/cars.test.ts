import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { beforeAll, describe, expect, it, vi } from "vitest";
import catalog from "./catalog.json";
import { dressed } from "./dress";
import { inOnePiece } from "./library";

// The studio's own code has no types for Node, which only tests run in.
const { readFile } = await import("node:fs/promises" as string) as { readFile: (path: string) => Promise<Uint8Array> };
const open = async (name: string) => new Uint8Array(await readFile(`public/models/cars/${name}.glb`)).buffer;
const parse = async (file: ArrayBuffer) => (await new GLTFLoader().parseAsync(file, "")).scene;

describe("car models", () => {
  beforeAll(() => {
    // Pictures aren't looked at here, and there is no browser to open them.
    vi.stubGlobal("self", globalThis);
    vi.stubGlobal("createImageBitmap", async () => ({ width: 1, height: 1, close: () => {} }));
  });

  it.each(Object.keys(catalog.cars))("%s stands on the road with paint, trim and glass at every distance", async (name) => {
    const model = inOnePiece(await parse(await open(name)), name), box = new THREE.Box3(), { size, triangles } = catalog.cars[name as keyof typeof catalog.cars];
    expect([model, ...model.also!].map(({ material }) => material.name)).toEqual(["M_Car_Paint", "M_Car_Trim", "M_Car_Glass"]);
    for (const { levels } of [model, ...model.also!]) { levels[0].computeBoundingBox(); box.union(levels[0].boundingBox!); }
    expect(box.min.y).toBeCloseTo(0, 1);
    box.getSize(new THREE.Vector3()).toArray().forEach((side, i) => expect(side).toBeCloseTo(size[i], 1));
    expect(triangles.map((_, i) => [model, ...model.also!].reduce((sum, { levels }) => sum + levels[i].index!.count / 3, 0))).toEqual(triangles);
    expect(model.also![1].material.transparent).toBe(true);
  });
  it("goes into a game with its own name and paint, and with doors and wheels that turn", async () => {
    const file = dressed(await open("sedan"), "SM_sedan", "SM_Red_car", new THREE.Color("#a5382f")), scene = await parse(file.buffer as ArrayBuffer), names: string[] = [], paints = new Set<string>();
    scene.traverse((item) => {
      names.push(item.name);
      if (item instanceof THREE.Mesh && item.material.name === "M_Car_Paint") paints.add(item.material.color.getHexString());
    });
    expect(names).toContain("SM_Red_car_LOD0");
    expect(names).toContain("UCX_SM_Red_car_01");
    expect(names.some((name) => name.includes("sedan"))).toBe(false);
    expect([...paints]).toEqual(["a5382f"]);
    for (const part of ["Door_FL", "Door_RR", "Bonnet", "Boot", "SteeringWheel", "Wheel_FL"]) expect(scene.getObjectByName(`${part}_LOD0`)!.position.length()).toBeGreaterThan(0.3);
  });
});
