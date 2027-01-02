import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { Preview, SceneObject } from "../types";
import { exportTrees, Forest, treeKind, treeModel } from "./forest";
import { quality } from "./quality";
import { ageOf, AGES, EACH, HABITS, NAMED_TREES, type NamedTree } from "./treeHabits";
import { WildBlocks } from "./wild/places";
import { treeShape, type TreeDetail, type TreeKind } from "./treeShapes";

const KINDS: TreeKind[] = ["pine", "broadleaf", "palm", "dead"];

function tree(id: string, x: number, z: number, archetype = "dead_tree"): SceneObject {
  return {
    id, label: id, kind: "tree", category: "Vegetation", position: [x, 0, z], size: [6, 12, 6], rotation_y: 0, color: "#487449", accent: "#487449", emissive: 0,
    asset: { archetype, materials: { body: "#4a3628", trim: "#487449" } },
  } as unknown as SceneObject;
}

const faces = (geometry: THREE.BufferGeometry | null) => (geometry?.index?.count ?? 0) / 3;

describe("tree shapes", () => {
  it("stand on the ground and fill about one metre by one metre", () => {
    for (const kind of KINDS) for (let variant = 0; variant < 5; variant++) for (const detail of [0, 1, 2] as TreeDetail[]) {
      const { wood, leaves } = treeShape(kind, variant, detail), box = new THREE.Box3();
      for (const part of [wood, leaves]) if (part) {
        part.computeBoundingBox();
        box.union(part.boundingBox as THREE.Box3);
      }
      expect(box.min.y).toBeGreaterThan(-0.05);
      expect(box.min.y).toBeLessThan(0.01);
      expect(box.max.y).toBeGreaterThan(0.85);
      expect(box.max.y).toBeLessThan(1.2);
      expect(Math.max(box.max.x, -box.min.x, box.max.z, -box.min.z)).toBeLessThan(1.35);
    }
  });

  it("are the same every time, differ from each other and get lighter with distance", () => {
    for (const kind of KINDS) {
      const points = (variant: number) => Array.from(treeShape(kind, variant, 1).wood.getAttribute("position").array);
      expect(points(2)).toEqual(points(2));
      expect(points(2)).not.toEqual(points(3));
      const [near, middle, far] = ([0, 1, 2] as TreeDetail[]).map((detail) => {
        const shape = treeShape(kind, 1, detail);
        return faces(shape.wood) + faces(shape.leaves);
      });
      expect(middle).toBeLessThan(near * 0.65);
      // The studio shows pictures of trees this far away. What leaves for a game engine keeps to the most in docs/QUALITY.md.
      expect(far).toBeLessThan(Math.min(1_000, middle));
    }
  });
});

describe("a tree as you walk up to it", () => {
  /** Which parts of a picture of it from the front and from the side it fills, in squares of a twelfth of its size. */
  const outline = (kind: TreeKind, variant: number, detail: TreeDetail) => {
    const { wood, leaves } = treeShape(kind, variant, detail), filled = new Set<string>();
    for (const part of [wood, leaves]) if (part) {
      const at = part.getAttribute("position"), index = part.index!, corner = (i: number) => new THREE.Vector3().fromBufferAttribute(at, index.getX(i));
      for (let i = 0; i < index.count; i += 3) {
        const spot = corner(i).add(corner(i + 1)).add(corner(i + 2)).divideScalar(3);
        filled.add(`x${Math.floor(spot.x * 12)},${Math.floor(spot.y * 12)}`).add(`z${Math.floor(spot.z * 12)},${Math.floor(spot.y * 12)}`);
      }
    }
    return filled;
  };

  it("keeps its limbs and its crown, so nothing jumps where a lighter shape takes over", () => {
    for (const [kind, variant] of [["broadleaf", 1], ["broadleaf", 3], ["dead", 2], ["oak", 2 * EACH], ["birch", EACH], ["willow", EACH], ["poplar", EACH], ["apple", EACH]] as [TreeKind, number][]) {
      const [near, middle] = [outline(kind, variant, 0), outline(kind, variant, 1)], both = [...near].filter((square) => middle.has(square)).length;
      expect(both / new Set([...near, ...middle]).size, kind).toBeGreaterThan(kind === "dead" ? 0.7 : 0.84);
    }
  });
});

describe("trunks close by", () => {
  /** How far the trunk reaches from the middle between two heights, in shares of the tree's own size. Wood that swings in the wind is a branch. */
  const reach = (kind: TreeKind, variant: number, from: number, to: number) => {
    const { position: at, hinge } = treeShape(kind, variant, 0).wood.attributes, stands = (i: number) => Math.hypot(at.getX(i) - hinge.getX(i), at.getY(i) - hinge.getY(i), at.getZ(i) - hinge.getZ(i)) < 1e-5;
    return Math.max(...Array.from({ length: at.count }, (_, i) => at.getY(i) >= from && at.getY(i) <= to && stands(i) ? Math.hypot(at.getX(i), at.getZ(i)) : 0));
  };

  it("widen into roots that run out over the ground and sink into it", () => {
    for (const kind of ["pine", "broadleaf", "dead"] as TreeKind[]) for (let variant = 0; variant < 5; variant++) {
      expect(reach(kind, variant, -0.05, 0.004)).toBeGreaterThan(reach(kind, variant, 0.09, 0.13) * 1.8);
    }
  });

  it("wear whole pictures of bark, so they meet round the back", () => {
    for (const kind of KINDS) for (const detail of [0, 1, 2] as TreeDetail[]) {
      const { uv } = treeShape(kind, 1, detail).wood.attributes, across = Array.from({ length: uv.count }, (_, i) => uv.getX(i));
      expect(Math.min(...across)).toBe(0);
      expect(Math.max(...across) % 1).toBe(0);
    }
  });
});

describe("forest", () => {
  const wind = { time: { value: 0 }, strength: { value: 0 }, direction: { value: new THREE.Vector2(1, 0) } };
  const preview = { terrain: { size_m: 200, preset: "hills", relief_m: 20 }, water: { visible: false, kind: "none" } } as unknown as Preview;

  it("tells which tree a click hits, and forgets trees that are gone", () => {
    const forest = new Forest(quality("low"), wind, 4);
    const drawn = forest.plant([tree("near", 0, 0), tree("behind", 0, -30), tree("side", 40, 0)], preview, null);
    expect([...drawn]).toEqual(["near", "behind", "side"]);
    const pick = (x: number, y: number) => {
      const hits = new THREE.Raycaster(new THREE.Vector3(x, y, 60), new THREE.Vector3(0, 0, -1)).intersectObject(forest, false);
      return forest.idOf(hits[0]?.instanceId);
    };
    expect(pick(0, 8)).toBe("near");
    expect(pick(40, 8)).toBe("side");
    expect(pick(20, 8)).toBeNull();
    forest.plant([tree("behind", 0, -30)], preview, null);
    expect(pick(0, 8)).toBe("behind");
    forest.dispose();
  });

  it("stops whoever walks into a trunk in the woods around the land, as far out as somebody can walk (#519)", () => {
    const forest = new Forest(quality("low"), wind, 4), own = Array.from({ length: 20 }, (_, i) => tree(`t${i}`, (i % 5) * 30 - 60, Math.floor(i / 5) * 30 - 60, "broadleaf_tree"));
    forest.plant(own, preview, () => 3);
    const posts = forest.posts(299), blocks = new WildBlocks([], posts);
    expect(posts.length).toBeGreaterThan(40);
    for (const { x, z, reach } of posts) {
      expect(Math.max(Math.abs(x), Math.abs(z))).toBeGreaterThan(100);
      expect(Math.max(Math.abs(x), Math.abs(z))).toBeLessThan(302);
      expect(blocks.at({ x, z }, undefined, 50)).toBe(true);
      expect(reach).toBeLessThan(1.2);
    }
    // The land's own trees are objects, which stop people already.
    expect(blocks.at({ x: -60, z: -60 })).toBe(false);
    forest.dispose();
  });

  it("has every shape ready before somebody flies up to a tree", () => {
    const forest = new Forest(quality("low"), wind, 4), eye = new THREE.Vector3(0, 90, 900);
    forest.plant([tree("near", 0, 0), tree("other", 9, 0)], preview, null);
    for (let i = 0; i < 40; i++) forest.update(eye);
    const { shapes } = forest as unknown as { shapes: Map<string, unknown> }, ready = shapes.size;
    expect(ready).toBeGreaterThan(2);
    for (let i = 0; i < 300; i++) { eye.z -= 3; forest.update(eye); }
    expect(shapes.size).toBe(ready);
    forest.dispose();
  });

  it("goes over into the next shape bit by bit, so a tree never changes at once (#515)", () => {
    const ease = (from: number, to: number, x: number) => THREE.MathUtils.smoothstep(x, from, to);
    for (const [level, archetype] of [["high", "broadleaf_tree"], ["medium", "pine_tree"], ["low", "dead_tree"], ["high", "shrub"]] as const) {
      const forest = new Forest(quality(level), wind, 4), thing = tree("one", 0, 0, archetype);
      forest.plant([thing], preview, null);
      const { looks, trees } = forest as unknown as { looks: (tree: object) => { detail: number; fades: number[] }[]; trees: object[] };
      let before = new Map<number, number>();
      for (let far = 1; far < 260; far += 0.5) {
        // As far as somebody may have walked since the trees were last looked at.
        for (const late of [0, 2.9]) {
          (forest as unknown as { seenFrom: THREE.Vector3 }).seenFrom.set(far + late, 0, 0);
          const now = new Map(looks.call(forest, trees[0]).map(({ detail, fades: [a, b, c, d] }) => [detail, ease(a, b, far) * (1 - ease(c, d, far))]));
          const all = [...now.values()].reduce((sum, share) => sum + share, 0);
          if (archetype === "shrub" && !all) continue;
          expect(all).toBeCloseTo(1, 5);
          if (!late) {
            for (const detail of new Set([...now.keys(), ...before.keys()])) if (before.size) expect(Math.abs((now.get(detail) ?? 0) - (before.get(detail) ?? 0))).toBeLessThan(0.35);
            before = now;
          }
        }
      }
      forest.dispose();
    }
  });

  it("gives a dead tree silver wood, until somebody picks a colour", () => {
    const forest = new Forest(quality("low"), wind, 1), dressed = (body: string) => {
      const object = tree("t", 0, 0);
      forest.plant([{ ...object, asset: { ...object.asset!, materials: { ...object.asset!.materials, body } } }], preview, null);
      const [mesh] = forest.children.filter((child) => child.visible) as THREE.InstancedMesh[], color = new THREE.Color();
      mesh.getColorAt(0, color);
      forest.clearTrees();
      return color;
    };
    const plain = dressed("#4a3628"), red = dressed("#c02020");
    expect(plain.r).toBeGreaterThan(0.2);
    expect(plain.r).toBeLessThan(plain.b * 2);
    expect(red.r).toBeGreaterThan(red.g * 8);
    forest.dispose();
  });

  it("gives planted shrubs and moss real leaves, and leaves grass, other props and trees with a material of their own to the usual builder", () => {
    expect(treeKind(tree("a", 0, 0, "palm_tree"))).toBe("palm");
    expect([treeKind(tree("a", 0, 0, "shrub")), treeKind(tree("a", 0, 0, "moss_patch"))]).toEqual(["bush", "bush"]);
    expect(treeKind(tree("a", 0, 0, "grass_tuft"))).toBeNull();
    expect(treeKind({ ...tree("a", 0, 0), kind: "prop" })).toBeNull();
    expect(treeKind({ ...tree("a", 0, 0), material: {} as SceneObject["material"] })).toBeNull();
  });
});

describe("trees with a name (#384)", () => {
  const AGED = NAMED_TREES.flatMap((kind) => AGES.map((age, i) => ({ kind, age, variant: i * EACH })));
  const sized = (species: string, height: number, width: number) => ({ ...tree(`${species}-${height}`, 0, 0, `${species}_tree`), species, size: [width, height, width] }) as unknown as SceneObject;
  /** How much of its height lies below most of its leaves, and how wide the leaves are at the top and at the bottom. */
  const crown = (kind: TreeKind, variant: number) => {
    const at = treeShape(kind, variant, 1).leaves!.getAttribute("position"), high = Array.from({ length: at.count }, (_, i) => at.getY(i)).sort((a, b) => a - b);
    const wide = (from: number, to: number) => Math.max(0, ...Array.from({ length: at.count }, (_, i) => at.getY(i) >= from && at.getY(i) <= to ? Math.hypot(at.getX(i), at.getZ(i)) : 0));
    return { low: high[Math.floor(high.length * 0.03)], top: wide(0.88, 1.3), middle: wide(0.4, 0.7) };
  };

  it("stand on the ground, fill their place and get lighter with distance", () => {
    for (const { kind, variant } of AGED) {
      const faced = ([0, 1, 2] as TreeDetail[]).map((detail) => {
        const { wood, leaves } = treeShape(kind, variant, detail), box = new THREE.Box3();
        for (const part of [wood, leaves!]) { part.computeBoundingBox(); box.union(part.boundingBox as THREE.Box3); }
        expect(box.min.y).toBeGreaterThan(-0.1);
        expect(box.max.y).toBeGreaterThan(0.85);
        expect(box.max.y).toBeLessThan(1.25);
        expect(Math.max(box.max.x, -box.min.x, box.max.z, -box.min.z)).toBeLessThan(0.95);
        return faces(wood) + faces(leaves);
      });
      expect(faced[1]).toBeLessThan(faced[0] * 0.4);
      // The most a tree may have near by, a few steps away and far away (docs/QUALITY.md).
      [60_000, 15_000, 1_000].forEach((most, detail) => expect(faced[detail]).toBeLessThanOrEqual(most));
    }
  });

  it("have an outline of their own: a willow hangs to the ground, a poplar is a column and a birch has a narrow top", () => {
    const grown = Object.fromEntries(NAMED_TREES.map((kind) => [kind, crown(kind, EACH)]));
    expect(grown.willow.low).toBeLessThan(0.25);
    expect(grown.oak.low).toBeGreaterThan(grown.willow.low + 0.05);
    expect(grown.birch.top).toBeLessThan(grown.birch.middle * 0.8);
    const size = (kind: NamedTree) => HABITS[kind].grown;
    expect(size("poplar").height / size("poplar").width).toBeGreaterThan(4);
    expect(size("oak").width).toBeGreaterThan(size("oak").height);
  });

  it("are as old as they are large, and the studio draws every size that a new world gives them", () => {
    for (const kind of NAMED_TREES) for (const age of AGES) expect(ageOf(kind, HABITS[kind][age].height, HABITS[kind][age].width)).toBe(age);
    const [young, old] = [sized("oak", 4.6, 3.4), sized("oak", 13, 17)];
    expect(treeKind(young)).toBe("oak");
    expect(treeModel(young, "oak")).not.toBe(treeModel(old, "oak"));
  });

  it("bear apples, in their own colours, that go with the tree into a file", () => {
    const { fruit } = treeShape("apple", EACH, 0), [group] = exportTrees([sized("apple", 5, 5.8)]);
    expect(faces(fruit!)).toBeGreaterThan(2000);
    expect(treeShape("oak", EACH, 0).fruit).toBeUndefined();
    expect(group.getObjectByName("Fruit")).toBeDefined();
  });
});
