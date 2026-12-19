import type { WaterFeature } from "../types";

// The same geometry is used by the scene exporter.
export function waterGeometry(feature: WaterFeature): { positions: number[]; indices: number[] } {
  const positions: number[] = [], indices: number[] = [];
  const path = feature.points, width = feature.width;
  if (feature.kind === "surface") {
    const [a, b] = path, dx = b[0] - a[0], dz = b[2] - a[2];
    const length = Math.hypot(dx, dz) || width;
    const [ux, uz] = dx || dz ? [dx / length, dz / length] : [1, 0];
    positions.push(...a);
    for (let i = 0; i < 32; i++) {
      const angle = Math.PI * 2 * i / 32, along = Math.cos(angle) * length, across = Math.sin(angle) * width / 2;
      positions.push(a[0] + ux * along - uz * across, a[1], a[2] + uz * along + ux * across);
      indices.push(0, i + 1, (i + 1) % 32 + 1);
    }
    for (let i = 0; i < 32; i++) {
      const top = 1 + i, next = 1 + (i + 1) % 32;
      positions.push(positions[top * 3], a[1] - feature.depth, positions[top * 3 + 2]);
      indices.push(top, next, 33 + i, 33 + i, next, 33 + (i + 1) % 32);
    }
    return { positions, indices };
  }
  for (let i = 0; i < path.length; i++) {
    const p = path[i], before = path[Math.max(0, i - 1)], after = path[Math.min(path.length - 1, i + 1)];
    const dx = after[0] - before[0], dz = after[2] - before[2], length = Math.hypot(dx, dz);
    const [nx, nz] = length ? [-dz / length, dx / length] : [1, 0];
    for (const sign of [-1, 1]) positions.push(p[0] + sign * nx * width / 2, p[1], p[2] + sign * nz * width / 2);
    if (i) { const j = (i - 1) * 2; indices.push(j, j + 2, j + 1, j + 1, j + 2, j + 3); }
  }
  const start = positions.length / 3;
  for (let i = 0; i < path.length; i++) for (const side of [0, 1]) {
    const top = i * 2 + side;
    positions.push(positions[top * 3], path[i][1] - feature.depth, positions[top * 3 + 2]);
    if (i) { const prev = (i - 1) * 2 + side; indices.push(prev, top, start + prev, start + prev, top, start + top); }
  }
  return { positions, indices };
}
