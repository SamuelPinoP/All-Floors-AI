import * as THREE from "three";
import type { Preview } from "../../types";
import { dice } from "../dice";
import { GROUND_NOISE } from "../terrainSurface";

/*
 * The worn stones of a garden path. Points lie at random along the strip, and each stone fills the
 * ground that is nearer to its point than to any other, less a joint of soil. So the stones fit
 * together the way a mason lays them, and no two are alike.
 */

type Path = NonNullable<Preview["paths"]>[number];
type Spot = [x: number, z: number];

const GRID = 0.43, JOINT = 0.022, THICK = 0.07;

/** Cuts off what lies further from `own` than from `other`, less half a joint. */
function clip(cell: Spot[], own: Spot, other: Spot): Spot[] {
  const dx = other[0] - own[0], dz = other[1] - own[1], length = Math.hypot(dx, dz), limit = length / 2 - JOINT;
  const over = ([x, z]: Spot) => ((x - own[0]) * dx + (z - own[1]) * dz) / length - limit;
  return cell.flatMap((corner, i) => {
    const next = cell[(i + 1) % cell.length], a = over(corner), b = over(next), kept: Spot[] = a <= 0 ? [corner] : [];
    if ((a < 0 && b > 0) || (a > 0 && b < 0)) kept.push([corner[0] + (next[0] - corner[0]) * a / (a - b), corner[1] + (next[1] - corner[1]) * a / (a - b)]);
    return kept;
  });
}

/** Cuts every corner once, so that no stone ends in a point. */
const worn = (cell: Spot[]): Spot[] => cell.flatMap(([x, z], i) => {
  const [nx, nz] = cell[(i + 1) % cell.length];
  return [[x + (nx - x) * 0.24, z + (nz - z) * 0.24], [x + (nx - x) * 0.76, z + (nz - z) * 0.76]] as Spot[];
});

export function pathStones(path: Pick<Path, "points" | "width_m">, height: (x: number, z: number) => number, seed = 7): THREE.BufferGeometry {
  const random = dice(seed), half = path.width_m / 2, points: { at: Spot; lies: boolean }[] = [];
  let along = 0;
  for (let i = 1; i < path.points.length; i++) {
    const [ax, , az] = path.points[i - 1], [bx, , bz] = path.points[i], length = Math.hypot(bx - ax, bz - az) || 1, wx = (bx - ax) / length, wz = (bz - az) / length;
    for (; along < length; along += GRID * 0.92) {
      const rows = Math.ceil(half / GRID) + 1;
      for (let row = -rows; row <= rows; row++) {
        const across = (row + (random() - 0.5) * 0.72) * GRID, on = along + (random() - 0.5) * 0.72 * GRID;
        // The edge is ragged: some stones there have sunk or are gone.
        points.push({ at: [ax + wx * on - wz * across, az + wz * on + wx * across], lies: Math.abs(across) < half + 0.06 - random() * 0.24 && random() > 0.03 });
      }
    }
    along -= length;
  }
  // Only stones close by share a joint, so each looks no further than the squares around its own.
  const square = GRID * 2.2, squares = new Map<string, Spot[]>(), squareOf = ([x, z]: Spot) => [Math.floor(x / square), Math.floor(z / square)];
  for (const { at } of points) {
    const key = squareOf(at).join();
    if (!squares.get(key)?.push(at)) squares.set(key, [at]);
  }
  const near = (at: Spot) => {
    const [i, k] = squareOf(at), found: Spot[] = [];
    for (let di = -1; di <= 1; di++) for (let dk = -1; dk <= 1; dk++) found.push(...squares.get(`${i + di},${k + dk}`) ?? []);
    return found.filter((other) => other !== at && Math.hypot(other[0] - at[0], other[1] - at[1]) < square);
  };
  const position: number[] = [], normal: number[] = [], colour: number[] = [], index: number[] = [];
  for (const { at, lies } of points) {
    if (!lies) continue;
    let cell: Spot[] = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => [at[0] + x * GRID * 0.72, at[1] + z * GRID * 0.72]);
    for (const other of near(at)) cell = clip(cell, at, other);
    if (cell.length < 3) continue;
    const outline = worn(cell), middle = outline.reduce(([x, z], [px, pz]) => [x + px / outline.length, z + pz / outline.length] as Spot, [0, 0] as Spot);
    // Each has settled in its own way, and is worn down in its middle where people step.
    const rise = 0.016 + random() * 0.018, tipX = (random() - 0.5) * 0.07, tipZ = (random() - 0.5) * 0.07, tone = 0.72 + random() * 0.40, warm = (random() - 0.5) * 0.10, ground = height(...middle);
    const slopeX = (height(middle[0] + 0.3, middle[1]) - height(middle[0] - 0.3, middle[1])) / 0.6 + tipX, slopeZ = (height(middle[0], middle[1] + 0.3) - height(middle[0], middle[1] - 0.3)) / 0.6 + tipZ;
    const up = new THREE.Vector3(-slopeX, 1, -slopeZ).normalize(), first = position.length / 3;
    const put = (x: number, z: number, lift: number, out: number, shade: number) => {
      const away = new THREE.Vector3(x - middle[0], 0, z - middle[1]).normalize().multiplyScalar(out).addScaledVector(up, 1 - out).normalize();
      position.push(x, ground + (x - middle[0]) * slopeX + (z - middle[1]) * slopeZ + lift, z);
      normal.push(away.x, away.y, away.z);
      colour.push(tone * shade * (1 + warm), tone * shade, tone * shade * (1 - warm));
    };
    // From the foot up over a rounded rim to the middle.
    const rings: [inset: number, lift: number, out: number, shade: number][] = [[0, rise - THICK, 0.95, 0.35], [0, rise - 0.014, 0.85, 0.62], [0.035, rise - 0.004, 0.45, 0.92], [0.10, rise, 0.12, 1]];
    for (const [inset, lift, out, shade] of rings) for (const [x, z] of outline) put(x + (middle[0] - x) * inset * 1.6, z + (middle[1] - z) * inset * 1.6, lift, out, shade);
    put(middle[0], middle[1], rise - 0.005, 0, 1);
    const count = outline.length, last = first + (rings.length - 1) * count;
    for (let k = 0; k < count; k++) {
      const next = (k + 1) % count;
      for (let ring = 0; ring < rings.length - 1; ring++) {
        const a = first + ring * count + k, b = first + ring * count + next;
        index.push(a, a + count, b, b, a + count, b + count);
      }
      index.push(last + k, last + count, last + next);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colour, 3));
  geometry.setIndex(index);
  return geometry;
}

/** Weathered grey stone: grain, stains, small pits, and moss that creeps in from the joints. `wet` is how much rain lies on it, from 0 to 1. */
export function pathStoneMaterial(wet: THREE.IUniform<number> = { value: 0 }): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ color: "#8d877c", roughness: 0.9, vertexColors: true });
  material.name = "Path stone";
  material.onBeforeCompile = (shader) => {
    shader.uniforms.stoneWet = wet;
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vStoneAt;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvStoneAt = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vStoneAt;\nuniform float stoneWet;\n${GROUND_NOISE}
        float stoneGrain(vec2 at) { return groundNoise(at * 9.0) * 0.45 + groundNoise(at * 31.0 + 5.0) * 0.30 + groundNoise(at * 97.0 + 9.0) * 0.25; }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        float grain = stoneGrain(vStoneAt.xz), stain = groundNoise(vStoneAt.xz * 2.3 + 40.0);
        diffuseColor.rgb *= mix(0.70, 1.22, grain) * mix(vec3(0.90, 0.92, 0.96), vec3(1.08, 1.02, 0.92), stain);
        // The rim is darker than the top, so moss starts there.
        float moss = smoothstep(0.52, 0.72, groundNoise(vStoneAt.xz * 1.1 + 12.0) * 0.6 + groundNoise(vStoneAt.xz * 6.0) * 0.4 + (1.0 - vColor.g) * 0.35);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.085, 0.120, 0.022) * mix(0.7, 1.5, grain), moss * 0.85);
        // Rain lies in the pits first, and reaches the high grain last.
        float film = smoothstep(0.0, 0.35, stoneWet * 1.35 - grain * 0.6);
        diffuseColor.rgb *= mix(1.0, 0.52, film);`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(roughness, mix(0.28, 0.6, moss), film);")
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        vec3 stoneX = dFdx(-vViewPosition), stoneY = dFdy(-vViewPosition), stoneR1 = cross(stoneY, normal), stoneR2 = cross(normal, stoneX);
        float stoneHigh = stoneGrain(vStoneAt.xz) * 0.010, stoneDet = dot(stoneX, stoneR1);
        normal = normalize(abs(stoneDet) * normal - sign(stoneDet) * (dFdx(stoneHigh) * stoneR1 + dFdy(stoneHigh) * stoneR2));`);
  };
  return material;
}
