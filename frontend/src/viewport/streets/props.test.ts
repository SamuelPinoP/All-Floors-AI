import * as THREE from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SceneObject } from "../../types";
import { quality } from "../quality";
import { carIn, carOf } from "./carKinds";
import { propFile, propModel, Props, propScale } from "./props";

const files = vi.hoisted(() => ({ missing: new Set<string>() }));
vi.mock("../models/library", () => ({
  openModel: async (group: string, name: string) => {
    if (files.missing.has(name)) throw new Error("no file");
    if (group === "cars") {
      const part = (material: string, clear = false) => ({
        name, material: new THREE.MeshStandardMaterial({ name: material, transparent: clear, vertexColors: true, emissiveMap: material === "M_Car_Trim" ? new THREE.Texture() : null }),
        levels: [4, 3, 2, 1].map((n) => { const box = new THREE.BoxGeometry(1, 1, 1, n, n, n); return box.setAttribute("color", new THREE.BufferAttribute(new Float32Array(box.getAttribute("position").count * 4).fill(0.5), 4)); }),
      });
      return { ...part("M_Car_Paint"), also: [part("M_Car_Trim"), part("M_Car_Glass", true)] };
    }
    if (name.startsWith("tree")) {
      const part = (material: string) => ({ name, levels: [new THREE.PlaneGeometry(1, 1)], material: new THREE.MeshStandardMaterial({ name: material, side: THREE.DoubleSide, alphaTest: material === "Leaves" ? 0.5 : 0 }) });
      return { ...part(name === "tree-felled" ? "Cut wood" : "Bark"), also: name === "tree-felled" ? [part("Bark")] : [part("Leaves")] };
    }
    // Made in another program, with no lighter copies.
    if (name === "vase") return { name, levels: [new THREE.SphereGeometry(0.5, 40, 30)], material: new THREE.MeshStandardMaterial(), made: { size: new THREE.Vector3(1, 1, 1), foot: new THREE.Vector3() } };
    const levels = [3, 2, 1].map((n) => {
      const box = new THREE.BoxGeometry(1, 1, 1, n, n, n);
      box.setAttribute("_paint", new THREE.BufferAttribute(new Float32Array(box.getAttribute("position").count).fill(1), 1));
      return box;
    });
    return { name, levels, material: new THREE.MeshStandardMaterial() };
  },
}));

const thing = (prop_kind: string, x = 0, size: [number, number, number] = [1.2, 1.2, 1.2], more: Partial<SceneObject> = {}) =>
  ({ id: `${prop_kind}${x}`, label: prop_kind, kind: prop_kind === "streetlight" ? "streetlight" : "prop", prop_kind, category: "Props", position: [x, 0, 0], size, rotation_y: 0, color: "#b8323c", accent: "#ffd9a1", emissive: 0, ...more }) as unknown as SceneObject;
const shown = (props: Props) => (props.children as THREE.InstancedMesh[]).map(({ count }) => count);

describe("street things from finished models", () => {
  beforeEach(() => files.missing.clear());

  it("knows which model draws what, and leaves things with a surface of their own alone", () => {
    expect(propModel(thing("bench"), true)).toBe("bench");
    expect(propModel(thing("streetlight"), true)).toBe("streetlight_old");
    expect(propModel(thing("streetlight"), false)).toBe("streetlight_modern");
    expect(propModel(thing("billboard"), false)).toBeNull();
    // What the Add panel puts down looks the same as what the world came with.
    expect(propModel(thing("bench", 0, [2, 1, 1], { library_asset_id: "bench" }), true)).toBe("bench");
    expect(propModel(thing("crate", 0, [1, 1, 1], { material: {} as SceneObject["material"] }), false)).toBeNull();
  });
  it("makes a thing as large as it was asked to be", () => {
    expect(propScale("streetlight_old", [0.45, 4, 0.45]).toArray()).toEqual([0.5, 0.5, 0.5]);
    const small = propScale("crate", [1, 1, 1]), large = propScale("crate", [2, 1, 1]);
    expect(large.x).toBeCloseTo(small.x * 2);
    expect(large.y).toBeCloseTo(small.y);
  });
  it("draws near things finer than far ones and can say which one was picked", async () => {
    const props = new Props(quality("high"), () => {}), near = thing("crate", 1), far = thing("crate", 60);
    props.place([near, far].map((object) => ({ object, name: "crate" as const, y: 0 })));
    expect(props.waiting).toBe(1);
    await props.ready;
    props.update(new THREE.Vector3(0, 1, 0));
    expect(props.waiting).toBe(0);
    expect(shown(props)).toEqual([1, 0, 1]);
    expect(props.children[0].userData.ids).toEqual([near.id]);
    const ray = new THREE.Raycaster(new THREE.Vector3(1, 0.2, 5), new THREE.Vector3(0, 0, -1)), [hit] = ray.intersectObjects(props.children);
    expect(hit.object.userData.ids[hit.instanceId!]).toBe(near.id);
  });
  it("moves, hides and puts back one thing", async () => {
    const props = new Props(quality("high"), () => {}), crate = thing("crate");
    props.place([{ object: crate, name: "crate", y: 0 }]);
    await props.ready;
    const at = () => { const m = new THREE.Matrix4(); (props.children[0] as THREE.InstancedMesh).getMatrixAt(0, m); return new THREE.Vector3().setFromMatrixPosition(m).x; };
    props.move(crate.id, { ...crate, position: [3, 0, 0] });
    expect(at()).toBe(3);
    props.reset();
    expect(at()).toBe(0);
  });
  it("says so when a model couldn't be opened, so the thing is drawn another way", async () => {
    files.missing.add("bench");
    const changed = vi.fn(), props = new Props(quality("high"), changed), bench = thing("bench");
    props.place([{ object: bench, name: "bench", y: 0 }]);
    await props.ready;
    expect(changed).toHaveBeenCalledWith(true);
    expect(props.modelOf(bench, true)).toBeNull();
  });
  it("gives every car a model that stays the same, and vans the van", () => {
    const car = (seed: number, type = "car") => thing("vehicle", 0, [2.2, 1.7, 4.8], { kind: "vehicle", asset: { archetype: "vehicle", params: { seed, type }, materials: {} } as unknown as SceneObject["asset"] });
    const picked = Array.from({ length: 60 }, (_, seed) => propModel(car(seed + 1), false));
    expect(new Set(picked)).toEqual(new Set(["sedan", "hatch", "suv", "coupe"]));
    expect(picked).toEqual(Array.from({ length: 60 }, (_, seed) => propModel(car(seed + 1), false)));
    expect(propModel(car(7, "van"), false)).toBe("van");
    // One that somebody picked goes before its seed, and anything unknown doesn't.
    const chosen = (params: object) => ({ ...car(7), asset: { ...car(7).asset!, params: { seed: 7, type: "car", ...params } } }) as SceneObject;
    expect([propModel(chosen({ car: "coupe" }), false), carOf(chosen({ car: "coupe" })), propModel(chosen({ car: "tank" }), false)]).toEqual(["coupe", "coupe", propModel(car(7), false)]);
    expect(carOf(thing("bench", 0, [1, 1, 1]))).toBeNull();
    expect(propScale("sedan", [2.2, 1.7, 4.8]).toArray()).toEqual([1, 1, 1]);
  });
  it("paints a car but not its tyres, lets light through its glass and lights its lamps at night", async () => {
    const props = new Props(quality("high"), () => {}), car = thing("vehicle", 0, [2.2, 1.7, 4.8], { kind: "vehicle" }), name = propModel(car, false)!;
    expect(name).toBe(carIn({ seed: 1 }));
    props.place([{ object: car, name, y: 0, up: [0.2, 1, 0] }]);
    await props.ready;
    const [paint, trim, glass] = [0, 4, 8].map((i) => props.children[i] as THREE.InstancedMesh), lamps = trim.material as THREE.MeshStandardMaterial, turned = new THREE.Matrix4();
    expect(paint.instanceColor!.getX(0)).toBeGreaterThan(paint.instanceColor!.getY(0) * 2);
    expect(trim.instanceColor).toBeNull();
    expect([paint.castShadow, trim.castShadow, glass.castShadow]).toEqual([true, true, false]);
    const day = lamps.emissiveIntensity;
    props.light(1);
    expect(lamps.emissiveIntensity).toBeGreaterThan(day * 5);
    // It leans with the road it stands on.
    paint.getMatrixAt(0, turned);
    expect(new THREE.Vector3(0, 1, 0).transformDirection(turned).x).toBeCloseTo(0.196, 2);
    const parts = props.alone(car, false)!;
    expect(parts.map(({ material }) => (material as THREE.Material).name)).toEqual(["M_Car_Paint", "M_Car_Trim", "M_Car_Glass"]);
    expect(parts[1].geometry.getAttribute("color").getX(0)).toBeCloseTo(0.5);
    expect(props.carOf(car, false)!.name).toBe(name);
  });
  it("draws a model that somebody brought at the size of its object, with its own pictures", async () => {
    const asset = { archetype: "own_model", params: { model: "m0123" }, materials: {} } as unknown as SceneObject["asset"];
    const props = new Props(quality("high"), () => {}), statue = thing("statue", 0, [2, 5, 3], { asset, material: {} as SceneObject["material"], library_asset_id: "own_m0123" });
    expect(propModel(statue, false)).toBe("own/m0123");
    expect(propScale("own/m0123", [2, 5, 3]).toArray()).toEqual([2, 5, 3]);
    expect(propFile("own/m0123")).toBe("own/m0123.glb");
    props.place([{ object: statue, name: "own/m0123", y: 0 }]);
    await props.ready;
    expect((props.children[0] as THREE.InstancedMesh).instanceColor).toBeNull();
    expect(props.alone(statue, false)![0].scale.toArray()).toEqual([2, 5, 3]);
  });
  it("draws copies of a brought model lighter further away, and hands every level to files for games", async () => {
    const asset = { archetype: "own_model", params: { model: "vase" }, materials: {} } as unknown as SceneObject["asset"], changed = vi.fn();
    const props = new Props(quality("high"), changed), vases = [1, 12, 90].map((x) => thing("vase", x, [1, 1, 1], { asset, library_asset_id: "own_vase" }));
    props.place(vases.map((object) => ({ object, name: "own/vase" as const, y: 0 })));
    await props.ready;
    const material = (props.children[0] as THREE.InstancedMesh).material;
    await props.lighter;
    props.update(new THREE.Vector3(0, 0, 0));
    expect(shown(props)).toEqual([1, 1, 1]);
    // The surface stays the one that was already prepared.
    expect((props.children as THREE.InstancedMesh[]).every((mesh) => mesh.material === material)).toBe(true);
    expect(changed).toHaveBeenLastCalledWith(false);
    const [full, half, eighth] = [0, 1, 2].map((level) => props.alone(vases[0], false, level)![0].geometry.index!.count / 3);
    expect(half).toBeLessThanOrEqual(full / 2);
    expect(eighth).toBeLessThan(full / 6);
    props.dispose();
  });
  it("moves a tree that was changed in the world's own wind, and its shadow with it", async () => {
    const wind = { time: { value: 3 }, strength: { value: 0.5 }, direction: { value: new THREE.Vector2(1, 0) } };
    const own = (model: string) => thing(model, 0, [6, 9, 6], { asset: { archetype: "own_model", params: { model }, materials: {} } as unknown as SceneObject["asset"], library_asset_id: `own_${model}` });
    const drawn = async (model: string, blows: typeof wind | null) => {
      const props = new Props(quality("high"), () => {}, blows), object = own(model);
      props.place([{ object, name: `own/${model}`, y: 0 }]);
      await props.ready;
      return props.children as THREE.InstancedMesh[];
    };
    const compiled = (material: THREE.Material) => {
      const shader = { uniforms: {} as Record<string, unknown>, vertexShader: "#include <begin_vertex>", fragmentShader: "#include <normal_fragment_begin>" };
      material.onBeforeCompile(shader as never, null as never);
      return shader;
    };
    const [bark, leaves] = await drawn("tree1", wind);
    for (const { material, customDepthMaterial } of [bark, leaves]) for (const part of [material as THREE.Material, customDepthMaterial!]) {
      const shader = compiled(part);
      expect(shader.uniforms).toEqual({ treeTime: wind.time, treeWind: wind.strength, treeWay: wind.direction });
      expect(shader.vertexShader).toContain("swayedOwn(position, instanceMatrix)");
    }
    expect((leaves.customDepthMaterial as THREE.MeshDepthMaterial).alphaTest).toBe(0.5);
    // Light shines through leaves, not through wood.
    expect(compiled(leaves.material as THREE.Material).fragmentShader).toContain("LEAF_THROUGH");
    expect(compiled(bark.material as THREE.Material).fragmentShader).not.toContain("LEAF_THROUGH");
    // A trunk that lies on the ground stays still, and so does everything in a picture without wind.
    for (const [model, blows] of [["tree-felled", wind], ["tree1", null]] as const) expect((await drawn(model, blows)).every(({ customDepthMaterial }) => !customDepthMaterial)).toBe(true);
  });
  it("exports a thing by itself with its paint in its colour", async () => {
    const props = new Props(quality("high"), () => {}), machine = thing("vending_machine");
    props.place([{ object: machine, name: "vending_machine", y: 0 }]);
    await props.ready;
    const mesh = props.alone(machine, false)![0], colour = mesh.geometry.getAttribute("color");
    expect(colour.getX(0)).toBeGreaterThan(colour.getY(0) * 2);
    expect(mesh.geometry.hasAttribute("_paint")).toBe(false);
  });
});
