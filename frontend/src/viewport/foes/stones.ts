import * as THREE from "three";
import type { Stone } from "../../engine/fight";
import { chance } from "../../engine/spells";
import type { Thud } from "../magic/earth";

const MOST = 24;

/** A rough lump with flat sides, about one metre across. */
function lump(): THREE.BufferGeometry {
  const shape = new THREE.IcosahedronGeometry(0.5, 1), at = shape.getAttribute("position"), colours = new Float32Array(at.count * 3);
  for (let i = 0; i < at.count; i++) {
    // The same corner belongs to several sides, so what happens to it only depends on where it is.
    const x = at.getX(i), y = at.getY(i), z = at.getZ(i), rough = 0.74 + 0.42 * chance(Math.round(x * 50), Math.round(y * 50) + Math.round(z * 50) * 7), grey = 0.78 + 0.3 * chance(Math.floor(i / 3), 5);
    at.setXYZ(i, x * rough, y * rough * 0.86, z * rough);
    colours.fill(grey, i * 3, i * 3 + 3);
  }
  shape.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  shape.computeVertexNormals();
  return shape;
}

/** An arrow, one metre long and pointing along +z: a shaft of ash, a head of iron and three grey feathers. */
function dart(): THREE.BufferGeometry {
  const parts: Array<[THREE.BufferGeometry, number, number]> = [
    [new THREE.CylinderGeometry(0.0075, 0.0075, 0.94, 7).rotateX(Math.PI / 2), 0xa88a5c, 0],
    [new THREE.ConeGeometry(0.02, 0.075, 4).scale(1, 1, 0.45).rotateX(Math.PI / 2).translate(0, 0, 0.5), 0x8d9297, 0],
    ...[0, 1, 2].map((k): [THREE.BufferGeometry, number, number] => [new THREE.PlaneGeometry(0.17, 0.036).rotateY(Math.PI / 2).translate(0, 0.024, -0.37).rotateZ((k * Math.PI * 2) / 3), k ? 0xb9b3a6 : 0x7c2f26, 1]),
  ];
  const spots: number[] = [], normals: number[] = [], colours: number[] = [], colour = new THREE.Color();
  for (const [part, hex, both] of parts) {
    const flat = part.toNonIndexed(), at = flat.getAttribute("position"), up = flat.getAttribute("normal");
    colour.setHex(hex);
    for (const side of both ? [1, -1] : [1]) for (let i = 0; i < at.count; i++) {
      const k = side < 0 ? i - (i % 3) + [0, 2, 1][i % 3] : i;
      spots.push(at.getX(k), at.getY(k), at.getZ(k));
      normals.push(up.getX(k) * side, up.getY(k) * side, up.getZ(k) * side);
      colours.push(colour.r, colour.g, colour.b);
    }
    part.dispose();
    flat.dispose();
  }
  const shape = new THREE.BufferGeometry();
  for (const [name, values] of [["position", spots], ["normal", normals], ["color", colours]] as const) shape.setAttribute(name, new THREE.Float32BufferAttribute(values, 3));
  return shape;
}

/** Seconds an arrow sticks in the ground. */
const STICKS = 9;

/** The arrows that enemies shoot, in one draw call. They stay a while where they came down. */
export class Arrows extends THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> {
  private stuck: Array<{ place: THREE.Matrix4; ago: number }> = [];

  constructor() {
    super(dart(), new THREE.MeshStandardMaterial({ roughness: 0.75, vertexColors: true }), MOST);
    this.count = 0;
    this.visible = false;
    this.castShadow = true;
    this.frustumCulled = false;
    this.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }

  show(stones: readonly Stone[], delta: number) {
    const ahead = new THREE.Vector3(0, 0, 1), way = new THREE.Vector3(), turn = new THREE.Quaternion(), flying: THREE.Matrix4[] = [];
    for (const { from, to, at, age, lasts, size, landed, arrow } of stones) {
      if (!arrow) continue;
      // It points where it goes: along the line, and down its curve.
      const far = Math.hypot(to[0] - from[0], to[2] - from[2]), t = Math.min(1, age / lasts);
      turn.setFromUnitVectors(ahead, way.set(to[0] - from[0], to[1] - from[1] + 4 * (1 - 2 * t) * far * 0.035, to[2] - from[2]).normalize());
      const place = new THREE.Matrix4().compose(new THREE.Vector3(...at).addScaledVector(way, landed ? -0.3 * size : 0), turn, new THREE.Vector3().setScalar(size));
      if (!landed) flying.push(place);
      // One that hit somebody is gone.
      else if (t >= 1) this.stuck.push({ place, ago: 0 });
    }
    for (const each of this.stuck) each.ago += delta;
    this.stuck = this.stuck.filter(({ ago }) => ago < STICKS).slice(-MOST);
    const all = [...flying, ...this.stuck.map(({ place }) => place)].slice(0, MOST);
    all.forEach((place, i) => this.setMatrixAt(i, place));
    if (all.length) this.instanceMatrix.needsUpdate = true;
    this.count = all.length;
    this.visible = all.length > 0;
  }

  dispose(): this {
    this.geometry.dispose();
    this.material.dispose();
    return super.dispose();
  }
}

/** The stones that enemies throw, in one draw call. */
export class Stones extends THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> {
  constructor() {
    super(lump(), new THREE.MeshStandardMaterial({ color: 0x77716a, roughness: 0.95, vertexColors: true, flatShading: true }), MOST);
    this.count = 0;
    this.visible = false;
    this.castShadow = this.receiveShadow = true;
    this.frustumCulled = false;
    this.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }

  /** Shows them where they are now. Gives those that just came down. */
  show(stones: readonly Stone[]): Thud[] {
    const flying = stones.filter(({ landed, arrow }) => !landed && !arrow).slice(0, MOST), place = new THREE.Matrix4(), turn = new THREE.Quaternion(), axis = new THREE.Vector3();
    flying.forEach(({ at, age, size, seed }, i) => {
      turn.setFromAxisAngle(axis.set(seed - 0.5, 0.3, 0.7 - seed).normalize(), age * (5 + seed * 5));
      this.setMatrixAt(i, place.compose(new THREE.Vector3(...at), turn, new THREE.Vector3().setScalar(size * 2)));
    });
    if (flying.length) this.instanceMatrix.needsUpdate = true;
    this.count = flying.length;
    this.visible = flying.length > 0;
    return stones.filter(({ landed, arrow }) => landed && !arrow).map(({ at, size }) => ({ at: new THREE.Vector3(...at), hard: Math.min(0.6, 0.15 + size) }));
  }

  dispose(): this {
    this.geometry.dispose();
    this.material.dispose();
    return super.dispose();
  }
}
