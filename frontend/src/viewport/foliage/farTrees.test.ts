import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { Preview, SceneObject } from "../../types";
import { Forest } from "../forest";
import { quality } from "../quality";
import { treeShape } from "../treeShapes";
import { cellFor, FarTrees, frameOf } from "./farTrees";

const wind = { time: { value: 0 }, strength: { value: 0 }, direction: { value: new THREE.Vector2(1, 0) } };
const preview = (size_m = 800, preset = "hills") => ({ terrain: { size_m, preset, relief_m: 40 }, water: { visible: false, kind: "none" } }) as unknown as Preview;
const tree = (id: string, x: number, z: number, archetype = "oak_tree") =>
  ({ id, kind: "tree", label: "Oak", position: [x, 0, z], size: [7, 11, 7], rotation_y: 0, color: "#3f6b3b", asset: { archetype, materials: {} } }) as unknown as SceneObject;
/** A graphics card that takes every order and draws nothing. */
const blind = () => new Proxy({ capabilities: { getMaxAnisotropy: () => 4 }, shadowMap: {}, getClearColor: (into: THREE.Color) => into, getClearAlpha: () => 1, getRenderTarget: () => null } as Record<string, unknown>, {
  get: (known, name) => known[name as string] ?? (() => undefined),
}) as unknown as THREE.WebGLRenderer;
interface Inside { trees: { id: string | null; at: THREE.Vector3; height: number; width: number }[]; far: FarTrees; seenFrom: THREE.Vector3; looks: (tree: object) => { key: string; fades: number[] }[] }
const inside = (forest: Forest) => forest as unknown as Inside;
const grown = (objects: SceneObject[], outside: ((x: number, z: number) => number) | null = null, world = preview(), sceneryTrees = quality("medium").sceneryTrees) => {
  const forest = new Forest({ ...quality("medium"), sceneryTrees }, wind, 4, blind());
  forest.plant(objects, world, outside);
  return forest;
};
/** Twenty oaks in the middle of the land, which is how the woods around it know what grows here. */
const some = Array.from({ length: 20 }, (_, i) => tree(`t${i}`, (i % 5) * 12, Math.floor(i / 5) * 12));

describe("pictures of trees far away (#385)", () => {
  it("fill their frame whatever the tree, and stay within the memory they may have", () => {
    for (const kind of ["oak", "willow", "poplar", "palm"] as const) {
      const { wood, leaves } = treeShape(kind, 1, 1), frame = frameOf([wood, leaves]), at = leaves!.getAttribute("position");
      for (let i = 0; i < at.count; i++) {
        expect(Math.hypot(at.getX(i), at.getZ(i))).toBeLessThanOrEqual(frame.x + 1e-6);
        expect(Math.abs(at.getY(i) - frame.y)).toBeLessThanOrEqual(frame.z + 1e-6);
      }
    }
    for (const [most, megabytes] of [[96, 60], [128, 110], [160, 220]]) for (const shapes of [1, 12, 40, 90]) {
      const cell = cellFor(shapes, most, megabytes);
      expect(cell % 8).toBe(0);
      expect(cell).toBeLessThanOrEqual(most);
      // Twelve sides, three heights, a picture of its colour and one of its shape that is half as fine, and smaller copies of both.
      if (cell > 32) expect(shapes * 12 * 3 * cell * cell * 4 * 1.25 * 4 / 3).toBeLessThanOrEqual(megabytes * 1e6);
    }
  });

  it("make room for the shapes of a world once, and let those of another go", () => {
    const far = new FarTrees(blind(), 96, 60, { sway: "", fades: "", fadeOut: "", moves: {} }, true), { wood, leaves } = treeShape("oak", 1, 1);
    const model = { wood, leaves, bark: new THREE.Texture(), barkPeak: 1, leaf: new THREE.Texture(), leafSide: 512, blurred: 0.3 };
    expect(far.want(["a", "b"])).toEqual(["a", "b"]);
    expect(far.want(["b", "a"])).toEqual([]);
    far.photograph("a", model, false);
    expect(far.has("a")).toBe(false);
    far.photograph("b", model, true);
    expect([far.has("a"), far.has("b")]).toEqual([true, true]);
    const many = Array.from({ length: 30 }, (_, i) => `n${i}`);
    expect(far.want(many)).toEqual(many);
    expect([far.knows("a"), far.has("n3")]).toEqual([false, false]);
    far.dispose();
  });

  it("come as the model goes, so no tree is ever missing or there twice", () => {
    const forest = grown(some), { far, looks, trees, seenFrom } = inside(forest);
    expect(far.mesh.count).toBe(0);
    seenFrom.set(900, 0, 0);
    expect(looks.call(forest, trees[0]).map(({ key }) => key.replace(/\d+-/, ""))).toEqual(["oak-2"]);
    forest.finish();
    expect(far.mesh.count).toBe(some.length);
    expect(looks.call(forest, trees[0]).map(({ key }) => key)).toEqual(["far"]);
    const comes = far.mesh.geometry.getAttribute("fades"), edge = 110 + trees[0].height / 2;
    seenFrom.set(trees[0].at.x + edge, 0, trees[0].at.z);
    const [model, card] = looks.call(forest, trees[0]);
    expect(card.key).toBe("far");
    expect([comes.getX(0), comes.getY(0)].map((metres) => Math.round(metres * 10))).toEqual(model.fades.slice(2).map((metres) => Math.round(metres * 10)));
    forest.dispose();
  });

  it("let one tree be dragged about without touching the others", () => {
    const forest = grown(some);
    forest.finish();
    const { mesh } = inside(forest).far, at = new THREE.Matrix4(), place = (i: number) => { mesh.getMatrixAt(i, at); return [at.elements[12], at.elements[14]]; };
    mesh.instanceMatrix.clearUpdateRanges();
    forest.show(tree("t7", 50, -33));
    expect(place(7)).toEqual([50, -33]);
    expect(place(8)).toEqual([36, 12]);
    expect(mesh.instanceMatrix.updateRanges).toEqual([{ start: 7 * 16, count: 16 }]);
    // One that turns into something without a card takes its card along.
    forest.show(tree("t7", 50, -33, "shrub"));
    expect(mesh.count).toBe(some.length - 1);
    forest.clearTrees();
    expect(mesh.count).toBe(0);
    forest.dispose();
  });
});

describe("woods on the hills around a world (#385)", () => {
  const around = (size = 800, outside: (x: number, z: number) => number = () => 20) => inside(grown(some, outside, preview(size))).trees.filter(({ id }) => !id);
  const apart = (trees: Inside["trees"]) => trees.map(({ at }) => Math.min(...trees.map((other) => other.at === at ? Infinity : Math.hypot(other.at.x - at.x, other.at.z - at.z)))).sort((a, b) => a - b);

  it("are dense, have clearings, and are the same every time", () => {
    const trees = around(), { sceneryTrees } = quality("medium");
    expect(trees.length).toBeLessThanOrEqual(sceneryTrees);
    expect(trees.length).toBeGreaterThan(sceneryTrees * 0.6);
    expect(around().slice(0, 50).map(({ at }) => at.toArray())).toEqual(trees.slice(0, 50).map(({ at }) => at.toArray()));
    for (const { at } of trees) expect(Math.max(Math.abs(at.x), Math.abs(at.z))).toBeGreaterThan(400);
    // Of some of them, most have their neighbour within a crown or two.
    const corner = trees.filter(({ at }) => at.x > 400 && at.z > 0), gaps = apart(corner);
    expect(gaps[Math.floor(gaps.length / 2)]).toBeLessThan(11);
    const fields = new Set(trees.map(({ at }) => `${Math.floor(at.x / 100)},${Math.floor(at.z / 100)}`)), all = (2 * 1360 / 100) ** 2 - (800 / 100) ** 2;
    expect(fields.size / all).toBeGreaterThan(0.15);
    expect(fields.size / all).toBeLessThan(0.9);
  }, 20_000);

  it("begin well behind the edge of the land, where their models aren't drawn any more", () => {
    for (const size of [200, 800]) {
      const near = around(size).filter(({ at }) => Math.max(Math.abs(at.x), Math.abs(at.z)) < size / 2 + 30), land = (size + 60) ** 2 - size ** 2;
      // No denser there than the land itself is, and a little where woods begin.
      expect(near.length / land).toBeLessThan(some.length / size ** 2 + 0.0016);
    }
  });

  it("are looked at only where they may be models, and none of those is missed", () => {
    const forest = grown(some, () => 20, preview(), 3000), { trees } = inside(forest), hidden = forest as unknown as { looks: (tree: unknown) => { key: string }[]; fill: () => void; batches: Map<string, { wood: THREE.InstancedMesh }> };
    forest.update(new THREE.Vector3(90, 21, 30), true);
    while (forest.waiting) forest.update(new THREE.Vector3(90, 21, 30), true);
    forest.finish();
    const looks = hidden.looks.bind(forest), models = trees.reduce((sum, tree) => sum + looks(tree).filter(({ key }) => key !== "far").length, 0);
    let asked = 0;
    hidden.looks = (tree) => { asked++; return looks(tree); };
    hidden.fill();
    expect(asked).toBeLessThan(trees.length * 0.3);
    expect([...hidden.batches.values()].reduce((sum, { wood }) => sum + (wood.visible ? wood.count : 0), 0)).toBe(models);
  }, 20_000);

  it("are models only close by, and wait for their pictures", () => {
    const forest = grown(some, () => 20), { trees, looks, seenFrom, far } = inside(forest), one = trees.find(({ id }) => !id)!, keys = (metres: number) => {
      seenFrom.set(one.at.x + metres, one.at.y, one.at.z);
      return looks.call(forest, one).map(({ key }) => key.split("-").pop());
    };
    expect(keys(300)).toEqual([]);
    expect(forest.waiting).toBe(true);
    forest.update(new THREE.Vector3(), true);
    forest.finish();
    expect(forest.waiting).toBe(false);
    expect([keys(1), keys(30), keys(120)]).toEqual([["close"], ["1"], ["far"]]);
    expect(far.mesh.count).toBe(trees.length);
    // Another kind of tree needs all pictures again when there is no room for more. They are there with the next picture.
    forest.plant([...some, ...["birch", "poplar"].flatMap((kind) => Array.from({ length: 9 }, (_, i) => tree(`${kind}${i}`, i * 9, 90, `${kind}_tree`)))], preview(), () => 20);
    forest.update(new THREE.Vector3());
    expect(forest.waiting).toBe(false);
    expect(far.mesh.count).toBe(inside(forest).trees.length);
    forest.dispose();
  }, 20_000);

  it("keep off steep slopes", () => {
    for (const { at } of around(800, (x) => x * 0.9)) expect(at).toBeUndefined();
  });
});
