import * as THREE from "three";
import type { SceneObject } from "../../types";
import { canvasOf } from "../picture";
import { projectGeometry } from "../pbr";
import { raise, splitWalls } from "./buildings";
import { Shape } from "./shape";
import { createWallTextures, WALL_METAL, WALL_METRES, WALLS, type Wall } from "./wallSurfaces";

/** What game engines read of a surface: its colour, its bumps, and its shade, roughness and metal in red, green and blue. */
export type WallPictures = Record<"BaseColor" | "Normal" | "ORM", HTMLCanvasElement>;

const LOOKS: Record<keyof WallPictures, string> = {
  // Shaded in its joints as the studio shows it.
  BaseColor: "pow(clamp(texture(colour, vec3(at, 0.0)).rgb * mix(1.0, seen.a, 0.7), 0.0, 1.0), vec3(1.0 / 2.2))",
  Normal: "vec3(seen.xy, 0.5 + 0.5 * sqrt(max(0.05, 1.0 - dot(seen.xy * 2.0 - 1.0, seen.xy * 2.0 - 1.0))))",
  ORM: "vec3(mix(1.0, seen.a, 0.5), seen.b, metal)",
};

/** One tile of a wall in pictures of `side` pixels, drawn for it with all the detail that many pixels can hold. */
export function wallPictures(renderer: THREE.WebGLRenderer, wall: Wall, side: number): WallPictures {
  const { colour, shape, dispose } = createWallTextures(renderer, side, wall);
  const target = new THREE.WebGLRenderTarget(side, side, { depthBuffer: false }), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), scene = new THREE.Scene();
  quad.frustumCulled = false;
  scene.add(quad);
  const before = renderer.getRenderTarget(), shadows = renderer.shadowMap.needsUpdate;
  const picture = (look: string) => {
    const material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, uniforms: { colour: { value: colour }, shape: { value: shape }, metal: { value: WALL_METAL[wall] ?? 0 } },
      vertexShader: "out vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: `
        precision highp sampler2DArray;
        uniform sampler2DArray colour, shape;
        uniform float metal;
        in vec2 at;
        out vec4 result;
        void main() {
          vec4 seen = texture(shape, vec3(at, 0.0));
          result = vec4(${look}, 1.0);
        }`,
    });
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(scene, new THREE.Camera());
    material.dispose();
    return canvasOf(renderer, target);
  };
  const pictures = { BaseColor: picture(LOOKS.BaseColor), Normal: picture(LOOKS.Normal), ORM: picture(LOOKS.ORM) };
  renderer.setRenderTarget(before);
  renderer.shadowMap.needsUpdate = shadows;
  for (const used of [target, quad.geometry, { dispose }]) used.dispose();
  return pictures;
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

  constructor(private pictures: ((wall: Wall) => WallPictures) | null) {}

  get(wall: Wall): THREE.MeshStandardMaterial {
    let material = this.made.get(wall);
    if (!material) {
      const pictures = this.pictures?.(wall), look = (kind: keyof WallPictures) => {
        if (!pictures) return null;
        const map = new THREE.CanvasTexture(pictures[kind]);
        map.name = `T_${wall}_${kind}`;
        map.wrapS = map.wrapT = THREE.RepeatWrapping;
        if (kind === "BaseColor") map.colorSpace = THREE.SRGBColorSpace;
        map.userData.mimeType = "image/jpeg";
        return map;
      };
      const finish = look("ORM");
      this.made.set(wall, material = new THREE.MeshStandardMaterial({
        name: NAMES[wall], map: look("BaseColor"), normalMap: look("Normal"), aoMap: finish, roughnessMap: finish, metalnessMap: finish, vertexColors: true,
        roughness: finish ? 1 : ROUGH[wall] ?? 0.9, metalness: finish ? 1 : WALL_METAL[wall] ?? 0,
      }));
    }
    return material;
  }

  dispose() {
    for (const { map, normalMap, aoMap } of this.made.values()) for (const picture of [map, normalMap, aoMap]) picture?.dispose();
    for (const material of this.made.values()) material.dispose();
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
