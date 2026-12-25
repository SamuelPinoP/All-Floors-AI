import * as THREE from "three";
import type { QualityLevel } from "../quality";
import type { GroundShape } from "./shape";

/** Cells of the finer ground along one side of a tile. A multiple of every step between points. */
const TILE = 64;
/** More points than this along one side is a big world, in bigger tiles, and with one more step far away. */
const BIG = 1025;
/** How far each step between points reaches, in metres: every point near the viewer, every second or fourth beyond. */
const REACH: Record<QualityLevel, [step: number, metres: number][]> = {
  low: [[2, 90], [4, Infinity]],
  medium: [[1, 70], [2, Infinity]],
  high: [[1, 150], [2, Infinity]],
  ultra: [[1, 400], [2, Infinity]],
};

const FAR: Record<QualityLevel, [step: number, metres: number][]> = {
  low: [[2, 90], [4, 320], [8, Infinity]],
  medium: [[1, 60], [2, 200], [4, Infinity]],
  high: [[1, 150], [2, 420], [4, Infinity]],
  ultra: [[1, 400], [2, 1000], [4, Infinity]],
};

interface Tile { mesh: THREE.Mesh; x: number; z: number; wide: number; deep: number; top: number; step: number; steps: Map<number, THREE.BufferGeometry> }

/** The light's direction off the ground at one of its points, from the points around it. */
export function groundNormal({ side, size, heights }: GroundShape, x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
  const x0 = Math.max(0, x - 1), x1 = Math.min(side - 1, x + 1), z0 = Math.max(0, z - 1), z1 = Math.min(side - 1, z + 1), cell = size / (side - 1);
  return out.set(-(heights[z * side + x1] - heights[z * side + x0]) / ((x1 - x0) * cell), 1, -(heights[z1 * side + x] - heights[z0 * side + x]) / ((z1 - z0) * cell)).normalize();
}

/**
 * A piece of the ground with a point at every `step`-th place. `hem` hangs a strip below its
 * edge, which hides the hairline gaps between tiles with different steps.
 */
export function groundPiece(shape: GroundShape, x: number, z: number, wide: number, deep: number, step: number, hem: boolean, rim?: (x: number, z: number, normal: THREE.Vector3) => void): THREE.BufferGeometry {
  const { side, size, heights } = shape, cell = size / (side - 1), across = wide / step, down = deep / step;
  const edge: number[] = [];
  if (hem) {
    for (let i = 0; i < across; i++) edge.push(i);
    for (let i = 0; i < down; i++) edge.push(across + i * (across + 1));
    for (let i = across; i > 0; i--) edge.push(down * (across + 1) + i);
    for (let i = down; i > 0; i--) edge.push(i * (across + 1));
  }
  const inner = (across + 1) * (down + 1), count = inner + edge.length;
  const position = new Float32Array(count * 3), normal = new Float32Array(count * 3), uv = new Float32Array(count * 2), way = new THREE.Vector3();
  for (let iz = 0, i = 0; iz <= down; iz++) for (let ix = 0; ix <= across; ix++, i++) {
    const px = x + ix * step, pz = z + iz * step;
    position.set([px * cell - size / 2, heights[pz * side + px], pz * cell - size / 2], i * 3);
    groundNormal(shape, px, pz, way);
    if (px === 0 || pz === 0 || px === side - 1 || pz === side - 1) rim?.(px, pz, way);
    way.toArray(normal, i * 3);
    uv.set([px / (side - 1), 1 - pz / (side - 1)], i * 2);
  }
  edge.forEach((from, k) => {
    const to = inner + k;
    position.set([position[from * 3], position[from * 3 + 1] - step * cell * 0.6, position[from * 3 + 2]], to * 3);
    normal.set(normal.subarray(from * 3, from * 3 + 3), to * 3);
    uv.set(uv.subarray(from * 2, from * 2 + 2), to * 2);
  });
  const index = new (count > 65535 ? Uint32Array : Uint16Array)(across * down * 6 + edge.length * 6);
  let at = 0;
  for (let iz = 0; iz < down; iz++) for (let ix = 0; ix < across; ix++) {
    // The same two triangles that groundHeight() reads.
    const a = iz * (across + 1) + ix, b = a + across + 1;
    for (const point of [a, b, a + 1, b, b + 1, a + 1]) index[at++] = point;
  }
  edge.forEach((from, k) => {
    const next = (k + 1) % edge.length;
    for (const point of [from, edge[next], inner + k, edge[next], inner + next, inner + k]) index[at++] = point;
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.computeBoundingSphere();
  return geometry;
}

/** The ground of a world in tiles: every point close to the viewer, fewer further away. */
export class GroundTiles extends THREE.Group {
  private tiles: Tile[] = [];
  private rims = new Map<number, THREE.Vector3>();
  private seenFrom = new THREE.Vector3(Infinity, 0, 0);
  private dress: ((geometry: THREE.BufferGeometry) => void) | null = null;

  constructor(readonly shape: GroundShape, material: THREE.Material, private level: QualityLevel) {
    super();
    this.name = "ground";
    const last = shape.side - 1, tile = shape.side > BIG ? TILE * 2 : TILE;
    for (let z = 0; z < last; z += tile) for (let x = 0; x < last; x += tile) {
      const wide = Math.min(tile, last - x), deep = Math.min(tile, last - z), mesh = new THREE.Mesh(undefined, material);
      mesh.receiveShadow = mesh.castShadow = true;
      this.add(mesh);
      let top = -Infinity;
      for (let iz = z; iz <= z + deep; iz += 8) for (let ix = x; ix <= x + wide; ix += 8) top = Math.max(top, shape.heights[iz * shape.side + ix]);
      this.tiles.push({ mesh, x, z, wide, deep, top, step: 0, steps: new Map() });
    }
  }

  /** Give the points along the world's edge the normals that the land outside has there. By points of the world's own grid. */
  setRim(normals: Map<number, THREE.Vector3>) {
    this.rims = normals;
    this.seenFrom.x = Infinity;
    for (const tile of this.tiles) this.drop(tile);
  }

  /** Draw the tiles again whose points moved. */
  refresh(moved: Iterable<number>) {
    const { side } = this.shape, across = Math.ceil((side - 1) / TILE), stale = new Set<number>();
    // A point also turns the light on the points around it, which may be a neighbour's.
    for (const index of moved) for (const dx of [-1, 1]) for (const dz of [-1, 1]) {
      const x = Math.min(side - 2, Math.max(0, (index % side) + dx)), z = Math.min(side - 2, Math.max(0, Math.floor(index / side) + dz));
      stale.add(Math.floor(z / TILE) * across + Math.floor(x / TILE));
    }
    for (const index of stale) this.drop(this.tiles[index]);
    if (stale.size) this.seenFrom.x = Infinity;
  }

  private rim = (x: number, z: number, normal: THREE.Vector3) => {
    const { side, times } = this.shape, n = (side - 1) / times + 1, along = x === 0 || x === side - 1 ? z : x;
    const from = Math.floor(along / times), share = along / times - from;
    const point = (i: number) => this.rims.get(x === 0 || x === side - 1 ? i * n + x / times : z / times * n + i);
    const a = point(from), b = point(Math.min(n - 1, from + 1));
    if (a && b) normal.copy(a).lerp(b, share).normalize();
  };

  private drop(tile: Tile) {
    for (const geometry of tile.steps.values()) geometry.dispose();
    tile.steps.clear();
    tile.step = 0;
  }

  private piece(tile: Tile, step: number) {
    let geometry = tile.steps.get(step);
    if (!geometry) {
      geometry = groundPiece(this.shape, tile.x, tile.z, tile.wide, tile.deep, step, true, this.rim);
      this.dress?.(geometry);
      tile.steps.set(step, geometry);
    }
    return geometry;
  }

  /** Call once per frame. Returns true when tiles changed their shape. */
  update(camera: THREE.Vector3): boolean {
    if (camera.distanceToSquared(this.seenFrom) < 16) return false;
    this.seenFrom.copy(camera);
    let changed = false;
    const { size, side } = this.shape, cell = size / (side - 1), reach = (side > BIG ? FAR : REACH)[this.level];
    for (const tile of this.tiles) {
      const dx = Math.max(0, Math.abs((tile.x + tile.wide / 2) * cell - size / 2 - camera.x) - tile.wide * cell / 2), dz = Math.max(0, Math.abs((tile.z + tile.deep / 2) * cell - size / 2 - camera.z) - tile.deep * cell / 2);
      const away = Math.hypot(dx, dz, Math.max(0, camera.y - tile.top));
      // A tile that isn't a whole number of steps wide keeps the widest step that fits.
      let step = reach.find(([, metres]) => away <= metres * (1 + (tile.step ? 0.08 : 0)))![0];
      while (tile.wide % step || tile.deep % step) step /= 2;
      if (step === tile.step) continue;
      tile.step = step;
      tile.mesh.geometry = this.piece(tile, step);
      changed = true;
    }
    return changed;
  }

  /** Cover the ground with a material. `dress` puts it in place on each piece. */
  setMaterial(material: THREE.Material, dress: ((geometry: THREE.BufferGeometry) => void) | null) {
    if (dress || this.dress) {
      this.dress = dress;
      this.seenFrom.x = Infinity;
      for (const tile of this.tiles) this.drop(tile);
    }
    for (const { mesh } of this.tiles) mesh.material = material;
  }

  /** The whole ground as one piece, for files. */
  whole(): THREE.BufferGeometry {
    const { side, times } = this.shape, last = side - 1, step = [4, 2].find((wide) => last % wide === 0 && (wide === 2 ? times > 1 : side > BIG && times > 2)) ?? 1;
    const geometry = groundPiece(this.shape, 0, 0, last, last, step, false, this.rim);
    this.dress?.(geometry);
    return geometry;
  }

  dispose() {
    for (const tile of this.tiles) this.drop(tile);
    this.removeFromParent();
  }
}
