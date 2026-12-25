import * as THREE from "three";
import type { Preview } from "../../types";
import catalog from "../models/catalog.json";
import type { Copy } from "../models/copies";
import type { WildThing } from "./places";

/** The sculpted logs, stumps and branches (see `art/wood.py`). */
export type FallenModel = keyof typeof catalog.wood;

const size = (model: FallenModel) => catalog.wood[model].size, { lerp } = THREE.MathUtils;

/** The model that a log, a stump or a branch is drawn with, and how it is stretched, or null when none looks like it. */
export function fallenModel({ kind, shape, tone, size: big, tree }: Pick<WildThing, "kind" | "shape" | "tone" | "size" | "tree">): { model: FallenModel; scale: [number, number, number] } | null {
  if (tree === "palm") return null;
  if (kind === "log") {
    // Short pieces are the thick, hollow ones, and a long trunk is a thicker one.
    const model = big < 4.3 && shape % 3 < 2 ? "log_b" : "log_a", long = big / size(model)[0], thick = model === "log_b" ? 0.8 + tone * 0.3 : lerp(long, 0.85 + tone * 0.4, 0.5);
    return { model, scale: [long, thick, thick] };
  }
  if (kind === "stump") {
    const model = big > 0.5 ? "stump_a" : "stump_b", wide = 0.75 + tone * 0.45;
    return { model, scale: [wide, lerp(wide, big / size(model)[1], 0.6), wide] };
  }
  const long = big / size("branch_a")[0];
  return kind === "branch" ? { model: "branch_a", scale: [long, long, long] } : null;
}

/** One copy of a model where a thing lies. `turned` is how the thing is turned and leans. */
export function fallenCopy(scale: [number, number, number], at: THREE.Vector3, turned: THREE.Quaternion): Copy {
  return { matrix: new THREE.Matrix4().compose(at, turned, new THREE.Vector3(...scale)), size: Math.max(scale[1], 0.5) * 1.3 };
}

/** The files a world with trees may need. Which ones it does is known once its ground is drawn. */
export function fallenFiles({ objects, theme }: Pick<Preview, "objects" | "theme">): string[] {
  if (theme === "cyberpunk" || theme === "industrial" || objects.filter(({ kind }) => kind === "tree").length < 2) return [];
  return Object.keys(catalog.wood).map((name) => `wood/${name}.glb`);
}
