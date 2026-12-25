import * as THREE from "three";
import type { Preview, SceneObject } from "../../types";
import { pavedMargin, UNDER } from "../ground/pads";
import { groundHeight } from "../playWorld";
import { bush } from "./parts";
import { dice, planOf } from "./plan";

type Surface = "paving" | "curbs" | "beds";
/** How high each lies over the ground. Paving ends just under a building's floor. */
const OVER: Record<Surface, number> = { paving: UNDER - 0.015, curbs: 0.15, beds: 0.13 };
const TINTS = ["#d8e6cf", "#ffffff", "#c9d8bd"].map((tint) => new THREE.Color(tint));

/** A cloth of quads that lies on the ground, with a point about every metre. */
class Cloth {
  private positions: number[] = [];
  private uvs: number[] = [];
  private indices: number[] = [];
  constructor(private over: number, private height: (x: number, z: number) => number) {}

  /** Four corners on the ground, in turn. */
  patch([a, b, c, d]: [number, number][]) {
    const span = (p: [number, number], q: [number, number]) => Math.max(1, Math.ceil(Math.hypot(p[0] - q[0], p[1] - q[1])));
    const across = span(a, b), down = span(a, d), start = this.positions.length / 3, mix = THREE.MathUtils.lerp;
    for (let row = 0; row <= down; row++) for (let col = 0; col <= across; col++) {
      const u = col / across, v = row / down, x = mix(mix(a[0], b[0], u), mix(d[0], c[0], u), v), z = mix(mix(a[1], b[1], u), mix(d[1], c[1], u), v);
      this.positions.push(x, this.height(x, z) + this.over, z);
      this.uvs.push(x / 5, z / 5);
    }
    for (let row = 0; row < down; row++) for (let col = 0; col < across; col++) {
      const i = start + row * (across + 1) + col, next = i + across + 1;
      this.indices.push(i, next, i + 1, i + 1, next, next + 1);
    }
  }

  build(): THREE.BufferGeometry | null {
    if (!this.positions.length) return null;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(this.uvs, 2));
    geometry.setIndex(this.indices);
    geometry.computeVertexNormals();
    return geometry;
  }
}

/** The paving, kerbs, beds and shrubs around every building that has no garden, and its way to the road. */
export function buildingSites(objects: SceneObject[], preview: Preview, materials: Record<Surface, () => THREE.Material>, leaves: number): THREE.Mesh[] {
  // Houses stand in their gardens.
  const buildings = objects.filter((object) => object.kind === "building" && planOf(object).look !== "house");
  if (!buildings.length) return [];
  const height = (x: number, z: number) => groundHeight(preview.terrain, x, z), roll = dice(4817);
  const cloths = { paving: new Cloth(OVER.paving, height), curbs: new Cloth(OVER.curbs, height), beds: new Cloth(OVER.beds, height) };
  const shrubs: { x: number; y: number; z: number; scale: number; tint: THREE.Color }[] = [];
  for (const object of buildings) {
    const [x, , z] = object.position, [w, , d] = object.size, cos = Math.cos(object.rotation_y), sin = Math.sin(object.rotation_y);
    const margin = pavedMargin(w, d), hw = w / 2 + margin, hd = d / 2 + margin, edge = 0.28;
    const at = (u: number, v: number): [number, number] => [x + u * cos + v * sin, z - u * sin + v * cos];
    const lay = (u0: number, v0: number, u1: number, v1: number, surface: Surface = "paving") => cloths[surface].patch([at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)]);
    // Around the building and not under it, where its rooms are.
    lay(-hw, d / 2 - 0.5, hw, hd);
    lay(-hw, -hd, hw, -d / 2 + 0.5);
    lay(-hw, -d / 2 + 0.5, -w / 2 + 0.5, d / 2 - 0.5);
    lay(w / 2 - 0.5, -d / 2 + 0.5, hw, d / 2 - 0.5);
    // A kerb all around, open in front of the door.
    const opening = Math.min(2.2, w * 0.2);
    lay(-hw, -hd, hw, -hd + edge, "curbs");
    lay(-hw, -hd + edge, -hw + edge, hd - edge, "curbs");
    lay(hw - edge, -hd + edge, hw, hd - edge, "curbs");
    lay(-hw, hd - edge, -opening, hd, "curbs");
    lay(opening, hd - edge, hw, hd, "curbs");
    if (margin >= 2.2) for (const side of [-1, 1]) {
      const centre = side * w * 0.32, half = Math.min(w * 0.12, 2.1), near = d / 2 + 0.32, far = hd - 0.46;
      lay(centre - half, near, centre + half, far, "curbs");
      lay(centre - half + 0.14, near + 0.14, centre + half - 0.14, far - 0.14, "beds");
      for (let i = 0; i < 3; i++) {
        const [sx, sz] = at(centre + (i - 1) * half * 0.52, (near + far) / 2);
        shrubs.push({ x: sx, y: height(sx, sz) + OVER.beds, z: sz, scale: Math.min(0.8, margin * 0.23) * roll.range(0.85, 1.05), tint: roll.pick(TINTS) });
      }
    }
    // A path from the door to the nearest road.
    const [fx, fz] = at(0, hd);
    let nearest = { away: Infinity, x: 0, z: 0 };
    for (const road of preview.roads) for (let i = 1; i < road.points.length; i++) {
      const [ax, , az] = road.points[i - 1], dx = road.points[i][0] - ax, dz = road.points[i][2] - az;
      const t = THREE.MathUtils.clamp(((fx - ax) * dx + (fz - az) * dz) / (dx * dx + dz * dz || 1), 0, 1), away = Math.hypot(ax + t * dx - fx, az + t * dz - fz);
      if (away < nearest.away) nearest = { away, x: ax + t * dx, z: az + t * dz };
    }
    if (nearest.away < 65 && nearest.away > 2) {
      const dx = (nearest.x - fx) / nearest.away, dz = (nearest.z - fz) / nearest.away;
      cloths.paving.patch([[fx - dz, fz + dx], [fx + dz, fz - dx], [nearest.x + dz, nearest.z - dx], [nearest.x - dz, nearest.z + dx]]);
    }
  }
  const meshes: THREE.Mesh[] = [];
  for (const surface of ["paving", "curbs", "beds"] as const) {
    const geometry = cloths[surface].build();
    if (geometry) meshes.push(new THREE.Mesh(geometry, materials[surface]()));
  }
  if (shrubs.length) {
    const planting = new THREE.InstancedMesh(bush(leaves), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), shrubs.length), place = new THREE.Object3D();
    shrubs.forEach((shrub, i) => {
      place.position.set(shrub.x, shrub.y, shrub.z);
      place.rotation.y = roll.range(0, Math.PI * 2);
      place.scale.set(shrub.scale, shrub.scale * 0.75, shrub.scale * 0.85);
      place.updateMatrix();
      planting.setMatrixAt(i, place.matrix);
      planting.setColorAt(i, shrub.tint);
    });
    planting.castShadow = true;
    planting.name = "Shrubs";
    meshes.push(planting);
  }
  for (const mesh of meshes) mesh.receiveShadow = true;
  return meshes;
}
