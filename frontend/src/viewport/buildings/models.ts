import * as THREE from "three";
import type { SceneObject } from "../../types";
import { canvasOf } from "../picture";
import { projectGeometry } from "../pbr";
import type { SurfaceTextures } from "../surfaceTextures";
import { raise, splitWalls } from "./buildings";
import { Shape } from "./shape";
import { WALL_METRES, WALLS, type Wall } from "./wallSurfaces";

/** One tile of a wall in colour, shaded in its joints as the studio shows it. */
export function wallPicture(renderer: THREE.WebGLRenderer, { colour, shape }: SurfaceTextures, layer: number, side = 512): HTMLCanvasElement {
  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, uniforms: { colour: { value: colour }, shape: { value: shape }, layer: { value: layer } },
    vertexShader: "out vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: `
      precision highp sampler2DArray;
      uniform sampler2DArray colour, shape;
      uniform float layer;
      in vec2 at;
      out vec4 result;
      void main() {
        vec3 tone = texture(colour, vec3(at, layer)).rgb * mix(1.0, texture(shape, vec3(at, layer)).a, 0.7);
        result = vec4(pow(clamp(tone, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
      }`,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material), scene = new THREE.Scene();
  quad.frustumCulled = false;
  scene.add(quad);
  const target = new THREE.WebGLRenderTarget(side, side, { depthBuffer: false }), before = renderer.getRenderTarget(), shadows = renderer.shadowMap.needsUpdate;
  renderer.setRenderTarget(target);
  renderer.render(scene, new THREE.Camera());
  const canvas = canvasOf(renderer, target);
  renderer.setRenderTarget(before);
  renderer.shadowMap.needsUpdate = shadows;
  for (const used of [target, material, quad.geometry]) used.dispose();
  return canvas;
}

const NAMES: Record<Wall, string> = {
  plain: "Paint", plaster: "Plaster", brick: "Brick", siding: "Siding", stone: "Stone", concrete: "Concrete",
  tiles: "Roof tiles", slate: "Slate", seam: "Metal sheets", planks: "Planks", gravel: "Gravel",
  enamel: "Enamel", asphalt: "Asphalt", slabs: "Paving slabs",
};
const ROUGH: Partial<Record<Wall, number>> = { plain: 0.6, tiles: 0.8, slate: 0.65, seam: 0.45, enamel: 0.3 };

/** Splits walls by what they are made of, with a colour at each corner and places on that wall's picture. */
function byWall(walls: THREE.BufferGeometry): [Wall, THREE.BufferGeometry][] {
  const { position, normal, uv, paint } = walls.attributes, index = walls.index!, corners = new Map<number, number[]>();
  for (let i = 0; i < index.count; i++) {
    const corner = index.getX(i), layer = paint.getW(corner);
    if (!corners.has(layer)) corners.set(layer, []);
    corners.get(layer)!.push(corner);
  }
  return [...corners].map(([layer, list]) => {
    // Only the corners this wall uses, so no program loads the whole building with each of its walls.
    const places = new Map<number, number>(), order: number[] = [], triangles = list.map((corner) => {
      if (!places.has(corner)) { places.set(corner, order.length); order.push(corner); }
      return places.get(corner)!;
    });
    const part = new THREE.BufferGeometry();
    const copy = (name: string, size: number, value: (corner: number, i: number) => number) =>
      part.setAttribute(name, new THREE.Float32BufferAttribute(order.flatMap((corner) => Array.from({ length: size }, (_, i) => value(corner, i))), size));
    copy("position", 3, (corner, i) => position.getComponent(corner, i));
    copy("normal", 3, (corner, i) => normal.getComponent(corner, i));
    copy("uv", 2, (corner, i) => uv.getComponent(corner, i) / WALL_METRES[layer]);
    copy("color", 3, (corner, i) => paint.getComponent(corner, i));
    part.setIndex(triangles);
    return [WALLS[layer], part];
  });
}

/** Walls, roofs and roads as plain surfaces that any 3D program reads, each made once. */
export class PlainWalls {
  private made = new Map<Wall, THREE.MeshStandardMaterial>();

  constructor(private picture: ((wall: Wall) => HTMLCanvasElement) | null) {}

  get(wall: Wall): THREE.MeshStandardMaterial {
    let material = this.made.get(wall);
    if (!material) {
      let map: THREE.Texture | null = null;
      if (this.picture) {
        map = new THREE.CanvasTexture(this.picture(wall));
        map.wrapS = map.wrapT = THREE.RepeatWrapping;
        map.colorSpace = THREE.SRGBColorSpace;
        map.userData.mimeType = "image/jpeg";
      }
      this.made.set(wall, material = new THREE.MeshStandardMaterial({
        name: NAMES[wall], map, vertexColors: true, roughness: ROUGH[wall] ?? 0.9, metalness: wall === "seam" ? 0.45 : 0,
      }));
    }
    return material;
  }
}

/** Buildings and street things as plain meshes. The rooms behind their windows stay in the studio. */
export class BuildingModels {
  private glass = new THREE.MeshStandardMaterial({ name: "Window", color: "#26313a", roughness: 0.05, metalness: 0.2 });
  private clear = new THREE.MeshStandardMaterial({ name: "Glass", color: "#cfe0dd", roughness: 0.05, transparent: true, opacity: 0.25, side: THREE.DoubleSide });
  private light = new THREE.MeshBasicMaterial({ name: "Glow", vertexColors: true, side: THREE.DoubleSide });

  /** `body` gives the finished model of a street thing that has one. */
  constructor(private surfaces: PlainWalls, private fine = 2, private old = false, private body?: (object: SceneObject) => THREE.Mesh | null) {}

  /** The parts of one object, standing at the middle of the world. `own` goes on its outer walls. */
  parts(object: SceneObject, own?: THREE.Material): THREE.Mesh[] {
    const shape = new Shape(), body = this.body?.(object);
    raise(shape, { ...object, position: [0, 0, 0], rotation_y: 0 }, this.fine, this.old, undefined, Boolean(body));
    const { walls, panes, lights, clear } = shape.build(), parts: THREE.Mesh[] = body ? [body] : [];
    const add = (name: string, geometry: THREE.BufferGeometry | null, material: THREE.Material) => {
      if (!geometry?.index?.count) return;
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = name;
      parts.push(mesh);
    };
    if (walls) {
      let rest = walls;
      if (own && object.material) {
        const [skin, others] = splitWalls(walls);
        projectGeometry(skin, object.size, object.material);
        skin.deleteAttribute("paint");
        add("Walls", skin, own);
        rest = others;
      }
      for (const [wall, geometry] of byWall(rest)) add(NAMES[wall], geometry, this.surfaces.get(wall));
    }
    for (const name of ["pane", "room", "coat"]) panes?.deleteAttribute(name);
    add("Windows", panes, this.glass);
    add("Glass", clear, this.clear);
    add("Glow", lights, this.light);
    return parts;
  }
}
