import * as THREE from "three";
import { strFromU8, unzipSync } from "three/examples/jsm/libs/fflate.module.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { openGlb } from "../models/glbFile";
import { toGlb } from "../worldExport";
import { forUnreal, heaps, placeOf } from "./glb";
import { scatterMeadow } from "./meadow";
import { checkBox, unrealProject } from "./project";

/** Enough of the browser's file reader for the exporter. */
class Reader {
  result: ArrayBuffer | null = null;
  onloadend: (() => void) | null = null;
  readAsArrayBuffer(blob: Blob) { void blob.arrayBuffer().then((data) => { this.result = data; this.onloadend?.(); }); }
}

beforeAll(() => { vi.stubGlobal("FileReader", Reader); });
afterAll(() => { vi.unstubAllGlobals(); });

const WHITE = new THREE.MeshStandardMaterial({ name: "Wall", color: "#808080" });
const bytes = async (scene: THREE.Object3D) => new Uint8Array(await (await toGlb(scene)).arrayBuffer());

/** Two boxes of different colours in one mesh, as walls and their trim are. */
function painted(name: string, colours: string[]) {
  const box = new THREE.BoxGeometry(1, 1, 1).toNonIndexed(), count = box.getAttribute("position").count, colour = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) new THREE.Color(colours[Math.floor(i / count * colours.length)]).toArray(colour, i * 3);
  box.setAttribute("color", new THREE.BufferAttribute(colour, 3));
  const mesh = new THREE.Mesh(box, WHITE);
  mesh.name = name;
  return mesh;
}

/** A model as the pack has it: three levels, a door of its own and two boxes to collide with. */
function house() {
  const group = new THREE.Group(), fine = painted("SM_House_LOD0", ["#ff0000", "#00ff00"]), door = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 0.1), WHITE);
  group.name = "SM_House";
  door.name = "SM_House_Door 1_LOD0";
  door.position.set(2, 0, 3);
  fine.add(door);
  group.add(fine, painted("SM_House_LOD1", ["#ff0000", "#00ff00"]), painted("SM_House_LOD2", ["#ff0000"]));
  for (const i of [1, 2]) { const solid = new THREE.Mesh(new THREE.BoxGeometry(i, 1, 1), WHITE); solid.name = `UCX_SM_House_0${i}`; group.add(solid); }
  return group;
}

describe("a model for Unreal", () => {
  it("has one name for each mesh, which says what it is", async () => {
    const { bytes: file, parts } = forUnreal(await bytes(house()), "SM_House", false), { json } = openGlb(file.slice().buffer);
    expect(json.meshes!.map(({ name }) => name).sort()).toEqual(["SM_House", "SM_House_Door_1", "SM_House_Far1", "SM_House_Far2", "UCX_SM_House_01", "UCX_SM_House_02"]);
    expect(json.nodes!.filter(({ mesh }) => mesh !== undefined).every(({ name, mesh }) => name === json.meshes![mesh!].name)).toBe(true);
    expect(parts).toEqual({ SM_House_Door_1: [2, 0, 3] });
  });

  it("has its colours in its surfaces, with every triangle once", async () => {
    const { bytes: file } = forUnreal(await bytes(house()), "SM_House", false), { json } = openGlb(file.slice().buffer), body = json.meshes!.find(({ name }) => name === "SM_House")!;
    expect(body.primitives.every(({ attributes }) => !("COLOR_0" in attributes))).toBe(true);
    expect(body.primitives.length).toBe(2);
    const grey = new THREE.Color("#808080").r, factors = body.primitives.map(({ material }) => (json.materials![material!].pbrMetallicRoughness as { baseColorFactor: number[] }).baseColorFactor.map((value) => Math.round(value * 100) / 100));
    expect(factors).toContainEqual([Math.round(grey * 100) / 100, 0, 0, 1]);
    expect(factors).toContainEqual([0, Math.round(grey * 100) / 100, 0, 1]);
    expect(body.primitives.reduce((sum, { indices }) => sum + (json.accessors![indices!] as unknown as { count: number }).count, 0)).toBe(36);
    // The same paint is the same surface, whichever level wears it.
    expect(new Set(json.materials!.map(({ name }) => name)).size).toBe(json.materials!.length);
  });

  it("keeps a few heaps of colour, however many there are", () => {
    const many = Array.from({ length: 300 }, (_, i) => [i / 300, 0.5, 1 - i / 300]), sorted = heaps(many, 6);
    expect(sorted.length).toBeLessThanOrEqual(6);
    expect(sorted.flatMap(({ of }) => of).sort((a, b) => a - b)).toEqual(many.map((_, i) => i));
    expect(heaps([[0.5, 0.5, 0.5], [0.501, 0.5, 0.5]], 6)).toHaveLength(1);
  });
});

describe("a project for Unreal", () => {
  const spots = scatterMeadow(["SM_Grass_1", "SM_Flower_Poppy"], [10, -4], (x) => (x > 10 ? 1 : 0), (x) => x / 10);

  it("holds the script, the models and where everything stands", async () => {
    const file = await bytes(house()), land = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), WHITE);
    land.name = "Terrain";
    const thing = { position: [1, 2, 3], rotation: [0, 0, 0, 1], scale: [1, 1, 1] };
    const zip = await unrealProject({
      title: "Two houses!", files: [{ name: "SM_House", bytes: file, kind: "Buildings" }, { name: "SK_Wolf", bytes: file, kind: "Creatures" }],
      placements: [{ model: "SM_House", name: "House 1", ...thing }, { model: "SK_Wolf", name: "Wolf", ...thing }],
      land: await bytes(land), water: null, meadow: spots, sun: { way: [0, 1, 0], night: 0 }, haze: 0.001, clouds: 0.5, start: [0, 0, 0, 0],
    });
    const inside = unzipSync(new Uint8Array(await zip.arrayBuffer())), read = (path: string) => strFromU8(inside[`Two_houses/${path}`]);
    expect(Object.keys(inside).sort()).toEqual(["Config/DefaultEngine.ini", "Content/Python/build_world.py", "README.txt", "Two_houses.uproject", "World/Models/SM_Check.glb", "World/Models/SM_House.glb", "World/Models/SM_Land.glb", "World/world.json"].map((path) => `Two_houses/${path}`));
    expect(read("Config/DefaultEngine.ini")).toContain("+StartupScripts=build_world.py");
    expect(JSON.parse(read("Two_houses.uproject")).Plugins[0]).toEqual({ Name: "PythonScriptPlugin", Enabled: true });
    const world = JSON.parse(read("World/world.json"));
    expect(world.models.map(({ name, solid }: { name: string; solid: string }) => [name, solid])).toEqual([["SM_Land", "itself"], ["SM_House", "shapes"]]);
    expect(world.placements.map(({ name }: { name: string }) => name)).toEqual(["House 1", "Land"]);
  });

  it("has a box to measure by, where the script expects it", async () => {
    const { json } = openGlb((await bytes(checkBox())).slice().buffer), node = json.nodes!.find(({ mesh }) => mesh !== undefined)!;
    const { min, max } = json.accessors![json.meshes![node.mesh!].primitives[0].attributes.POSITION] as unknown as { min: number[]; max: number[] };
    expect([placeOf(node), min, max]).toEqual([[10, 0, 0], [1, 2, 3], [2, 4, 6]]);
  });

  it("has grass where the land is green, thickest at the start", () => {
    const grass = spots.SM_Grass_1, near = (row: number[], low: number, high: number) => { const far = Math.hypot(row[0] - 10, row[2] + 4); return far >= low && far < high; };
    expect(grass.length).toBeGreaterThan(5000);
    expect(grass.every(([x, y]) => x > 10 && Math.abs(y - x / 10) < 0.001)).toBe(true);
    const share = (low: number, high: number) => grass.filter((row) => near(row, low, high)).length / (high ** 2 - low ** 2);
    expect(share(0, 20)).toBeGreaterThan(share(50, 70) * 1.3);
    expect(spots.SM_Flower_Poppy.length).toBeLessThan(grass.length * 0.2);
    expect(scatterMeadow(["SM_Flower_Poppy"], [0, 0], () => 1, () => 0)).toEqual({});
  });
});
