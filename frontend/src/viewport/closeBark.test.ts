import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { Preview, SceneObject } from "../types";
import { closeBark } from "./closeBark";
import { Forest } from "./forest";
import { quality } from "./quality";
import { NATURAL_SIZE, treeShape, type BarkKind } from "./treeShapes";

const KINDS: Exclude<BarkKind, "oak" | "birch">[] = ["pine", "broadleaf", "palm", "dead"];

/** A shape's corners in metres, and its triangles' sides with how many triangles have each. */
function measured(wood: THREE.BufferGeometry, kind: (typeof KINDS)[number]) {
  const { width, height } = NATURAL_SIZE[kind], at = wood.getAttribute("position"), index = wood.index!, sides = new Map<string, [number, number, number]>();
  const spot = (i: number) => new THREE.Vector3(at.getX(i) * width, at.getY(i) * height, at.getZ(i) * width);
  for (let i = 0; i < index.count; i += 3) for (let k = 0; k < 3; k++) {
    const a = index.getX(i + k), b = index.getX(i + (k + 1) % 3), key = a < b ? `${a}-${b}` : `${b}-${a}`, known = sides.get(key);
    if (known) known[2]++; else sides.set(key, [a, b, 1]);
  }
  return { spot, sides: [...sides.values()] };
}

describe("bark next to somebody", () => {
  it("is fine enough near the ground for its ridges to change the outline, and leaves the rest of the tree alone", () => {
    for (const kind of KINDS) {
      const plain = treeShape(kind, 1, 0).wood, close = closeBark(plain, kind, kind), { spot, sides } = measured(close, kind), bulge = close.getAttribute("bulge"), { width, height } = NATURAL_SIZE[kind];
      const lift = (i: number) => Math.hypot(bulge.getX(i) * width, bulge.getY(i) * height, bulge.getZ(i) * width);
      const long = sides.filter(([a, b]) => Math.max(spot(a).y, spot(b).y) < 2 && lift(a) > 0.015).map(([a, b]) => spot(a).distanceTo(spot(b)));
      expect(long.length, kind).toBeGreaterThan(20000);
      expect(Math.max(...long.slice(0, 60000)), kind).toBeLessThan(0.0281);
      for (let i = 0; i < bulge.count; i++) if (spot(i).y > 3.2) expect(lift(i)).toBe(0);
      expect(close.index!.count / 3, kind).toBeLessThan(130000);
      // Its own corners stay where they were, with all that they carry.
      for (const [name, was] of Object.entries(plain.attributes)) expect(Array.from(close.getAttribute(name).array.slice(0, 300)).every((value, i) => Math.abs(value - was.array[i]) < 1e-5), `${kind} ${name}`).toBe(true);
    }
  });

  it("opens no gaps where fine triangles meet coarse ones", () => {
    for (const kind of KINDS) {
      // A side that only one triangle has is a border: of a limb's end, or of the seam in its bark. A gap would add borders.
      const border = (wood: THREE.BufferGeometry) => { const { spot, sides } = measured(wood, kind); return sides.reduce((sum, [a, b, times]) => sum + (times === 1 ? spot(a).distanceTo(spot(b)) : 0), 0); };
      const plain = treeShape(kind, 2, 0).wood, before = border(plain), after = border(closeBark(plain, kind, kind));
      expect(after / before, kind).toBeGreaterThan(0.99);
      expect(after / before, kind).toBeLessThan(1.05);
    }
  });

  it("is only drawn for trees that the camera is next to, and never on low quality", () => {
    const wind = { time: { value: 0 }, strength: { value: 0 }, direction: { value: new THREE.Vector2(1, 0) } };
    const preview = { terrain: { size_m: 200, preset: "hills", relief_m: 20 }, water: { visible: false, kind: "none" } } as unknown as Preview;
    const trees = [0, 14, 28].map((x) => ({
      id: `t${x}`, label: "", kind: "tree", category: "Vegetation", position: [x, 0, 0], size: [6, 12, 6], rotation_y: 0, color: "#487449", accent: "#487449", emissive: 0,
      asset: { archetype: "dead_tree", materials: { body: "#4a3628", trim: "#487449" } },
    }) as unknown as SceneObject);
    for (const [level, near] of [["low", 0], ["high", 1]] as const) {
      const forest = new Forest(quality(level), wind, 1), close = () => (forest.children as THREE.InstancedMesh[]).filter((mesh) => mesh.visible && mesh.isInstancedMesh && mesh.geometry.getAttribute("bulge")).reduce((sum, mesh) => sum + mesh.count, 0);
      forest.plant(trees, preview, null);
      forest.update(new THREE.Vector3(0, 1.7, 60));
      expect(close()).toBe(0);
      forest.update(new THREE.Vector3(-1, 1.7, 1));
      expect(close(), level).toBe(near);
      // From high above, nobody is next to a trunk.
      forest.update(new THREE.Vector3(0, 25, 1));
      expect(close()).toBe(0);
      forest.dispose();
    }
  });
});
