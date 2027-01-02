import type * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { SceneObject } from "../../types";
import { raise } from "./buildings";
import { insideOf } from "./rooms";
import { Shape } from "./shape";

type Params = Record<string, number | string | boolean>;
const house = (size: [number, number, number], params: Params) => ({
  id: "b", label: "b", kind: "building", category: "", position: [0, 0, 0], size, rotation_y: 0, color: "#e9e5dc", accent: "#a6654d", emissive: 0.2,
  asset: { engine: "p2w-assets-v1", archetype: "parametric_building", label: "", group: "building", category: "", variant: 0,
    params: { style: "modern", roof: "flat", wall_material: "brick", door: true, window_rows: params.floors, ...params },
    materials: { body: "#e9e5dc", trim: "#a6654d", glass: "#537982", glow: "#ffd59a" }, triangles: 0 },
} as unknown as SceneObject);

/** How deep one sees into a building from one side, at heights `step` apart and in `across` columns. Only what faces the eye stops it. `up` tilts the look: metres higher for each metre further. */
function depths(shape: Shape, [w, h, d]: number[], side: "front" | "back" | "left" | "right", across: number, step: number, up = 0) {
  const parts = shape.build(), rows = Math.floor(h / step), seen = Array.from({ length: rows }, () => new Float32Array(across).fill(99));
  const wide = side === "front" || side === "back" ? w : d, deep = side === "front" || side === "back" ? d : w;
  const turn = { front: [1, 0, 0, 1], back: [-1, 0, 0, -1], left: [0, 1, -1, 0], right: [0, -1, 1, 0] }[side];
  for (const geometry of Object.values(parts) as (THREE.BufferGeometry | null)[]) {
    if (!geometry) continue;
    const at = geometry.getAttribute("position"), index = geometry.index!;
    // Across, up, and towards the eye.
    const p = (i: number) => { const x = at.getX(i), z = at.getZ(i); const near = x * turn[2] + z * turn[3]; return [x * turn[0] + z * turn[1], at.getY(i) - up * (deep / 2 - near), near]; };
    for (let i = 0; i < index.count; i += 3) {
      const a = p(index.getX(i)), b = p(index.getX(i + 1)), c = p(index.getX(i + 2));
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
      if (area <= 1e-9) continue;
      const low = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1]) / step - 0.5)), high = Math.min(rows - 1, Math.floor(Math.max(a[1], b[1], c[1]) / step - 0.5));
      const toColumn = (x: number) => (x / wide + 0.5) * across - 0.5;
      const from = Math.max(0, Math.ceil(toColumn(Math.min(a[0], b[0], c[0])))), to = Math.min(across - 1, Math.floor(toColumn(Math.max(a[0], b[0], c[0]))));
      for (let row = low; row <= high; row++) for (let column = from; column <= to; column++) {
        const x = ((column + 0.5) / across - 0.5) * wide + 0.0131, y = (row + 0.5) * step + 0.0037;
        const u = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])) / area, v = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / area;
        if (u < 0 || v < 0 || u + v > 1) continue;
        seen[row][column] = Math.min(seen[row][column], deep / 2 - (a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2])));
      }
    }
  }
  return seen;
}

const KINDS: [string, SceneObject][] = [];
for (const style of ["modern", "classic", "industrial"]) for (const floors of [1, 2, 3, 6]) for (const [w, d] of [[8, 8], [13, 10], [24, 14]])
  for (const mood of style === "classic" ? ["", "spooky"] : [""])
    KINDS.push([`${style} ${mood} ${floors} floors, ${w} x ${d} m,`, house([w, floors * 3 + 1, d], { style, roof: style === "modern" ? "flat" : "gable", floors, seed: floors + w, window_columns: Math.round(w / 3), ...(mood && { mood }) })]);

/** Where one sees right through below `top`, with something closed again above it: a roof ends, a gap doesn't. */
function gaps(rows: Float32Array[], step: number, top: number, deep = 3) {
  // Beside the walls there is only the plot.
  const wide = [...rows[0].keys()].filter((column) => rows.filter((row) => row[column] <= deep).length > rows.length / 3);
  const open = rows.map((row) => wide.filter((column) => row[column] > deep).length > wide.length * 0.3), last = open.lastIndexOf(false), found: string[] = [];
  for (let from = 0, i = 0; i <= last; i++) {
    if (open[i]) continue;
    if (i - from > 1 && from * step < top) found.push(`${(from * step).toFixed(2)} to ${(i * step).toFixed(2)} m`);
    from = i + 1;
  }
  return found;
}

describe("floors", () => {
  it.each(KINDS)("%s are closed between the ground and the roof, also seen from below", (_name, object) => {
    // Over a pitched roof one sees past a chimney or a turret.
    const high = object.size[1] * (object.asset!.params!.style === "classic" ? 0.65 : 1);
    // Behind the rail of a terrace, the wall of the upper floor stands further back.
    const terrace = insideOf(object)?.terrace, deep = 3 + (terrace ? terrace.x1 - terrace.x0 : 0);
    for (const fine of [0, 2]) {
      const shape = new Shape();
      raise(shape, object, fine);
      const seen = (["front", "back", "left", "right"] as const).flatMap((side) => [0, 0.7, 1.5].flatMap((up) =>
        gaps(depths(shape, object.size, side, 24, 0.04, up), 0.04, high, deep).map((gap) => `${side}, looking up ${up}: ${gap}`)));
      expect(seen, `detail ${fine}`).toEqual([]);
    }
  }, 20_000);
});
