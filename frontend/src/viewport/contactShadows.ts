import type { Preview, SceneObject } from "../types";
import { groundHeight } from "./playWorld";

export function contactShadowVertices(object: SceneObject, terrain: Preview["terrain"]) {
  const building = object.kind === "building";
  const tree = object.kind === "tree";
  const halfX = Math.max(0.25, object.size[0] * (building ? 0.44 : tree ? 0.19 : 0.36));
  const halfZ = Math.max(0.25, object.size[2] * (building ? 0.42 : tree ? 0.19 : 0.36));
  const fade = Math.max(0.55, Math.min(3, Math.max(halfX, halfZ) * 0.28));
  const cos = Math.cos(object.rotation_y), sin = Math.sin(object.rotation_y);
  const positions: number[] = [], colors: number[] = [], indices: number[] = [];
  const segments = 8;
  for (let row = 0; row <= segments; row++) for (let col = 0; col <= segments; col++) {
    const x = (col / segments * 2 - 1) * (halfX + fade);
    const z = (row / segments * 2 - 1) * (halfZ + fade);
    const wx = object.position[0] + x * cos + z * sin;
    const wz = object.position[2] - x * sin + z * cos;
    const distance = building
      ? Math.hypot(Math.max(0, Math.abs(x) - halfX), Math.max(0, Math.abs(z) - halfZ)) / fade
      : Math.max(0, Math.hypot(x / (halfX + fade), z / (halfZ + fade)) - 0.35) / 0.65;
    const t = Math.max(0, Math.min(1, distance));
    const alpha = (building ? 0.32 : 0.25) * (1 - t * t * (3 - 2 * t));
    positions.push(wx, groundHeight(terrain, wx, wz) + (building ? 0.055 : 0.21), wz);
    colors.push(0.018, 0.023, 0.032, alpha);
  }
  for (let row = 0; row < segments; row++) for (let col = 0; col < segments; col++) {
    const a = row * (segments + 1) + col, b = a + segments + 1;
    indices.push(a, b, a + 1, a + 1, b, b + 1);
  }
  return { positions, colors, indices };
}
