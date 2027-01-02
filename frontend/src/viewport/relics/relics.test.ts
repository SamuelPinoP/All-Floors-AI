import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

vi.mock("./stuff", async (original) => ({ ...await original<object>(), stuffMaterial: (name: string, color: THREE.Color) => new THREE.MeshStandardMaterial({ name, color }) }));
const { RELICS, relicShapes } = await import("./shapes");
const { isRelicKind, relicModel, sizeOfRelic } = await import("./relics");

/** Edges of a mesh that only one of its triangles has, where points that lie in one place count as one. */
function loose(shape: THREE.BufferGeometry): number {
  const at = shape.getAttribute("position"), index = shape.index!, known = new Map<string, number>(), edges = new Map<string, number>();
  const id = (i: number) => { const key = [at.getX(i), at.getY(i), at.getZ(i)].map((each) => Math.round(each * 2e4)).join(); return known.get(key) ?? known.set(key, known.size).get(key)!; };
  for (let i = 0; i < index.count; i += 3) {
    const corners = [0, 1, 2].map((j) => id(index.getX(i + j)));
    if (new Set(corners).size < 3) continue;
    corners.forEach((a, j) => { const b = corners[(j + 1) % 3], key = a < b ? `${a} ${b}` : `${b} ${a}`; edges.set(key, (edges.get(key) ?? 0) + 1); });
  }
  return [...edges.values()].filter((count) => count % 2).length;
}
const triangles = (kind: (typeof RELICS)[number], fine: number) => Object.values(relicShapes(kind, fine)).reduce((sum, shape) => sum + shape.index!.count / 3, 0);

describe.each(RELICS)("%s", (kind) => {
  const shapes = Object.entries(relicShapes(kind, 1));

  it("fills the box it is given, so it is as large as it says", () => {
    const box = new THREE.Box3();
    for (const [, shape] of shapes) { shape.computeBoundingBox(); box.union(shape.boundingBox!); }
    const size = box.getSize(new THREE.Vector3());
    for (const axis of ["x", "y", "z"] as const) expect(size[axis], axis).toBeCloseTo(1, 1);
    expect(box.min.y).toBeCloseTo(0, 1);
    expect(sizeOfRelic(kind).every((each) => each > 0)).toBe(true);
  });

  it("is whole: closed all around, with a normal and a place on its picture everywhere", () => {
    for (const [stuff, shape] of shapes) {
      expect(loose(shape), `${stuff} has holes`).toBe(0);
      for (const name of ["position", "normal", "uv"]) expect([...shape.getAttribute(name).array].every(Number.isFinite), `${stuff} ${name}`).toBe(true);
      const normal = shape.getAttribute("normal");
      for (let i = 0; i < normal.count; i++) expect(Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i))).toBeCloseTo(1, 1);
    }
  });

  it("has lighter copies for further away", () => {
    const [near, middle, far] = [1, 0.5, 0.25].map((fine) => triangles(kind, fine));
    expect(near).toBeGreaterThan(middle);
    expect(middle).toBeGreaterThan(far);
    expect(near).toBeLessThan(60_000);
  });
});

it("is made once for each colour of its wood", () => {
  expect(relicModel("hammer", "#6b4a2b")).toBe(relicModel("hammer", "#6b4a2b"));
  expect(relicModel("hammer", "#6b4a2b")).not.toBe(relicModel("hammer", "#222222"));
  expect(relicModel("hammer", "#6b4a2b").name).toBe("hammer_iron");
  expect(isRelicKind("anvil") && !isRelicKind("car")).toBe(true);
});
