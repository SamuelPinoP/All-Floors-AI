import * as THREE from "three";
import type { AssetRecipe, SceneObject } from "../types";
import { isNamed, NAMED_TREES } from "./treeHabits";

/**
 * Procedural asset meshes (Milestone 3).
 *
 * The backend sends a compact recipe per object. This module expands it into
 * real geometry: tiered towers with window bands, halls with gabled roofs,
 * layered pines, fanned palms, cars with wheels, and detailed street props.
 * Meshes use flat normals and vertex colours so every object can be merged into
 * a few draw calls without material switches.
 */

type Vec3 = [number, number, number];
type Params = Record<string, number | string | boolean>;

const TAU = Math.PI * 2;
const BROAD_LEAVED: ReadonlySet<string> = new Set(["broadleaf_tree", ...NAMED_TREES.map((kind) => `${kind}_tree`)]);

const num = (params: Params, key: string, fallback: number): number => {
  const value = params[key];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
};
const text = (params: Params, key: string, fallback: string): string =>
  typeof params[key] === "string" ? (params[key] as string) : fallback;
const flag = (params: Params, key: string): boolean => params[key] === true;

function shade(color: THREE.Color, factor: number): THREE.Color {
  // Multiply the sRGB hex channels, rounding like Python's asset_mesh.shade_color.
  const hex = color.getHexString();
  let shaded = "#";
  for (let index = 0; index < 6; index += 2) {
    const channel = parseInt(hex.slice(index, index + 2), 16);
    const value = Math.floor(Math.min(255, Math.max(0, channel * factor)) + 0.5);
    shaded += value.toString(16).padStart(2, "0");
  }
  return new THREE.Color(shaded);
}

class Builder {
  positions: number[] = [];
  normals: number[] = [];
  colors: number[] = [];

  get triangles(): number {
    return this.positions.length / 9;
  }

  tri(a: Vec3, b: Vec3, c: Vec3, color: THREE.Color): void {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz) || 1;
    nx /= length;
    ny /= length;
    nz /= length;
    for (const point of [a, b, c]) {
      this.positions.push(point[0], point[1], point[2]);
      this.normals.push(nx, ny, nz);
      this.colors.push(color.r, color.g, color.b);
    }
  }

  quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, color: THREE.Color): void {
    this.tri(a, b, c, color);
    this.tri(a, c, d, color);
  }

  box(x: number, y: number, z: number, w: number, h: number, d: number, color: THREE.Color): void {
    const x0 = x - w / 2;
    const x1 = x + w / 2;
    const y0 = y;
    const y1 = y + h;
    const z0 = z - d / 2;
    const z1 = z + d / 2;
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], color);
    this.quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], color);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], color);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color);
  }

  cylinder(
    x: number,
    y: number,
    z: number,
    radiusBottom: number,
    radiusTop: number,
    h: number,
    color: THREE.Color,
    segments = 8,
  ): void {
    const y0 = y;
    const y1 = y + h;
    const bottom: Vec3[] = [];
    const top: Vec3[] = [];
    for (let i = 0; i < segments; i++) {
      const angle = (TAU * i) / segments;
      bottom.push([x + Math.cos(angle) * radiusBottom, y0, z + Math.sin(angle) * radiusBottom]);
      top.push([x + Math.cos(angle) * radiusTop, y1, z + Math.sin(angle) * radiusTop]);
    }
    for (let i = 0; i < segments; i++) {
      const next = (i + 1) % segments;
      this.quad(bottom[i], bottom[next], top[next], top[i], color);
    }
    for (let i = 1; i < segments - 1; i++) {
      this.tri(bottom[0], bottom[i + 1], bottom[i], color);
      this.tri(top[0], top[i], top[i + 1], color);
    }
  }

  cone(x: number, y: number, z: number, radius: number, h: number, color: THREE.Color, segments = 8): void {
    const apex: Vec3 = [x, y + h, z];
    const ring: Vec3[] = [];
    for (let i = 0; i < segments; i++) {
      const angle = (TAU * i) / segments;
      ring.push([x + Math.cos(angle) * radius, y, z + Math.sin(angle) * radius]);
    }
    for (let i = 0; i < segments; i++) {
      this.tri(ring[i], ring[(i + 1) % segments], apex, color);
    }
    for (let i = 1; i < segments - 1; i++) {
      this.tri(ring[0], ring[i + 1], ring[i], color);
    }
  }

  sphere(
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    color: THREE.Color,
    segments = 8,
    rings = 5,
  ): void {
    const point = (phi: number, theta: number): Vec3 => [
      x + rx * Math.sin(phi) * Math.cos(theta),
      y + ry * Math.cos(phi),
      z + rz * Math.sin(phi) * Math.sin(theta),
    ];
    for (let ring = 0; ring < rings; ring++) {
      const phi0 = (Math.PI * ring) / rings;
      const phi1 = (Math.PI * (ring + 1)) / rings;
      for (let segment = 0; segment < segments; segment++) {
        const theta0 = (TAU * segment) / segments;
        const theta1 = (TAU * (segment + 1)) / segments;
        const a = point(phi0, theta0);
        const b = point(phi0, theta1);
        const c = point(phi1, theta1);
        const d = point(phi1, theta0);
        if (ring === 0) this.tri(a, c, d, color);
        else if (ring === rings - 1) this.tri(a, b, c, color);
        else this.quad(a, b, c, d, color);
      }
    }
  }

  gable(x: number, y: number, z: number, w: number, d: number, h: number, color: THREE.Color): void {
    const x0 = x - w / 2;
    const x1 = x + w / 2;
    const z0 = z - d / 2;
    const z1 = z + d / 2;
    const y0 = y;
    const y1 = y + h;
    const ridgeZ = z;
    // Two sloped roof planes meet at a ridge that runs along X.
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, ridgeZ], [x0, y1, ridgeZ], color);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, ridgeZ], [x1, y1, ridgeZ], color);
    // Gable end walls close the roof at the two X ends.
    this.tri([x0, y0, z0], [x0, y0, z1], [x0, y1, ridgeZ], color);
    this.tri([x1, y0, z1], [x1, y0, z0], [x1, y1, ridgeZ], color);
  }

  beam(a: Vec3, b: Vec3, radius: number, color: THREE.Color, sides = 5): void {
    const direction = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    direction.normalize();
    const up = Math.abs(direction.y) < 0.92 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const u = new THREE.Vector3().crossVectors(direction, up).normalize();
    const v = new THREE.Vector3().crossVectors(u, direction).normalize();
    const ringA: Vec3[] = [];
    const ringB: Vec3[] = [];
    for (let i = 0; i < sides; i++) {
      const angle = (TAU * i) / sides;
      const ca = Math.cos(angle) * radius;
      const sa = Math.sin(angle) * radius;
      ringA.push([
        a[0] + u.x * ca + v.x * sa,
        a[1] + u.y * ca + v.y * sa,
        a[2] + u.z * ca + v.z * sa,
      ]);
      const cb = Math.cos(angle) * radius * 0.55;
      const sb = Math.sin(angle) * radius * 0.55;
      ringB.push([
        b[0] + u.x * cb + v.x * sb,
        b[1] + u.y * cb + v.y * sb,
        b[2] + u.z * cb + v.z * sb,
      ]);
    }
    for (let i = 0; i < sides; i++) {
      const next = (i + 1) % sides;
      this.quad(ringA[i], ringA[next], ringB[next], ringB[i], color);
    }
  }
}

function toGeometry(builder: Builder): THREE.BufferGeometry | null {
  if (!builder.triangles) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(builder.positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(builder.normals, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(builder.colors, 3));
  geometry.computeBoundingSphere();
  return geometry;
}

export interface BuiltAsset {
  bucket: "structure" | "metal" | "foliage" | "wood";
  solid: THREE.BufferGeometry | null;
  glow: THREE.BufferGeometry | null;
  triangles: number;
}

function fallbackAsset(object: SceneObject): AssetRecipe {
  const materials = {
    body: object.color,
    trim: object.accent,
    glass: "#101722",
    glow: object.accent,
  };
  if (object.kind === "building") {
    return {
      engine: "fallback",
      archetype: object.size[1] > 30 ? "slab_residential" : "pavilion",
      label: "Previous preview building",
      group: "building",
      category: "Low-rise",
      variant: 0,
      params: { floors: Math.max(2, Math.round(object.size[1] / 3.2)), roof: "flat", wing: false },
      materials,
      triangles: 0,
    };
  }
  if (object.kind === "tree") {
    const species = object.species ?? "mixed";
    const archetype = species === "palm" ? "palm_tree" : species === "broadleaf" || isNamed(species) ? "broadleaf_tree" : species === "dead" ? "dead_tree" : "pine_tree";
    return {
      engine: "fallback",
      archetype,
      label: "Previous preview tree",
      group: "vegetation",
      category: "Conifer",
      variant: 0,
      params:
        archetype === "pine_tree"
          ? { layers: 5, segments: 8 }
          : archetype === "broadleaf_tree"
            ? { canopy: 6, branches: 5 }
            : archetype === "palm_tree"
              ? { fronds: 9, lean: 0.05 }
              : { branches: 5 },
      materials: { ...materials, trim: object.accent },
      triangles: 0,
    };
  }
  const propKind = object.prop_kind ?? object.kind;
  const archetype =
    propKind === "vehicle"
      ? "vehicle"
      : propKind === "streetlight"
        ? "streetlight"
        : propKind === "neon_sign"
          ? "neon_sign"
          : propKind === "billboard"
            ? "billboard"
            : propKind === "bench"
              ? "bench"
              : propKind === "planter"
                ? "planter"
                : propKind === "vending_machine"
                  ? "vending_machine"
                  : propKind === "dumpster"
                    ? "dumpster"
                    : propKind === "antenna"
                      ? "antenna"
                      : propKind === "fence"
                        ? "fence"
                        : "crate";
  const propParams: Params = (
    archetype === "vehicle"
      ? { type: "car" }
      : archetype === "streetlight"
        ? { banner: false }
        : archetype === "neon_sign"
          ? { bars: 3 }
          : archetype === "billboard"
            ? { catwalk: true }
            : archetype === "bench"
              ? { slats: 4 }
              : archetype === "planter"
                ? { flowers: 5 }
                : archetype === "vending_machine"
                  ? { rows: 3 }
                  : archetype === "dumpster"
                    ? { wheels: 4 }
                    : archetype === "antenna"
                      ? { crossbars: 3 }
                      : { braces: true }
  );
  return {
    engine: "fallback",
    archetype,
    label: "Previous preview prop",
    group: "prop",
    category: "Utility",
    variant: 0,
    params: propParams,
    materials,
    triangles: 0,
  };
}

export function resolveAsset(object: SceneObject): AssetRecipe {
  return object.asset ?? fallbackAsset(object);
}

// ------------------------------------------------------------------ buildings
function buildTowerSetback(solid: Builder, glow: Builder, params: Params, w: number, h: number, d: number, c: Record<string, THREE.Color>): void {
  const tiers = Math.max(2, Math.min(3, Math.trunc(num(params, "tiers", 3))));
  const floors = Math.max(2, Math.min(40, Math.trunc(num(params, "floors", 12))));
  const total = h * 0.9;
  const fractions = tiers === 3 ? [0.52, 0.3, 0.18] : [0.64, 0.36];
  let base = 0;
  for (let tier = 0; tier < tiers; tier++) {
    const tierH = total * fractions[tier];
    const tw = w * (1 - tier * 0.12), td = d * (1 - tier * 0.12);
    solid.box(0, base, 0, tw, tierH, td, tier % 2 ? shade(c.body, 0.9) : c.body);
    solid.box(0, base, 0, tw * 1.015, Math.min(0.35, tierH * 0.05), td * 1.015, c.trim);
    const levels = Math.max(1, Math.round(floors * fractions[tier]));
    const bays = Math.max(3, Math.min(8, Math.round(tw / 4)));
    const sides = Math.max(3, Math.min(8, Math.round(td / 4)));
    const step = tierH / levels;
    const glass = shade(c.glass, 1.65), litGlass = shade(c.glow, 0.78);
    for (let floor = 0; floor < levels; floor++) {
      const y0 = base + step * (floor + 0.18), y1 = base + step * (floor + 0.86);
      for (let bay = 0; bay < bays; bay++) {
        const x0 = -tw / 2 + tw * (bay + 0.10) / bays;
        const x1 = -tw / 2 + tw * (bay + 0.90) / bays;
        const lit = (floor * 7 + bay * 3 + tier * 5) % 13 < 4;
        const pane = lit ? glow : solid, tint = lit ? litGlass : glass;
        pane.quad([x0,y0,td/2+0.035], [x1,y0,td/2+0.035], [x1,y1,td/2+0.035], [x0,y1,td/2+0.035], tint);
        pane.quad([x1,y0,-td/2-0.035], [x0,y0,-td/2-0.035], [x0,y1,-td/2-0.035], [x1,y1,-td/2-0.035], tint);
      }
      for (let bay = 0; bay < sides; bay++) {
        const z0 = -td / 2 + td * (bay + 0.10) / sides;
        const z1 = -td / 2 + td * (bay + 0.90) / sides;
        const lit = (floor * 5 + bay * 7 + tier * 3) % 13 < 4;
        const pane = lit ? glow : solid, tint = lit ? litGlass : glass;
        pane.quad([tw/2+0.035,y0,z1], [tw/2+0.035,y0,z0], [tw/2+0.035,y1,z0], [tw/2+0.035,y1,z1], tint);
        pane.quad([-tw/2-0.035,y0,z0], [-tw/2-0.035,y0,z1], [-tw/2-0.035,y1,z1], [-tw/2-0.035,y1,z0], tint);
      }
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      solid.box(sx * tw / 2, base, sz * td / 2, 0.22, tierH, 0.22, c.trim);
      glow.box(sx * (tw / 2 + 0.04), base + tierH * 0.08, sz * (td / 2 + 0.04),
        0.09, tierH * 0.82, 0.09, shade(c.glow, 0.7));
    }
    glow.box(0, base + tierH - 0.15, 0, tw * 1.008, 0.10, td * 1.008, shade(c.glow, 0.65));
    base += tierH;
  }
  const crown = text(params, "crown", "spire");
  if (crown === "spire") {
    solid.cone(0, base, 0, w * 0.16, h * 0.16, c.trim, 6);
    glow.cone(0, base + h * 0.12, 0, w * 0.045, h * 0.06, c.glow, 5);
  } else if (crown === "ring") {
    solid.cylinder(0, base, 0, w * 0.16, w * 0.16, 0.55, c.trim, 12);
    glow.cylinder(0, base + 0.55, 0, w * 0.17, w * 0.17, 0.12, c.glow, 12);
  } else if (crown === "antenna") {
    solid.cylinder(0, base, 0, 0.16, 0.06, h * 0.16, c.trim, 5);
    glow.sphere(0, base + h * 0.17, 0, 0.3, 0.3, 0.3, c.glow, 6, 3);
  }
  solid.box(w * 0.12, base, -d * 0.1, w * 0.2, 1.4, d * 0.2, c.trim);
  // entrance canopy, columns and door
  solid.box(0, 2.6, d / 2 + 1.15, w * 0.44, 0.24, 2.5, c.trim);
  for (const sx of [-1, 1]) {
    solid.cylinder(sx * w * 0.18, 0.2, d / 2 + 2.0, 0.12, 0.12, 2.45, c.trim, 5);
  }
  glow.quad([-w * 0.13, 0.4, d / 2 + 0.06], [w * 0.13, 0.4, d / 2 + 0.06], [w * 0.13, 2.35, d / 2 + 0.06], [-w * 0.13, 2.35, d / 2 + 0.06], c.glow);
}

function buildTowerGlass(solid: Builder, glow: Builder, params: Params, w: number, h: number, d: number, c: Record<string, THREE.Color>): void {
  const floors = Math.max(3, Math.min(32, Math.trunc(num(params, "floors", 12))));
  const podium = Math.min(4.5, h * 0.14);
  const tw = w * 0.82, td = d * 0.82;
  const top = h * 0.91;
  solid.box(0, 0, 0, w * 1.04, podium, d * 1.04, c.body);
  solid.box(0, podium, 0, tw, top - podium, td, shade(c.body, 0.85));
  solid.box(0, podium - 0.22, 0, w * 1.07, 0.22, d * 1.07, c.trim);
  solid.box(0, 0, 0, w * 1.09, Math.min(0.4, h * 0.025), d * 1.09, c.trim);
  const step = (top - podium) / floors;
  const bays = Math.max(3, Math.min(8, Math.round(tw / 4)));
  const sideBays = Math.max(3, Math.min(8, Math.round(td / 4)));
  for (let floor = 0; floor < floors; floor++) {
    const y0 = podium + floor * step + step * 0.16;
    const y1 = podium + (floor + 1) * step - step * 0.10;
    for (let bay = 0; bay < bays; bay++) {
      const x0 = -tw / 2 + tw * (bay + 0.07) / bays;
      const x1 = -tw / 2 + tw * (bay + 0.93) / bays;
      const lit = (floor * 7 + bay * 3) % 11 < 3;
      const pane = lit ? glow : solid;
      const tint = lit ? c.glow : shade(c.glass, (floor + bay) % 3 === 0 ? 1.08 : 0.92);
      pane.quad([x0,y0,td/2+0.035], [x1,y0,td/2+0.035], [x1,y1,td/2+0.035], [x0,y1,td/2+0.035], tint);
      pane.quad([x1,y0,-td/2-0.035], [x0,y0,-td/2-0.035], [x0,y1,-td/2-0.035], [x1,y1,-td/2-0.035], tint);
    }
    for (let bay = 0; bay < sideBays; bay++) {
      const z0 = -td / 2 + td * (bay + 0.07) / sideBays;
      const z1 = -td / 2 + td * (bay + 0.93) / sideBays;
      const lit = (floor * 5 + bay * 7) % 13 < 3;
      const pane = lit ? glow : solid;
      const tint = lit ? c.glow : c.glass;
      pane.quad([tw/2+0.035,y0,z1], [tw/2+0.035,y0,z0], [tw/2+0.035,y1,z0], [tw/2+0.035,y1,z1], tint);
      pane.quad([-tw/2-0.035,y0,z0], [-tw/2-0.035,y0,z1], [-tw/2-0.035,y1,z1], [-tw/2-0.035,y1,z0], tint);
    }
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    solid.box(sx * tw / 2, podium, sz * td / 2, 0.22, top - podium, 0.22, c.trim);
    glow.box(sx * (tw / 2 + 0.04), podium + (top - podium) * 0.08, sz * (td / 2 + 0.04),
      0.09, (top - podium) * 0.84, 0.09, shade(c.glow, 0.7));
  }
  solid.box(0, top, 0, tw * 1.04, h * 0.018, td * 1.04, c.trim);
  solid.box(0, top + h * 0.018, 0, tw * 0.66, h * 0.055, td * 0.66, shade(c.body, 0.9));
  solid.box(0, h * 0.983, 0, tw * 0.68, h * 0.017, td * 0.68, c.trim);
  solid.box(0, podium * 0.78, d * 0.52 + 0.9, w * 0.48, 0.18, 2.2, c.trim);
  glow.quad([-w*0.17,0.35,d*0.52+0.04], [w*0.17,0.35,d*0.52+0.04], [w*0.17,podium*0.72,d*0.52+0.04], [-w*0.17,podium*0.72,d*0.52+0.04], c.glow);
}

function buildSlabResidential(solid: Builder, glow: Builder, params: Params, w: number, h: number, d: number, c: Record<string, THREE.Color>): void {
  const floors = Math.max(2, num(params, "floors", 8));
  const wing = flag(params, "wing");
  const slabW = w * (wing ? 0.72 : 0.9);
  const slabD = d * 0.58;
  solid.box(-w * 0.05, 0, 0, slabW, h * 0.92, slabD, c.body);
  if (wing) {
    solid.box(w * 0.34, 0, d * 0.06, w * 0.3, h, d * 0.66, shade(c.body, 0.92));
  }
  const step = (h * 0.92) / floors;
  for (let floor = 1; floor < floors; floor++) {
    const y = floor * step;
    // balcony slab, railing and glazed door
    solid.box(-w * 0.05, y, slabD / 2 + 1.05, slabW * 0.78, 0.14, 2.0, c.trim);
    solid.box(-w * 0.05, y + 0.14, slabD / 2 + 2.0, slabW * 0.78, 0.72, 0.08, c.trim);
    glow.quad(
      [-w * 0.05 - slabW * 0.35, y + 0.2, slabD / 2 + 2.06],
      [-w * 0.05 + slabW * 0.35, y + 0.2, slabD / 2 + 2.06],
      [-w * 0.05 + slabW * 0.35, y + 0.75, slabD / 2 + 2.06],
      [-w * 0.05 - slabW * 0.35, y + 0.75, slabD / 2 + 2.06],
      c.glow,
    );
    // front windows between the balconies
    for (let bay = 0; bay < 3; bay++) {
      const x = -w * 0.05 + (bay - 1) * slabW * 0.26;
      glow.quad([x - slabW * 0.09, y + step * 0.18, slabD / 2 + 0.04], [x + slabW * 0.09, y + step * 0.18, slabD / 2 + 0.04], [x + slabW * 0.09, y + step * 0.62, slabD / 2 + 0.04], [x - slabW * 0.09, y + step * 0.62, slabD / 2 + 0.04], c.glow);
    }
    // balcony railing bars
    for (let bar = 0; bar < 5; bar++) {
      const x = -w * 0.05 - slabW * 0.35 + (slabW * 0.7 * bar) / 4;
      solid.box(x, y + 0.14, slabD / 2 + 2.0, 0.06, 0.72, 0.06, c.trim);
    }
    // back windows
    glow.box(-w * 0.05, y + step * 0.25, -slabD / 2 - 0.03, slabW * 0.74, step * 0.34, 0.06, c.glow);
  }
  if (text(params, "roof", "flat") === "gable") {
    solid.gable(-w * 0.05, h * 0.92, 0, slabW * 1.1, slabD * 1.14, h * 0.18, c.trim);
  } else {
    solid.box(-w * 0.05, h * 0.92, 0, slabW * 0.94, 0.35, slabD * 0.94, c.trim);
    solid.cylinder(w * 0.16, h * 0.92, -d * 0.1, w * 0.055, w * 0.055, 1.6, c.trim, 6);
    solid.box(w * 0.16, h * 1.02, -d * 0.1, w * 0.13, 0.1, w * 0.13, c.trim);
  }
  solid.box(-w * 0.42, 0, d * 0.2, 0.8, h * 0.55, 0.8, c.trim);
  glow.box(-w * 0.42, h * 0.55, d * 0.2, 0.3, 0.08, 0.3, c.glow);
  // entrance
  glow.quad([-w * 0.09, 0.3, slabD / 2 + 0.03], [w * 0.09, 0.3, slabD / 2 + 0.03], [w * 0.09, 2.2, slabD / 2 + 0.03], [-w * 0.09, 2.2, slabD / 2 + 0.03], c.glow);
}

function faceZ(builder: Builder, x: number, y: number, z: number, w: number, h: number, sign: number, color: THREE.Color): void {
  const a: Vec3 = [x - w / 2, y, z], b: Vec3 = [x + w / 2, y, z];
  const c: Vec3 = [x + w / 2, y + h, z], d: Vec3 = [x - w / 2, y + h, z];
  if (sign > 0) builder.quad(a, b, c, d, color);
  else builder.quad(b, a, d, c, color);
}

function faceX(builder: Builder, x: number, y: number, z: number, w: number, h: number, sign: number, color: THREE.Color): void {
  const a: Vec3 = [x, y, z + w / 2], b: Vec3 = [x, y, z - w / 2];
  const c: Vec3 = [x, y + h, z - w / 2], d: Vec3 = [x, y + h, z + w / 2];
  if (sign > 0) builder.quad(a, b, c, d, color);
  else builder.quad(b, a, d, c, color);
}

function buildSlabResidentialV3(solid: Builder, glow: Builder, params: Params, w: number, h: number, d: number, c: Record<string, THREE.Color>): void {
  const floors = Math.max(2, Math.min(32, Math.trunc(num(params, "floors", 8))));
  const wing = flag(params, "wing"), cx = -w * 0.05;
  const sw = w * (wing ? 0.72 : 0.9), sd = d * 0.58;
  const pitched = text(params, "roof", "flat") === "gable";
  const roofH = pitched ? Math.min(h * 0.12, sd * 0.18, 3.2) : Math.min(0.55, h * 0.055);
  const bodyH = h - roofH, step = bodyH / floors;
  const seed = Math.trunc(num(params, "seed", 0));
  solid.box(cx, 0, 0, sw, bodyH, sd, c.body);
  solid.box(cx, 0, 0, sw * 1.01, Math.min(0.45, h * 0.04), sd * 1.02, shade(c.body, 0.76));
  if (wing) solid.box(w * 0.34, 0, d * 0.06, w * 0.3, bodyH, d * 0.66, shade(c.body, 0.92));
  for (let floor = 0; floor < floors; floor++) {
    const y = floor * step;
    for (const sign of [-1, 1]) {
      for (let bay = 0; bay < 3; bay++) {
        const x = cx + (bay - 1) * sw * 0.27;
        const ww = sw * 0.19, wh = step * 0.56, wy = y + step * 0.19;
        faceZ(solid, x, wy, sign * (sd / 2 + 0.025), ww, wh, sign, shade(c.body, 0.6));
        const lit = (floor * 7 + bay * 3 + seed % 11 + (sign < 0 ? 2 : 0)) % 11 < 2;
        faceZ(lit ? glow : solid, x, wy + wh * 0.07, sign * (sd / 2 + 0.045), ww * 0.9, wh * 0.86, sign, lit ? shade(c.glow, 0.7) : shade(c.glass, 1.5));
      }
    }
    for (const sign of [-1, 1]) {
      if (wing && sign > 0) continue;
      for (let bay = 0; bay < 2; bay++) {
        const z = (bay - 0.5) * sd * 0.46;
        faceX(solid, cx + sign * (sw / 2 + 0.025), y + step * 0.2, z, sd * 0.3, step * 0.54, sign, shade(c.glass, 1.5));
      }
    }
    if (floor > 0) {
      const depth = Math.min(1.5, sd * 0.18), bw = sw * 0.79;
      solid.box(cx, y, sd / 2 + depth / 2, bw, 0.14, depth, shade(c.trim, 0.8));
      solid.box(cx, y + 0.83, sd / 2 + depth - 0.04, bw, 0.05, 0.07, c.trim);
      for (let post = 0; post < 4; post++) {
        const x = cx - bw / 2 + bw * post / 3;
        solid.box(x, y + 0.14, sd / 2 + depth - 0.04, 0.05, 0.69, 0.05, c.trim);
      }
    }
    if (wing) {
      for (const sign of [-1, 1]) {
        faceZ(solid, w * 0.34, y + step * 0.2, d * 0.06 + sign * (d * 0.33 + 0.025), w * 0.19, step * 0.54, sign, shade(c.glass, 1.5));
      }
    }
  }
  if (pitched) {
    solid.gable(cx, bodyH, 0, sw * 1.04, sd * 1.06, roofH, shade(c.trim, 0.75));
  } else {
    solid.box(cx, bodyH, 0, sw * 1.02, roofH * 0.36, sd * 1.02, shade(c.trim, 0.8));
    const wall = Math.min(0.22, sd * 0.04), ph = roofH * 0.64;
    for (const sign of [-1, 1]) {
      solid.box(cx, bodyH + roofH * 0.36, sign * (sd / 2 - wall / 2), sw, ph, wall, c.body);
      solid.box(cx + sign * (sw / 2 - wall / 2), bodyH + roofH * 0.36, 0, wall, ph, sd, c.body);
    }
  }
}

function buildParametricBuilding(solid: Builder, glow: Builder, params: Params, w: number, h: number, d: number, c: Record<string, THREE.Color>): void {
  w -= Math.min(0.5, w * 0.04);
  d -= 2 * Math.min(1.4, d * 0.12);
  const style = text(params, "style", "modern");
  const wallMaterial = text(params, "wall_material", "concrete");
  const roof = text(params, "roof", "flat");
  const floors = Math.max(1, Math.min(80, Math.trunc(num(params, "floors", Math.max(1, Math.round(h / 3))))));
  const columns = Math.max(1, Math.min(16, Math.trunc(num(params, "window_columns", Math.max(1, Math.round(w / 4))))));
  const rows = Math.max(1, Math.min(16, Math.trunc(num(params, "window_rows", floors))));
  const hasDoor = flag(params, "door");
  const bodyH = h * 0.84;
  const roofH = h * 0.16;
  const { body, trim, glass, glow: glowC } = c;
  solid.box(0, 0, 0, w, bodyH, d, body);
  // A raised base and projecting cornice give the facade a readable street scale.
  const baseH = Math.min(0.6, h * 0.055);
  const edge = Math.min(0.08, w * 0.018, d * 0.018);
  solid.box(0, 0, 0, w + edge * 2, baseH, d + edge * 2, shade(body, 0.78));
  solid.box(0, bodyH - h * 0.025, 0, w + edge * 2, h * 0.025, d + edge * 2, trim);

  if (["concrete", "brick", "metal"].includes(wallMaterial)) {
    const bands = Math.max(1, Math.min(floors, 12));
    for (let index = 1; index <= bands; index++) {
      const y = (bodyH * index) / (bands + 1);
      const bandColor = wallMaterial === "concrete" ? shade(body, 0.84) : trim;
      solid.box(0, y, d / 2 + 0.012, w * 0.98, 0.035, 0.025, bandColor);
      solid.box(0, y, -d / 2 - 0.012, w * 0.98, 0.035, 0.025, bandColor);
    }
  } else if (wallMaterial === "timber") {
    const battens = Math.max(3, Math.min(columns * 2 + 1, 17));
    for (let index = 0; index < battens; index++) {
      const x = -w * 0.46 + (w * 0.92 * index) / Math.max(1, battens - 1);
      solid.box(x, 0, d / 2 + 0.015, 0.045, bodyH, 0.03, trim);
      solid.box(x, 0, -d / 2 - 0.015, 0.045, bodyH, 0.03, trim);
    }
  }

  const frontZ = d / 2 + 0.035;
  const backZ = -d / 2 - 0.035;
  const sideX = w / 2 + 0.035;
  const leftX = -w / 2 - 0.035;
  const windowWidth = (w * (wallMaterial === "glass" ? 0.74 : 0.68) * 0.72) / columns;
  const windowHeight = (bodyH * 0.55) / rows;
  const pane = style === "futuristic" ? glow : solid;
  const paneColor = style === "futuristic" ? glowC : glass;
  for (let row = 0; row < rows; row++) {
    const centreY = bodyH * 0.22 + (bodyH * 0.62 * (row + 0.5)) / rows;
    const y0 = centreY - windowHeight / 2;
    const y1 = centreY + windowHeight / 2;
    for (let column = 0; column < columns; column++) {
      const centreX = -w * 0.34 + (w * 0.68 * (column + 0.5)) / columns;
      const x0 = centreX - windowWidth / 2;
      const x1 = centreX + windowWidth / 2;
      const lit = params.detail_version === 3 && style !== "futuristic" &&
        (row * 7 + column * 3 + Math.abs(Math.trunc(num(params, "seed", 0))) % 11) % 11 < 2;
      const frontPane = lit ? glow : pane;
      const frontColor = lit ? shade(glowC, 0.7) : params.detail_version === 3 && style !== "futuristic" ? shade(glass, 1.65) : paneColor;
      if (!(hasDoor && row === 0 && Math.abs(centreX) < w * (style === "industrial" ? 0.16 : 0.1))) {
        const border = Math.min(0.16, windowWidth * 0.09, windowHeight * 0.12);
        const frame = shade(body, 0.62);
        solid.quad([x0 - border, y0 - border, frontZ - 0.01], [x1 + border, y0 - border, frontZ - 0.01], [x1 + border, y1 + border, frontZ - 0.01], [x0 - border, y1 + border, frontZ - 0.01], frame);
        solid.quad([x1 + border, y0 - border, backZ + 0.01], [x0 - border, y0 - border, backZ + 0.01], [x0 - border, y1 + border, backZ + 0.01], [x1 + border, y1 + border, backZ + 0.01], frame);
        frontPane.quad([x0, y0, frontZ], [x1, y0, frontZ], [x1, y1, frontZ], [x0, y1, frontZ], frontColor);
        frontPane.quad([x1, y0, backZ], [x0, y0, backZ], [x0, y1, backZ], [x1, y1, backZ], frontColor);
        const bar = Math.min(0.055, windowWidth * 0.06), barColor = shade(body, 0.8);
        solid.quad([centreX-bar,y0,frontZ+0.006], [centreX+bar,y0,frontZ+0.006],
          [centreX+bar,y1,frontZ+0.006], [centreX-bar,y1,frontZ+0.006], barColor);
        solid.quad([centreX+bar,y0,backZ-0.006], [centreX-bar,y0,backZ-0.006],
          [centreX-bar,y1,backZ-0.006], [centreX+bar,y1,backZ-0.006], barColor);
        if (style === "classic" || style === "modern") {
          solid.box(centreX, y0 - border, frontZ + border * 0.5, windowWidth + border * 2, border * 0.65, border * 2, trim);
        }
      }
      const sideWidth = (d * 0.62 * 0.72) / columns;
      const centreZ = -d * 0.31 + (d * 0.62 * (column + 0.5)) / columns;
      const z0 = centreZ - sideWidth / 2;
      const z1 = centreZ + sideWidth / 2;
      pane.quad([sideX, y0, z1], [sideX, y0, z0], [sideX, y1, z0], [sideX, y1, z1], paneColor);
      pane.quad([leftX, y0, z0], [leftX, y0, z1], [leftX, y1, z1], [leftX, y1, z0], paneColor);
      if (style === "classic") solid.box(centreX, y1, d / 2 + 0.02, windowWidth * 1.14, 0.06, 0.035, trim);
    }
  }

  if (wallMaterial === "brick") {
    const columnsOfJoints = Math.max(1, Math.min(columns * 2, 16));
    const rowsOfJoints = Math.max(1, Math.min(floors * 2, 20));
    for (let column = 0; column < columnsOfJoints; column++) {
      const x = -w * 0.46 + (w * 0.92 * (column + 0.5)) / columnsOfJoints;
      for (let row = 0; row < rowsOfJoints; row++) {
        const y = (bodyH * (row + 0.5)) / rowsOfJoints;
        if ((row + column) % 2 === 0) solid.box(x, y, d / 2 + 0.016, w * 0.018, 0.025, 0.025, trim);
      }
    }
  }

  if (hasDoor) {
    const doorWidth = w * (style === "industrial" ? 0.42 : 0.2);
    const doorHeight = Math.min(bodyH * 0.58, h * (style === "industrial" ? 0.52 : 0.28));
    solid.box(0, 0, d / 2 + 0.045, doorWidth, doorHeight, 0.08, trim);
    solid.box(0, 0.06, d / 2 + 0.09, doorWidth * 0.78, Math.max(0.1, doorHeight - 0.06), 0.03, body);
    if (style === "futuristic") {
      glow.quad([-doorWidth * 0.39, 0.1, d / 2 + 0.11], [doorWidth * 0.39, 0.1, d / 2 + 0.11], [doorWidth * 0.39, doorHeight, d / 2 + 0.11], [-doorWidth * 0.39, doorHeight, d / 2 + 0.11], glowC);
    }
    if (style === "modern" && h >= 4) {
      const canopyH = doorHeight + Math.min(0.25, h * 0.025);
      const depth = Math.min(1.3, d * 0.12);
      solid.box(0, canopyH, d / 2 + depth / 2, doorWidth * 1.65, Math.min(0.18, h * 0.025), depth, trim);
    }
    if (style === "classic" && h >= 4) {
      const depth = Math.min(1.2, d * 0.12), porchWidth = doorWidth * 1.8;
      solid.box(0, doorHeight, d / 2 + depth / 2, porchWidth, Math.min(0.18, h * 0.025), depth, trim);
      for (const side of [-1, 1]) {
        solid.box(side * porchWidth * 0.43, 0, d / 2 + depth * 0.85, 0.12, doorHeight, 0.12, trim);
      }
    }
  }

  if (roof === "gable") {
    solid.gable(0, bodyH, 0, w, d, roofH, trim);
    const tile = shade(trim, 0.84);
    for (const sign of [-1, 1]) for (let row = 1; row <= 5; row++) {
      const z0 = sign * d / 2 * (row / 6), z1 = sign * d / 2 * (row / 6 + 0.018);
      const y0 = bodyH + roofH * (1 - Math.abs(z0) / (d / 2)) + 0.012;
      const y1 = bodyH + roofH * (1 - Math.abs(z1) / (d / 2)) + 0.012;
      if (sign < 0) solid.quad([-w/2,y0,z0], [w/2,y0,z0], [w/2,y1,z1], [-w/2,y1,z1], tile);
      else solid.quad([w/2,y0,z0], [-w/2,y0,z0], [-w/2,y1,z1], [w/2,y1,z1], tile);
    }
    solid.box(w * 0.24, bodyH + roofH * 0.65, 0, w * 0.09, roofH * 0.3, d * 0.1, body);
  } else if (roof === "hip") {
    const x0 = -w / 2;
    const x1 = w / 2;
    const z0 = -d / 2;
    const z1 = d / 2;
    const ridge: Vec3 = [0, bodyH + roofH, 0];
    const corners: Vec3[] = [[x0, bodyH, z0], [x1, bodyH, z0], [x1, bodyH, z1], [x0, bodyH, z1]];
    for (let index = 0; index < corners.length; index++) solid.tri(corners[(index + 1) % 4], corners[index], ridge, trim);
  } else if (roof === "shed") {
    solid.quad([w / 2, bodyH, -d / 2], [-w / 2, bodyH, -d / 2], [-w / 2, bodyH + roofH, d / 2], [w / 2, bodyH + roofH, d / 2], trim);
  } else {
    const deck = bodyH + Math.max(0.08, h * 0.035);
    solid.box(0, bodyH, 0, w, deck - bodyH, d, trim);
    const parapetH = Math.min(0.65, h * 0.055);
    const rim = Math.min(0.28, w * 0.025, d * 0.025);
    for (const sign of [-1, 1]) {
      solid.box(0, deck, sign * (d - rim) / 2, w, parapetH, rim, body);
      solid.box(sign * (w - rim) / 2, deck, 0, rim, parapetH, d - rim * 2, body);
    }
    if (w >= 5 && d >= 5) {
      solid.box(w * 0.18, deck, -d * 0.15, w * 0.19, parapetH * 0.8, d * 0.22, shade(trim, 0.8));
    }
  }

  if (style === "futuristic") {
    const finWidth = Math.max(0.06, Math.min(w * 0.025, 0.35));
    for (const x of [-w * 0.46, w * 0.46]) glow.box(x, 0, d / 2 + 0.018, finWidth, bodyH, 0.035, glowC);
  }
  if (params.detail_version === 3) {
    const pier = Math.min(0.25, w * 0.02);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      solid.box(sx * (w / 2 - pier / 2), baseH, sz * (d / 2 + 0.035), pier, bodyH - baseH, 0.12, shade(body, 0.85));
    }
    if (style === "modern" && h >= 8 && Math.trunc(num(params, "seed", 0)) % 3 === 0) {
      const depth = Math.min(0.85, d * 0.08);
      for (let row = 1; row < rows; row++) {
        const y = bodyH * 0.22 + bodyH * 0.62 * (row + 0.5) / rows - windowHeight / 2;
        solid.box(0, y - 0.13, d / 2 + depth / 2, w * 0.72, 0.11, depth, shade(trim, 0.8));
        solid.box(0, y + 0.7, d / 2 + depth - 0.04, w * 0.72, 0.045, 0.06, trim);
        for (const sx of [-1, 0, 1]) {
          solid.box(sx * w * 0.35, y - 0.02, d / 2 + depth - 0.04, 0.045, 0.72, 0.045, trim);
        }
      }
    }
    if (hasDoor && style !== "futuristic") {
      const doorWidth = w * (style === "industrial" ? 0.42 : 0.2);
      const doorHeight = Math.min(bodyH * 0.58, h * (style === "industrial" ? 0.52 : 0.28));
      solid.box(doorWidth * 0.27, doorHeight * 0.4, d / 2 + 0.13, 0.035, doorHeight * 0.23, 0.05, trim);
    }
  }
}

function buildHallIndustrial(solid: Builder, glow: Builder, params: Params, w: number, h: number, d: number, c: Record<string, THREE.Color>): void {
  const bodyH = h * 0.66;
  solid.box(0, 0, 0, w, bodyH, d, c.body);
  solid.gable(0, bodyH, 0, w * 1.04, d * 1.02, Math.max(2, h * 0.24), c.trim);
  const bays = Math.max(2, num(params, "bays", 4));
  for (let bay = 0; bay < bays; bay++) {
    const x = -w / 2 + (w * (bay + 0.5)) / bays;
    glow.box(x, bodyH * 0.12, d / 2 + 0.06, (w / bays) * 0.7, bodyH * 0.55, 0.12, c.glow);
    solid.box(x, 0, d / 2 + 0.2, (w / bays) * 0.86, 0.4, 0.35, c.trim);
    // roof skylight
    glow.box(x, bodyH + 0.16, -d * 0.16, (w / bays) * 0.42, 0.22, d * 0.5, c.glow);
  }
  const vents = Math.max(1, num(params, "vents", 3));
  for (let i = 0; i < vents; i++) {
    const x = -w * 0.3 + (w * 0.6 * i) / Math.max(1, vents - 1);
    solid.cylinder(x, bodyH + h * 0.18, -d * 0.1, w * 0.03, w * 0.03, h * 0.16, c.trim, 6);
    glow.cylinder(x, bodyH + h * 0.34, -d * 0.1, w * 0.032, w * 0.02, 0.12, c.glow, 6);
  }
  if (flag(params, "chimney")) {
    solid.cylinder(w * 0.38, bodyH, -d * 0.3, w * 0.04, w * 0.03, h * 0.4, c.trim, 7);
    glow.cylinder(w * 0.38, bodyH + h * 0.4, -d * 0.3, w * 0.055, w * 0.03, 0.45, c.glow, 7);
  }
  // loading door and office window
  solid.box(0, 0.2, d / 2 + 0.28, w * 0.24, bodyH * 0.55, 0.4, c.trim);
  glow.quad([-w * 0.06, 0.5, d / 2 + 0.5], [w * 0.06, 0.5, d / 2 + 0.5], [w * 0.06, bodyH * 0.45, d / 2 + 0.5], [-w * 0.06, bodyH * 0.45, d / 2 + 0.5], c.glow);
  // roof ridge sign
  solid.box(0, bodyH + h * 0.24, d * 0.02, w * 0.18, 0.5, 0.1, c.trim);
}

function buildPavilion(solid: Builder, glow: Builder, params: Params, w: number, h: number, d: number, c: Record<string, THREE.Color>): void {
  const baseH = Math.min(0.5, h * 0.08);
  solid.box(0, 0, 0, w * 1.08, baseH, d * 1.08, c.trim);
  const bodyH = h * 0.52;
  solid.box(0, baseH, 0, w, bodyH, d, c.body);
  solid.gable(0, baseH + bodyH, 0, w * 1.25, d * 1.25, h * 0.28, c.trim);
  glow.quad([-w * 0.11, baseH + 0.5, d / 2 + 0.04], [w * 0.11, baseH + 0.5, d / 2 + 0.04], [w * 0.11, baseH + bodyH * 0.62, d / 2 + 0.04], [-w * 0.11, baseH + bodyH * 0.62, d / 2 + 0.04], c.glow);
  for (const sx of [-1, 1]) {
    glow.quad([sx * w * 0.36 - w * 0.08, baseH + bodyH * 0.34, d / 2 + 0.04], [sx * w * 0.36 + w * 0.08, baseH + bodyH * 0.34, d / 2 + 0.04], [sx * w * 0.36 + w * 0.08, baseH + bodyH * 0.66, d / 2 + 0.04], [sx * w * 0.36 - w * 0.08, baseH + bodyH * 0.66, d / 2 + 0.04], c.glow);
  }
  // porch canopy and posts
  solid.box(0, baseH + bodyH * 0.62, d / 2 + 1.15, w * 0.8, 0.16, 2.3, c.trim);
  for (const sx of [-1, 1]) {
    solid.box(sx * w * 0.33, baseH, d / 2 + 2.1, 0.18, bodyH * 0.62, 0.18, c.trim);
  }
  if (flag(params, "chimney")) {
    solid.box(w * 0.3, baseH + bodyH, -d * 0.2, w * 0.08, h * 0.24, d * 0.08, c.trim);
    glow.box(w * 0.3, baseH + bodyH + h * 0.24 - 0.1, -d * 0.2, w * 0.1, 0.12, d * 0.1, c.glow);
  }
  // ridge cap follows the gable; a flat slab here would hide the pitched roof
  solid.box(0, baseH + bodyH + h * 0.28, 0, w * 1.26, 0.12, 0.32, c.trim);
}

// ----------------------------------------------------------------- vegetation
function buildGroundFoliage(solid: Builder, params: Params, c: Record<string, THREE.Color>,
  w: number, h: number, d: number, archetype: string): void {
  const seed = Math.trunc(num(params, "seed", 0));
  const detail = Math.trunc(Math.max(4, Math.min(24, num(params, "detail", 12))));
  for (let i = 0; i < detail; i++) {
    const angle = TAU * (i * 0.61803398875 + (seed % 17) / 17);
    const radius = 0.15 + 0.35 * ((i * 37 + seed) % 100) / 100;
    const x = Math.cos(angle) * w * radius, z = Math.sin(angle) * d * radius;
    const color = shade(c.trim, 0.78 + ((i * 23 + seed) % 40) / 100);
    if (archetype === "grass_tuft") {
      const dx = -Math.sin(angle) * w * 0.025, dz = Math.cos(angle) * d * 0.025;
      const tip: Vec3 = [x * 1.4, h * (0.55 + ((i * 19 + seed) % 45) / 100), z * 1.4];
      const left: Vec3 = [x - dx, 0, z - dz], right: Vec3 = [x + dx, 0, z + dz];
      const midLeft: Vec3 = [x * 1.12 - dx * 0.7, tip[1] * 0.55, z * 1.12 - dz * 0.7];
      const midRight: Vec3 = [x * 1.12 + dx * 0.7, tip[1] * 0.55, z * 1.12 + dz * 0.7];
      solid.tri(left, right, midRight, color);
      solid.tri(left, midRight, midLeft, color);
      solid.tri(midLeft, midRight, tip, color);
    } else {
      solid.sphere(x, h * 0.25, z, w * 0.16, h * 0.3, d * 0.16, color, 6, 3);
    }
  }
}

function buildPine(solid: Builder, params: Params, w: number, h: number, c: Record<string, THREE.Color>): void {
  solid.cylinder(0, 0, 0, w * 0.05, w * 0.03, h * 0.72, c.body, 6);
  const layers = Math.max(3, num(params, "layers", 5));
  const segments = Math.max(5, num(params, "segments", 8));
  const variation = "detail" in params ? ((num(params, "seed", 0) % 17) - 8) / 100 : 0;
  for (let layer = 0; layer < layers; layer++) {
    const t = layer / Math.max(1, layers - 1);
    const y = h * (0.16 + t * 0.62);
    const radius = w * 0.52 * (1 - t * 0.72) * (1 + variation * t);
    const color = layer % 2 === 0 ? c.trim : shade(c.trim, 0.72);
    solid.cone(0, y, 0, radius, h * (0.34 - t * 0.08), color, segments);
  }
  // lower branches and a lighter crown give the silhouette real needle structure
  for (let i = 0; i < 4; i++) {
    const angle = (TAU * i) / 4 + 0.4;
    solid.beam([0, h * 0.24, 0], [Math.cos(angle) * w * 0.34, h * 0.36, Math.sin(angle) * w * 0.34], w * 0.018, c.body, 4);
  }
  solid.cone(0, h * 0.82, 0, w * 0.1, h * 0.18, shade(c.trim, 1.18), 6);
}

function buildBroadleaf(solid: Builder, params: Params, w: number, h: number, c: Record<string, THREE.Color>): void {
  const phase = "detail" in params ? (num(params, "seed", 0) % 19) / 19 : 0;
  solid.cylinder(0, 0, 0, w * 0.07, w * 0.045, h * 0.48, c.body, 7);
  const branches = Math.max(3, num(params, "branches", 4));
  for (let i = 0; i < branches; i++) {
    const angle = (TAU * i) / branches + 0.2 + phase;
    solid.beam([0, h * 0.4, 0], [Math.cos(angle) * w * 0.3, h * 0.7, Math.sin(angle) * w * 0.3], w * 0.035, c.body, 5);
  }
  const canopy = Math.max(4, num(params, "canopy", 6));
  for (let i = 0; i < canopy; i++) {
    const angle = (TAU * i) / canopy + 0.15 + phase;
    const radius = w * (0.14 + ((i * 37) % 100) / 100 * 0.16);
    const color = i % 3 === 0 ? shade(c.trim, 0.82) : i % 3 === 1 ? c.trim : shade(c.trim, 1.12);
    solid.sphere(Math.cos(angle) * w * 0.24, h * (0.66 + ((i * 23) % 100) / 100 * 0.26), Math.sin(angle) * w * 0.24, radius, radius * 0.85, radius, color, 7, 4);
  }
}

function buildPalm(solid: Builder, params: Params, w: number, h: number, c: Record<string, THREE.Color>): void {
  const lean = num(params, "lean", 0.08);
  const segments = 7;
  for (let i = 0; i < segments; i++) {
    const t0 = i / segments;
    const t1 = (i + 1) / segments;
    const x0 = lean * h * t0 * t0;
    const x1 = lean * h * t1 * t1;
    solid.cylinder(x0, (h * 0.78 * i) / segments, 0, w * 0.045 * (1 - t0 * 0.4), w * 0.045 * (1 - t1 * 0.4), (h * 0.78) / segments, c.body, 6);
    solid.box(x1, (h * 0.78 * t1) - 0.05, 0, w * 0.09 * (1 - t1 * 0.4), 0.12, w * 0.09 * (1 - t1 * 0.4), shade(c.body, 0.86));
  }
  // The last trunk cylinder is centred at x0 of the final segment (y = 0.78 h).
  const topX = (lean * h * (segments - 1) * (segments - 1)) / (segments * segments);
  const topY = h * 0.78;
  const fronds = Math.max(8, num(params, "fronds", 11));
  for (let i = 0; i < fronds; i++) {
    const angle = (TAU * i) / fronds + 0.1;
    const droop = 0.08 + ((i * 17) % 100) / 100 * 0.16;
    const tip: Vec3 = [topX + Math.cos(angle) * w * 0.65, topY - h * droop, Math.sin(angle) * w * 0.65];
    const colour = i % 2 === 0 ? c.trim : shade(c.trim, 0.78);
    solid.beam([topX, topY, 0], tip, w * 0.038, colour, 4);
    // a flat leaf blade gives the frond width instead of a thin wire
    const perpX = -Math.sin(angle) * w * 0.13;
    const perpZ = Math.cos(angle) * w * 0.13;
    solid.quad(
      [topX + perpX, topY, perpZ],
      [topX - perpX, topY, -perpZ],
      [tip[0] - perpX * 0.18, tip[1], tip[2] - perpZ * 0.18],
      [tip[0] + perpX * 0.18, tip[1], tip[2] + perpZ * 0.18],
      colour,
    );
    // split leaf tips
    solid.beam(tip, [tip[0] + Math.cos(angle + 0.5) * w * 0.18, tip[1] - h * 0.06, tip[2] + Math.sin(angle + 0.5) * w * 0.18], w * 0.018, c.trim, 3);
  }
  for (let i = 0; i < 3; i++) {
    const angle = (TAU * i) / 3;
    solid.sphere(topX + Math.cos(angle) * 0.3, topY - 0.32, Math.sin(angle) * 0.3, 0.23, 0.23, 0.23, shade(c.body, 0.8), 6, 3);
  }
}

function buildDeadTree(solid: Builder, params: Params, w: number, h: number, c: Record<string, THREE.Color>): void {
  solid.cylinder(0, 0, 0, w * 0.06, w * 0.03, h * 0.8, c.body, 6);
  const branches = Math.max(4, num(params, "branches", 6));
  for (let i = 0; i < branches; i++) {
    const angle = (TAU * i) / branches + 0.3;
    const startY = h * (0.3 + 0.5 * (i / Math.max(1, branches)));
    const end: Vec3 = [Math.cos(angle) * w * 0.46, startY + h * (0.08 + ((i * 29) % 100) / 100 * 0.16), Math.sin(angle) * w * 0.46];
    solid.beam([0, startY, 0], end, w * 0.028, c.body, 4);
    if (i % 2 === 0) {
      solid.beam(end, [end[0] * 1.3, end[1] + h * 0.08, end[2] * 1.2], w * 0.016, c.body, 3);
    }
  }
  solid.cylinder(0, h * 0.78, 0, w * 0.02, w * 0.01, h * 0.18, c.body, 4);
}

// ---------------------------------------------------------------------- props
function buildStreetlight(solid: Builder, glow: Builder, params: Params, w: number, h: number, c: Record<string, THREE.Color>): void {
  solid.cylinder(0, 0, 0, w * 0.5, w * 0.34, 0.3, c.trim, 8);
  solid.cylinder(0, 0.3, 0, w * 0.22, w * 0.12, h * 0.94, c.body, 7);
  solid.box(0, h * 0.9, 0.42, 0.16, 0.16, 0.95, c.body);
  solid.box(0, h * 0.84, 0.98, 0.46, 0.2, 0.58, c.trim);
  glow.box(0, h * 0.8, 0.98, 0.3, 0.06, 0.4, c.glow);
  if (flag(params, "banner")) {
    solid.box(0.22, h * 0.55, 0, 0.06, 1.6, 0.8, c.trim);
    glow.quad([0.26, h * 0.6, -0.22], [0.26, h * 0.6, 0.22], [0.26, h * 0.78, 0.22], [0.26, h * 0.78, -0.22], c.glow);
  }
}

function buildVehicle(solid: Builder, glow: Builder, params: Params, w: number, h: number, d: number, c: Record<string, THREE.Color>): void {
  const van = text(params, "type", "car") === "van";
  solid.box(0, h * 0.16, 0, w, h * (van ? 0.5 : 0.36), d * 0.96, c.body);
  if (van) {
    solid.box(0, h * 0.66, -d * 0.04, w * 0.92, h * 0.3, d * 0.7, c.body);
    glow.quad([-w * 0.32, h * 0.72, d * 0.32], [w * 0.32, h * 0.72, d * 0.32], [w * 0.32, h * 0.88, d * 0.32], [-w * 0.32, h * 0.88, d * 0.32], c.glow);
  } else {
    solid.box(0, h * 0.48, -d * 0.04, w * 0.76, h * 0.3, d * 0.5, c.glass);
    solid.box(0, h * 0.15, d * 0.44, w * 0.6, h * 0.22, 0.5, shade(c.body, 1.1));
    solid.box(0, h * 0.45, -d * 0.34, w * 0.7, h * 0.12, d * 0.2, shade(c.body, 0.9));
  }
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      solid.beam([sx * w * 0.44 - 0.12, h * 0.2, sz * d * 0.3], [sx * w * 0.44 + 0.12, h * 0.2, sz * d * 0.3], h * 0.17, c.glass, 7);
      solid.beam([sx * w * 0.44 - 0.13, h * 0.2, sz * d * 0.3], [sx * w * 0.44 + 0.13, h * 0.2, sz * d * 0.3], h * 0.1, c.body, 6);
    }
  }
  if (params.detail_version !== 3) glow.box(0, h * 0.26, d * 0.5, w * 0.56, h * 0.1, 0.05, c.glow);
  glow.box(w * 0.32, h * 0.26, -d * 0.49, w * 0.16, h * 0.09, 0.05, c.trim);
  glow.box(-w * 0.32, h * 0.26, -d * 0.49, w * 0.16, h * 0.09, 0.05, c.trim);
}

function buildNeonSign(solid: Builder, glow: Builder, params: Params, w: number, h: number, d: number, c: Record<string, THREE.Color>): void {
  for (const sx of [-1, 1]) {
    solid.box(sx * w * 0.34, 0, 0, 0.14, h * 0.9, 0.14, c.body);
  }
  solid.box(0, h * 0.32, 0, w, h * 0.5, d * 0.32, c.trim);
  const bars = Math.max(2, num(params, "bars", 3));
  for (let i = 0; i < bars; i++) {
    const y = h * (0.38 + (i * 0.13));
    glow.box(0, y, d * 0.18, w * 0.82, 0.1, 0.05, c.glow);
  }
  glow.box(0, h * 0.82, 0, w * 1.04, 0.08, d * 0.4, c.glow);
  solid.box(0, h * 0.8, 0, w * 1.04, 0.12, d * 0.4, c.trim);
}

function buildBillboard(solid: Builder, glow: Builder, params: Params, w: number, h: number, d: number, c: Record<string, THREE.Color>): void {
  for (const sx of [-1, 1]) {
    solid.cylinder(sx * w * 0.32, 0, 0, 0.2, 0.14, h * 0.78, c.body, 6);
  }
  solid.box(0, h * 0.32, 0, w, h * 0.5, d * 0.22, c.glass);
  solid.box(0, h * 0.32, d * 0.12, w * 1.04, 0.12, 0.1, c.trim);
  solid.box(0, h * 0.78, 0.06, w * 1.04, 0.1, 0.16, c.trim);
  glow.quad([-w * 0.42, h * 0.36, d * 0.14], [w * 0.42, h * 0.36, d * 0.14], [w * 0.42, h * 0.68, d * 0.14], [-w * 0.42, h * 0.68, d * 0.14], c.glow);
  glow.box(0, h * 0.8, 0.12, w * 1.02, 0.06, 0.06, c.glow);
  if (flag(params, "catwalk")) {
    solid.box(0, h * 0.34, d * 0.34, w * 0.9, 0.08, 0.5, c.trim);
    for (let i = -2; i <= 2; i++) {
      solid.box(i * w * 0.18, h * 0.34, d * 0.55, 0.05, 0.7, 0.05, c.trim);
    }
  }
}

function buildBench(solid: Builder, params: Params, w: number, h: number, d: number, c: Record<string, THREE.Color>): void {
  const slats = Math.max(3, num(params, "slats", 4));
  for (let i = 0; i < slats; i++) {
    solid.box(0, h * (0.38 + i * 0.055), -d * 0.3 + (i * d * 0.17), w, 0.07, d * 0.13, c.trim);
  }
  solid.box(0, h * 0.55, -d * 0.48, w, h * 0.34, 0.08, shade(c.trim, 0.9));
  for (const sx of [-1, 1]) {
    solid.box(sx * w * 0.42, 0, 0, 0.12, h * 0.48, d * 0.86, c.body);
    solid.box(sx * w * 0.42, h * 0.5, -d * 0.44, 0.1, h * 0.4, 0.1, c.body);
  }
}

function buildPlanter(solid: Builder, glow: Builder, params: Params, w: number, h: number, d: number, c: Record<string, THREE.Color>): void {
  solid.box(0, 0, 0, w, h * 0.42, d, c.body);
  solid.box(0, h * 0.38, 0, w * 1.06, 0.12, d * 1.06, c.trim);
  for (let i = 0; i < 3; i++) {
    const angle = (TAU * i) / 3;
    solid.sphere(Math.cos(angle) * w * 0.18, h * 0.62, Math.sin(angle) * d * 0.18, w * 0.28, h * 0.32, d * 0.28, i % 2 ? c.trim : shade(c.trim, 0.82), 7, 4);
  }
  const flowers = Math.max(3, num(params, "flowers", 5));
  for (let i = 0; i < flowers; i++) {
    const angle = (TAU * i) / flowers;
    glow.sphere(Math.cos(angle) * w * 0.24, h * 0.82, Math.sin(angle) * d * 0.24, 0.08, 0.08, 0.08, c.glow, 5, 3);
  }
}

function buildCrate(solid: Builder, params: Params, w: number, h: number, d: number, c: Record<string, THREE.Color>): void {
  solid.box(0, 0, 0, w, h, d, c.body);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      solid.box(sx * w * 0.46, 0, sz * d * 0.46, 0.08, h, 0.08, c.trim);
    }
  }
  solid.box(0, h * 0.47, d * 0.5, w * 0.96, 0.08, 0.06, c.trim);
  solid.box(0, h * 0.47, -d * 0.5, w * 0.96, 0.08, 0.06, c.trim);
  if (flag(params, "braces")) {
    solid.beam([-w * 0.44, h * 0.1, d * 0.5], [w * 0.44, h * 0.9, d * 0.5], 0.035, c.trim, 3);
    solid.beam([w * 0.44, h * 0.1, -d * 0.5], [-w * 0.44, h * 0.9, -d * 0.5], 0.035, c.trim, 3);
  }
}

function buildVending(solid: Builder, glow: Builder, params: Params, w: number, h: number, d: number, c: Record<string, THREE.Color>): void {
  solid.box(0, 0, 0, w, h, d, c.body);
  solid.box(0, h * 0.18, d * 0.5, w * 0.82, h * 0.62, 0.05, c.glass);
  const rows = Math.max(2, num(params, "rows", 3));
  for (let row = 0; row < rows; row++) {
    glow.box(0, h * (0.24 + row * 0.18), d * 0.53, w * 0.72, 0.06, 0.04, c.glow);
  }
  solid.box(w * 0.34, h * 0.55, d * 0.53, w * 0.14, h * 0.24, 0.04, c.trim);
  solid.box(0, 0, 0, w * 1.02, 0.1, d * 1.02, c.trim);
  glow.box(0, h * 0.06, d * 0.52, w * 0.26, 0.05, 0.03, c.glow);
}

function buildDumpster(solid: Builder, params: Params, w: number, h: number, d: number, c: Record<string, THREE.Color>): void {
  solid.box(0, 0, 0, w, h * 0.78, d, c.body);
  solid.box(0, h * 0.78, 0, w * 1.02, h * 0.12, d * 1.02, c.trim);
  solid.box(0, h * 0.9, -d * 0.06, w * 0.96, 0.1, d * 0.9, c.body);
  for (const sx of [-1, 1]) {
    solid.cylinder(sx * w * 0.3, 0, d * 0.36, h * 0.09, h * 0.09, 0.1, c.glass, 6);
    solid.box(sx * w * 0.5, h * 0.5, 0, 0.06, 0.12, d * 0.5, c.trim);
  }
  for (let i = 0; i < num(params, "wheels", 2); i++) {
    solid.cylinder((i ? 1 : -1) * w * 0.3, 0.02, -d * 0.34, h * 0.08, h * 0.08, 0.08, c.glass, 6);
  }
}

function buildAntenna(solid: Builder, glow: Builder, params: Params, w: number, h: number, d: number, c: Record<string, THREE.Color>): void {
  solid.box(0, 0, 0, w * 0.8, h * 0.06, d * 0.8, c.trim);
  solid.cylinder(0, h * 0.05, 0, w * 0.1, w * 0.04, h * 0.9, c.body, 6);
  const crossbars = Math.max(2, num(params, "crossbars", 3));
  for (let i = 0; i < crossbars; i++) {
    const y = h * (0.35 + (i * 0.17));
    solid.box(0, y, 0, w * 0.8, 0.06, 0.06, c.trim);
    solid.box(-w * 0.22, y, 0, 0.06, 0.4, 0.06, c.trim);
    solid.box(w * 0.22, y, 0, 0.06, 0.4, 0.06, c.trim);
  }
  solid.cone(w * 0.16, h * 0.6, 0, w * 0.18, h * 0.12, c.trim, 7);
  solid.cylinder(w * 0.16, h * 0.55, 0, 0.05, 0.05, h * 0.1, c.trim, 4);
  glow.sphere(0, h * 0.97, 0, 0.16, 0.16, 0.16, c.glow, 6, 3);
}

function buildFence(solid: Builder, params: Params, w: number, h: number, d: number, c: Record<string, THREE.Color>): void {
  const pickets = Math.max(2, Math.trunc(num(params, "pickets", 8)));
  const posts = Math.max(1, Math.floor(w / 2.4 + 0.5));
  for (let i = 0; i <= posts; i++) solid.box((i / posts - 0.5) * (w - 0.12), 0, 0, 0.12, h, 0.12, shade(c.body, 0.86));
  for (const level of [0.34, 0.72]) solid.box(0, h * level, -d * 0.2, w, 0.07, 0.04, shade(c.body, 0.92));
  for (let i = 0; i < pickets; i++) solid.box(((i + 0.5) / pickets - 0.5) * w, h * 0.1, d * 0.2, 0.09, h * 0.82, 0.03, c.body);
}

function addStreetDetails(solid: Builder, glow: Builder, archetype: string, w: number, h: number, d: number, c: Record<string, THREE.Color>): void {
  const dark = shade(c.body, 0.65);
  if (archetype === "vehicle") {
    for (const sign of [-1, 1]) {
      solid.box(sign * w * 0.36, h * 0.25, d * 0.49, w * 0.23, h * 0.17, 0.08, dark);
      glow.box(sign * w * 0.36, h * 0.28, d * 0.5 + 0.04, w * 0.17, h * 0.1, 0.04, shade(c.glow, 0.75));
      solid.box(sign * w * 0.51, h * 0.56, d * 0.16, w * 0.13, h * 0.12, d * 0.07, c.body);
      solid.box(sign * w * 0.505, h * 0.4, -d * 0.12, 0.035, h * 0.035, d * 0.1, c.trim);
    }
    solid.box(0, h * 0.2, d * 0.505, w * 0.44, h * 0.17, 0.07, dark);
    for (let i = 0; i < 3; i++) solid.box(0, h * (0.22 + i * 0.045), d * 0.52, w * 0.37, 0.018, 0.035, c.trim);
  } else if (archetype === "streetlight" || archetype === "antenna") {
    solid.cylinder(0, h * 0.045, 0, w * 0.36, w * 0.36, h * 0.025, dark, 8);
    for (const sign of [-1, 1]) solid.cylinder(sign * w * 0.24, h * 0.05, 0, w * 0.06, w * 0.06, h * 0.018, c.trim, 6);
  } else if (archetype === "bench") {
    for (const sign of [-1, 1]) {
      solid.box(sign * w * 0.42, h * 0.67, 0, 0.08, 0.07, d * 0.78, dark);
      solid.box(sign * w * 0.42, h * 0.43, d * 0.31, 0.07, h * 0.25, 0.07, dark);
    }
  } else if (archetype === "crate" || archetype === "dumpster") {
    for (const sign of [-1, 1]) {
      solid.box(sign * w * 0.28, h * 0.08, d * 0.505, w * 0.045, h * 0.65, 0.04, dark);
      solid.box(sign * w * 0.28, h * 0.08, -d * 0.505, w * 0.045, h * 0.65, 0.04, dark);
    }
  } else if (archetype === "vending_machine") {
    solid.box(0, h * 0.82, d * 0.51, w * 0.88, h * 0.045, 0.06, c.trim);
    solid.box(w * 0.34, h * 0.43, d * 0.55, w * 0.08, h * 0.06, 0.05, dark);
    solid.box(0, h * 0.045, d * 0.55, w * 0.3, h * 0.035, 0.04, dark);
  } else if (archetype === "billboard" || archetype === "neon_sign") {
    for (const sign of [-1, 1]) {
      solid.box(sign * w * 0.48, h * 0.33, d * 0.15, w * 0.025, h * 0.46, 0.06, c.trim);
    }
  } else if (archetype === "planter") {
    for (const sign of [-1, 1]) {
      solid.box(0, h * 0.1, sign * d * 0.5, w * 0.9, h * 0.035, 0.04, dark);
    }
  }
}

export function buildAssetGeometry(object: SceneObject): BuiltAsset {
  const asset = resolveAsset(object);
  const [w, h, d] = object.size;
  const materials = asset.materials;
  const colors: Record<string, THREE.Color> = {
    body: new THREE.Color(materials.body),
    trim: new THREE.Color(materials.trim),
    glass: new THREE.Color(materials.glass),
    glow: new THREE.Color(materials.glow),
    foliage: new THREE.Color(materials.trim),
  };
  const solid = new Builder();
  const glow = new Builder();
  const params = asset.params ?? {};
  const archetype = asset.archetype;

  if (["grass_tuft", "moss_patch", "shrub"].includes(archetype)) {
    buildGroundFoliage(solid, params, colors, w, h, d, archetype);
  } else if (archetype === "imported_mesh" && asset.custom_mesh) {
    const vertices = asset.custom_mesh.vertices.map(([x, y, z]): Vec3 => [x * w, y * h, z * d]);
    for (const [a, b, c] of asset.custom_mesh.faces) solid.tri(vertices[a], vertices[b], vertices[c], colors.body);
  }
  else if (archetype === "tower_setback") (params.detail_version === 2 ? buildTowerSetback : buildLegacyTowerSetback)(solid, glow, params, w, h, d, colors);
  else if (archetype === "tower_glass") (params.detail_version === 2 ? buildTowerGlass : buildLegacyTowerGlass)(solid, glow, params, w, h, d, colors);
  else if (archetype === "slab_residential") (params.detail_version === 3 ? buildSlabResidentialV3 : buildSlabResidential)(solid, glow, params, w, h, d, colors);
  else if (archetype === "parametric_building") (params.detail_version === 2 || params.detail_version === 3 ? buildParametricBuilding : buildLegacyParametricBuilding)(solid, glow, params, w, h, d, colors);
  else if (archetype === "hall_industrial") buildHallIndustrial(solid, glow, params, w, h, d, colors);
  else if (archetype === "pavilion") buildPavilion(solid, glow, params, w, h, d, colors);
  else if (archetype === "pine_tree") buildPine(solid, params, w, h, colors);
  else if (BROAD_LEAVED.has(archetype)) buildBroadleaf(solid, params, w, h, colors);
  else if (archetype === "palm_tree") buildPalm(solid, params, w, h, colors);
  else if (archetype === "dead_tree") buildDeadTree(solid, params, w, h, colors);
  else if (archetype === "streetlight") buildStreetlight(solid, glow, params, w, h, colors);
  else if (archetype === "vehicle") buildVehicle(solid, glow, params, w, h, d, colors);
  else if (archetype === "neon_sign") buildNeonSign(solid, glow, params, w, h, d, colors);
  else if (archetype === "billboard") buildBillboard(solid, glow, params, w, h, d, colors);
  else if (archetype === "bench") buildBench(solid, params, w, h, d, colors);
  else if (archetype === "planter") buildPlanter(solid, glow, params, w, h, d, colors);
  else if (archetype === "crate") buildCrate(solid, params, w, h, d, colors);
  else if (archetype === "vending_machine") buildVending(solid, glow, params, w, h, d, colors);
  else if (archetype === "dumpster") buildDumpster(solid, params, w, h, d, colors);
  else if (archetype === "antenna") buildAntenna(solid, glow, params, w, h, d, colors);
  else if (archetype === "fence") buildFence(solid, params, w, h, d, colors);
  else solid.box(0, 0, 0, w, h, d, colors.body);

  if (asset.group === "prop" && params.detail_version === 3) addStreetDetails(solid, glow, archetype, w, h, d, colors);

  const bucket: BuiltAsset["bucket"] =
    asset.group === "vegetation" ? "foliage" : asset.archetype === "vehicle" || asset.archetype === "antenna" ? "metal" : asset.group === "prop" ? "wood" : "structure";
  return {
    bucket,
    solid: toGeometry(solid),
    glow: toGeometry(glow),
    triangles: solid.triangles + glow.triangles,
  };
}


function buildLegacyTowerSetback(solid: Builder, glow: Builder, params: Params, w: number, h: number, d: number, c: Record<string, THREE.Color>): void {
  const tiers = Math.max(2, Math.min(3, num(params, "tiers", 3)));
  const floors = Math.max(2, num(params, "floors", 12));
  const total = h * 0.9;
  const fractions = tiers === 3 ? [0.52, 0.3, 0.18] : [0.64, 0.36];
  let base = 0;
  for (let tier = 0; tier < tiers; tier++) {
    const fraction = fractions[tier];
    const tierH = total * fraction;
    const tw = w * (1 - tier * 0.12);
    const td = d * (1 - tier * 0.12);
    solid.box(0, base, 0, tw, tierH, td, tier % 2 ? shade(c.body, 0.9) : c.body);
    const floorsInTier = Math.max(1, Math.round(floors * fraction));
    const step = tierH / Math.max(1, floorsInTier);
    for (let floor = 1; floor < floorsInTier; floor++) {
      const y = base + floor * step;
      const band = Math.max(0.22, Math.min(step * 0.34, 1.1));
      const windowColour = floor % 3 === 0 ? c.trim : c.glow;
      // four glazed window bands
      glow.quad([-tw * 0.43, y, td / 2 + 0.03], [tw * 0.43, y, td / 2 + 0.03], [tw * 0.43, y + band, td / 2 + 0.03], [-tw * 0.43, y + band, td / 2 + 0.03], windowColour);
      glow.quad([tw * 0.43, y, -td / 2 - 0.03], [-tw * 0.43, y, -td / 2 - 0.03], [-tw * 0.43, y + band, -td / 2 - 0.03], [tw * 0.43, y + band, -td / 2 - 0.03], windowColour);
      glow.quad([tw / 2 + 0.03, y, -td * 0.41], [tw / 2 + 0.03, y, td * 0.41], [tw / 2 + 0.03, y + band, td * 0.41], [tw / 2 + 0.03, y + band, -td * 0.41], windowColour);
      glow.quad([-tw / 2 - 0.03, y, td * 0.41], [-tw / 2 - 0.03, y, -td * 0.41], [-tw / 2 - 0.03, y + band, -td * 0.41], [-tw / 2 - 0.03, y + band, td * 0.41], windowColour);
    }
    // vertical mullions sit in front of the glass and break the horizontal bands
    for (const offset of [-0.3, 0, 0.3]) {
      solid.box(offset * tw, base, td / 2 + 0.06, 0.12, tierH, 0.1, c.trim);
      solid.box(offset * tw, base, -td / 2 - 0.06, 0.12, tierH, 0.1, c.trim);
      solid.box(tw / 2 + 0.06, base, offset * td, 0.1, tierH, 0.12, c.trim);
      solid.box(-tw / 2 - 0.06, base, offset * td, 0.1, tierH, 0.12, c.trim);
    }
    // lit lobby band at street level
    glow.quad([-tw * 0.4, 0.45, td / 2 + 0.04], [tw * 0.4, 0.45, td / 2 + 0.04], [tw * 0.4, 1.5, td / 2 + 0.04], [-tw * 0.4, 1.5, td / 2 + 0.04], c.glow);
    glow.quad([tw * 0.4, 0.45, -td / 2 - 0.04], [-tw * 0.4, 0.45, -td / 2 - 0.04], [-tw * 0.4, 1.5, -td / 2 - 0.04], [tw * 0.4, 1.5, -td / 2 - 0.04], c.glow);
    // corner fins
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        solid.box(sx * (tw / 2 - 0.18), base, sz * (td / 2 - 0.18), 0.3, tierH, 0.3, c.trim);
      }
    }
    // floor shadow line
    solid.box(0, base, 0, tw * 1.01, 0.18, td * 1.01, c.trim);
    base += tierH;
  }
  const crown = text(params, "crown", "spire");
  if (crown === "spire") {
    solid.cone(0, base, 0, w * 0.16, h * 0.16, c.trim, 6);
    glow.cone(0, base + h * 0.12, 0, w * 0.045, h * 0.06, c.glow, 5);
  } else if (crown === "ring") {
    solid.cylinder(0, base, 0, w * 0.16, w * 0.16, 0.55, c.trim, 12);
    glow.cylinder(0, base + 0.55, 0, w * 0.17, w * 0.17, 0.12, c.glow, 12);
  } else if (crown === "antenna") {
    solid.cylinder(0, base, 0, 0.16, 0.06, h * 0.16, c.trim, 5);
    glow.sphere(0, base + h * 0.17, 0, 0.3, 0.3, 0.3, c.glow, 6, 3);
  }
  solid.box(w * 0.12, base, -d * 0.1, w * 0.2, 1.4, d * 0.2, c.trim);
  // entrance canopy, columns and door
  solid.box(0, 2.6, d / 2 + 1.15, w * 0.44, 0.24, 2.5, c.trim);
  for (const sx of [-1, 1]) {
    solid.cylinder(sx * w * 0.18, 0.2, d / 2 + 2.0, 0.12, 0.12, 2.45, c.trim, 5);
  }
  glow.quad([-w * 0.13, 0.4, d / 2 + 0.06], [w * 0.13, 0.4, d / 2 + 0.06], [w * 0.13, 2.35, d / 2 + 0.06], [-w * 0.13, 2.35, d / 2 + 0.06], c.glow);
}


function buildLegacyTowerGlass(solid: Builder, glow: Builder, params: Params, w: number, h: number, d: number, c: Record<string, THREE.Color>): void {
  const floors = Math.max(3, num(params, "floors", 12));
  const podiumH = Math.min(4.5, h * 0.12);
  const bodyW = w * 0.86;
  const bodyD = d * 0.86;
  const towerH = h - podiumH - h * 0.05;
  const top = podiumH + towerH;
  solid.box(0, 0, 0, w * 1.14, podiumH, d * 1.14, c.body);
  solid.box(0, podiumH, 0, bodyW, towerH, bodyD, c.body);

  // Three vertical glass strips on each face read as a curtain wall from a distance.
  const columns = [-0.3, 0, 0.3];
  const stripW = bodyW * 0.08;
  const stripD = bodyD * 0.08;
  const bottom = podiumH + 1.4;
  const topEdge = top - 1.2;
  for (let i = 0; i < columns.length; i++) {
    const colour = i === 1 ? c.trim : c.glass;
    const x = columns[i] * bodyW;
    const z = columns[i] * bodyD;
    glow.quad([x - stripW / 2, bottom, bodyD / 2 + 0.03], [x + stripW / 2, bottom, bodyD / 2 + 0.03], [x + stripW / 2, topEdge, bodyD / 2 + 0.03], [x - stripW / 2, topEdge, bodyD / 2 + 0.03], colour);
    glow.quad([x + stripW / 2, bottom, -bodyD / 2 - 0.03], [x - stripW / 2, bottom, -bodyD / 2 - 0.03], [x - stripW / 2, topEdge, -bodyD / 2 - 0.03], [x + stripW / 2, topEdge, -bodyD / 2 - 0.03], colour);
    glow.quad([bodyW / 2 + 0.03, bottom, z + stripD / 2], [bodyW / 2 + 0.03, bottom, z - stripD / 2], [bodyW / 2 + 0.03, topEdge, z - stripD / 2], [bodyW / 2 + 0.03, topEdge, z + stripD / 2], colour);
    glow.quad([-bodyW / 2 - 0.03, bottom, z - stripD / 2], [-bodyW / 2 - 0.03, bottom, z + stripD / 2], [-bodyW / 2 - 0.03, topEdge, z + stripD / 2], [-bodyW / 2 - 0.03, topEdge, z - stripD / 2], colour);
  }

  // Thin floor lines every three floors keep the vertical rhythm readable.
  for (let floor = 3; floor < floors; floor += 3) {
    const y = podiumH + (towerH * floor) / floors;
    solid.box(0, y, 0, bodyW * 1.02, 0.14, bodyD * 1.02, c.trim);
  }
  // A lit floor band every six floors gives the tower a human scale at night.
  for (let floor = 6; floor < floors; floor += 6) {
    const y = podiumH + (towerH * floor) / floors;
    const band = Math.min(0.8, towerH / floors * 0.5);
    glow.quad([-bodyW * 0.4, y, bodyD / 2 + 0.04], [bodyW * 0.4, y, bodyD / 2 + 0.04], [bodyW * 0.4, y + band, bodyD / 2 + 0.04], [-bodyW * 0.4, y + band, bodyD / 2 + 0.04], c.glow);
    glow.quad([bodyW * 0.4, y, -bodyD / 2 - 0.04], [-bodyW * 0.4, y, -bodyD / 2 - 0.04], [-bodyW * 0.4, y + band, -bodyD / 2 - 0.04], [bodyW * 0.4, y + band, -bodyD / 2 - 0.04], c.glow);
    glow.quad([bodyW / 2 + 0.04, y, -bodyD * 0.4], [bodyW / 2 + 0.04, y, bodyD * 0.4], [bodyW / 2 + 0.04, y + band, bodyD * 0.4], [bodyW / 2 + 0.04, y + band, -bodyD * 0.4], c.glow);
    glow.quad([-bodyW / 2 - 0.04, y, bodyD * 0.4], [-bodyW / 2 - 0.04, y, -bodyD * 0.4], [-bodyW / 2 - 0.04, y + band, -bodyD * 0.4], [-bodyW / 2 - 0.04, y + band, bodyD * 0.4], c.glow);
  }

  // Corner fins and a narrower crown give the box a designed silhouette.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      solid.box(sx * (bodyW / 2 - 0.12), podiumH, sz * (bodyD / 2 - 0.12), 0.26, towerH, 0.26, c.trim);
    }
  }
  const crownH = towerH * 0.14;
  solid.box(0, top - crownH, 0, bodyW * 0.72, crownH, bodyD * 0.72, shade(c.body, 0.92));
  for (const sx of [-1, 1]) {
    glow.box(sx * bodyW * 0.36, top - 0.35, 0, 0.16, 0.16, bodyD * 0.72, c.glow);
    glow.box(0, top - 0.35, sx * bodyD * 0.36, bodyW * 0.72, 0.16, 0.16, c.glow);
  }
  solid.box(0, h - h * 0.025, 0, bodyW * 0.74, h * 0.025, bodyD * 0.74, c.trim);
  const crown = text(params, "crown", "ring");
  if (crown === "spire") {
    solid.cylinder(0, h, 0, 0.16, 0.05, h * 0.12, c.trim, 5);
    glow.sphere(0, h + h * 0.12, 0, 0.24, 0.24, 0.24, c.glow, 6, 3);
  } else {
    solid.cylinder(0, h, 0, 0.08, 0.03, h * 0.08, c.trim, 4);
    glow.sphere(0, h + h * 0.08, 0, 0.18, 0.18, 0.18, c.glow, 5, 3);
  }

  // Lit lobby and entrance canopy at street level.
  glow.quad([-bodyW * 0.4, 0.45, bodyD / 2 + 0.04], [bodyW * 0.4, 0.45, bodyD / 2 + 0.04], [bodyW * 0.4, 1.6, bodyD / 2 + 0.04], [-bodyW * 0.4, 1.6, bodyD / 2 + 0.04], c.glow);
  glow.quad([bodyW * 0.4, 0.45, -bodyD / 2 - 0.04], [-bodyW * 0.4, 0.45, -bodyD / 2 - 0.04], [-bodyW * 0.4, 1.6, -bodyD / 2 - 0.04], [bodyW * 0.4, 1.6, -bodyD / 2 - 0.04], c.glow);
  solid.box(0, 2.8, bodyD / 2 + 1.2, w * 0.42, 0.22, 2.4, c.trim);
  for (const sx of [-1, 1]) {
    solid.cylinder(sx * w * 0.17, 0.2, bodyD / 2 + 2.1, 0.12, 0.12, 2.6, c.trim, 5);
  }
  glow.quad([-w * 0.12, 0.4, bodyD / 2 + 0.06], [w * 0.12, 0.4, bodyD / 2 + 0.06], [w * 0.12, 2.4, bodyD / 2 + 0.06], [-w * 0.12, 2.4, bodyD / 2 + 0.06], c.glow);
  solid.box(0, 0, 0, w * 1.2, 0.35, d * 1.2, c.trim);
}


function buildLegacyParametricBuilding(solid: Builder, glow: Builder, params: Params, w: number, h: number, d: number, c: Record<string, THREE.Color>): void {
  const style = text(params, "style", "modern");
  const wallMaterial = text(params, "wall_material", "concrete");
  const roof = text(params, "roof", "flat");
  const floors = Math.max(1, Math.min(80, Math.trunc(num(params, "floors", Math.max(1, Math.round(h / 3))))));
  const columns = Math.max(1, Math.min(16, Math.trunc(num(params, "window_columns", Math.max(1, Math.round(w / 4))))));
  const rows = Math.max(1, Math.min(16, Math.trunc(num(params, "window_rows", floors))));
  const hasDoor = flag(params, "door");
  const bodyH = h * 0.84;
  const roofH = h * 0.12;
  const { body, trim, glass, glow: glowC } = c;
  solid.box(0, 0, 0, w, bodyH, d, body);

  if (["concrete", "brick", "metal"].includes(wallMaterial)) {
    const bands = Math.max(1, Math.min(floors, 12));
    for (let index = 1; index <= bands; index++) {
      const y = (bodyH * index) / (bands + 1);
      const bandColor = wallMaterial === "concrete" ? shade(body, 0.84) : trim;
      solid.box(0, y, d / 2 + 0.012, w * 0.98, 0.035, 0.025, bandColor);
      solid.box(0, y, -d / 2 - 0.012, w * 0.98, 0.035, 0.025, bandColor);
    }
  } else if (wallMaterial === "timber") {
    const battens = Math.max(3, Math.min(columns * 2 + 1, 17));
    for (let index = 0; index < battens; index++) {
      const x = -w * 0.46 + (w * 0.92 * index) / Math.max(1, battens - 1);
      solid.box(x, 0, d / 2 + 0.015, 0.045, bodyH, 0.03, trim);
      solid.box(x, 0, -d / 2 - 0.015, 0.045, bodyH, 0.03, trim);
    }
  }

  const frontZ = d / 2 + 0.035;
  const backZ = -d / 2 - 0.035;
  const sideX = w / 2 + 0.035;
  const leftX = -w / 2 - 0.035;
  const windowWidth = (w * (wallMaterial === "glass" ? 0.74 : 0.68)) / columns;
  const windowHeight = (bodyH * 0.55) / rows;
  const pane = style === "futuristic" ? glow : solid;
  const paneColor = style === "futuristic" ? glowC : glass;
  for (let row = 0; row < rows; row++) {
    const centreY = bodyH * 0.22 + (bodyH * 0.62 * (row + 0.5)) / rows;
    const y0 = centreY - windowHeight / 2;
    const y1 = centreY + windowHeight / 2;
    for (let column = 0; column < columns; column++) {
      const centreX = -w * 0.34 + (w * 0.68 * (column + 0.5)) / columns;
      const x0 = centreX - windowWidth / 2;
      const x1 = centreX + windowWidth / 2;
      if (hasDoor && row === 0 && Math.abs(centreX) < w * (style === "industrial" ? 0.16 : 0.1)) continue;
      pane.quad([x0, y0, frontZ], [x1, y0, frontZ], [x1, y1, frontZ], [x0, y1, frontZ], paneColor);
      pane.quad([x1, y0, backZ], [x0, y0, backZ], [x0, y1, backZ], [x1, y1, backZ], paneColor);
      const sideWidth = (d * (wallMaterial === "glass" ? 0.74 : 0.62)) / columns;
      const centreZ = -d * 0.31 + (d * 0.62 * (column + 0.5)) / columns;
      const z0 = centreZ - sideWidth / 2;
      const z1 = centreZ + sideWidth / 2;
      pane.quad([sideX, y0, z1], [sideX, y0, z0], [sideX, y1, z0], [sideX, y1, z1], paneColor);
      pane.quad([leftX, y0, z0], [leftX, y0, z1], [leftX, y1, z1], [leftX, y1, z0], paneColor);
      if (style === "classic") solid.box(centreX, y1, d / 2 + 0.02, windowWidth * 1.14, 0.06, 0.035, trim);
    }
  }

  if (wallMaterial === "brick") {
    const columnsOfJoints = Math.max(1, Math.min(columns * 2, 16));
    const rowsOfJoints = Math.max(1, Math.min(floors * 2, 20));
    for (let column = 0; column < columnsOfJoints; column++) {
      const x = -w * 0.46 + (w * 0.92 * (column + 0.5)) / columnsOfJoints;
      for (let row = 0; row < rowsOfJoints; row++) {
        const y = (bodyH * (row + 0.5)) / rowsOfJoints;
        if ((row + column) % 2 === 0) solid.box(x, y, d / 2 + 0.016, w * 0.018, 0.025, 0.025, trim);
      }
    }
  }

  if (hasDoor) {
    const doorWidth = w * (style === "industrial" ? 0.42 : 0.2);
    const doorHeight = Math.min(bodyH * 0.58, h * (style === "industrial" ? 0.52 : 0.28));
    solid.box(0, 0, d / 2 + 0.045, doorWidth, doorHeight, 0.08, trim);
    solid.box(0, 0.06, d / 2 + 0.09, doorWidth * 0.78, Math.max(0.1, doorHeight - 0.06), 0.03, body);
    if (style === "futuristic") {
      glow.quad([-doorWidth * 0.39, 0.1, d / 2 + 0.11], [doorWidth * 0.39, 0.1, d / 2 + 0.11], [doorWidth * 0.39, doorHeight, d / 2 + 0.11], [-doorWidth * 0.39, doorHeight, d / 2 + 0.11], glowC);
    }
  }

  if (roof === "gable") {
    solid.gable(0, bodyH, 0, w, d, roofH, trim);
  } else if (roof === "hip") {
    const x0 = -w / 2;
    const x1 = w / 2;
    const z0 = -d / 2;
    const z1 = d / 2;
    const ridge: Vec3 = [0, bodyH + roofH, 0];
    const corners: Vec3[] = [[x0, bodyH, z0], [x1, bodyH, z0], [x1, bodyH, z1], [x0, bodyH, z1]];
    for (let index = 0; index < corners.length; index++) solid.tri(corners[index], corners[(index + 1) % 4], ridge, trim);
  } else if (roof === "shed") {
    solid.quad([-w / 2, bodyH, -d / 2], [w / 2, bodyH, -d / 2], [w / 2, bodyH + roofH, d / 2], [-w / 2, bodyH + roofH, d / 2], trim);
  } else {
    solid.box(0, bodyH, 0, w, Math.max(0.08, h * 0.035), d, trim);
  }

  if (style === "futuristic") {
    const finWidth = Math.max(0.06, Math.min(w * 0.025, 0.35));
    for (const x of [-w * 0.46, w * 0.46]) glow.box(x, 0, d / 2 + 0.018, finWidth, bodyH, 0.035, glowC);
  }
}
