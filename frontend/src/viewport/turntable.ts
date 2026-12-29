import * as THREE from "three";
import { packScene, trianglesOf } from "./gamePack";
import { Booth } from "./portrait";
import { applyLook, type WorldLook } from "./worldLook";

/** What a game developer asks about a model before using it. */
export interface AssetFacts {
  /** Metres, wide, high and deep. */
  size: [number, number, number];
  /** Triangles at each level of detail, from the finest to the lightest. */
  triangles: number[];
  /** How many pictures its finest level wears, and the longest side of the largest, in pixels. */
  pictures: { count: number; side: number };
  /** Whether it comes with a simple shape to collide with. */
  solid: boolean;
}

export interface AssetView {
  /** How far it is turned and how far the view looks down on it, in radians. */
  turn: number;
  tilt: number;
  /** 1 shows all of it. */
  near: number;
  level: number;
  look: WorldLook;
  /** Shows the shape to collide with around it. */
  solid: boolean;
}

export const FIRST_VIEW: AssetView = { turn: -0.7, tilt: 0.38, near: 1, level: 0, look: "finished", solid: false };
/** Degrees from top to bottom, which `fitDistance` reckons with. */
export const LENS = 24;

/** Stays above the ground, and close enough to read a surface without going inside. */
export const inReach = (view: AssetView): AssetView => ({
  ...view, tilt: THREE.MathUtils.clamp(view.tilt, 0.02, 1.45), near: THREE.MathUtils.clamp(view.near, 0.7, 5),
});

/** From how far away something `around` metres from its middle and `high` metres tall fits, however it is turned. */
export function fitDistance(around: number, high: number, tilt: number, aspect: number): number {
  const tan = Math.tan(THREE.MathUtils.degToRad(LENS / 2)) * 0.94, tall = (high / 2) * Math.cos(tilt) + around * Math.sin(tilt);
  return Math.max(tall / tan, around / (tan * aspect)) + around * Math.cos(tilt);
}

/** The pictures on a model, each counted once. */
function picturesOf(model: THREE.Object3D) {
  const seen = new Set<unknown>();
  let side = 0;
  const materials: THREE.Material[] = [];
  model.traverse((part) => { if (part instanceof THREE.Mesh) materials.push(...[part.material].flat()); });
  for (const material of materials) {
    for (const value of Object.values(material)) {
      if (!(value instanceof THREE.Texture) || !value.image || seen.has(value.source)) continue;
      seen.add(value.source);
      const { width = 0, height = 0 } = value.image as { width?: number; height?: number };
      side = Math.max(side, width, height);
    }
  }
  return { count: seen.size, side };
}

/** One model on a stand, exactly as the pack for game engines holds it. */
export class Turntable {
  readonly facts: AssetFacts;
  private model: THREE.Group;
  private booth: Booth;
  private camera = new THREE.PerspectiveCamera(LENS, 1, 0.05, 5000);
  private levels: THREE.Mesh[];
  private solid: THREE.Object3D[];

  constructor(renderer: THREE.WebGLRenderer, name: string, levels: THREE.Mesh[][], size: [number, number, number], solids?: THREE.BufferGeometry[]) {
    this.model = packScene({ name, levels, solids });
    this.levels = this.model.children.filter((child) => /_LOD\d$/.test(child.name)) as THREE.Mesh[];
    this.solid = this.model.children.filter((child) => child.name.startsWith("UCX_"));
    this.booth = new Booth(renderer, this.model);
    this.facts = { size, triangles: trianglesOf(this.model), pictures: picturesOf(this.levels[0]), solid: this.solid.length > 0 };
  }

  draw(view: AssetView, wide: number, tall: number): HTMLCanvasElement {
    const { box, corners, table } = this.booth, middle = box.getCenter(new THREE.Vector3()), { camera } = this;
    const around = corners.reduce((most, corner) => Math.max(most, Math.hypot(corner.x - middle.x, corner.z - middle.z)), 0.01);
    const away = fitDistance(around, box.max.y - box.min.y, view.tilt, wide / tall) / view.near;
    // It turns around its own middle, so nothing swings out of the picture.
    table.rotation.y = view.turn;
    table.position.set(-middle.x, 0, -middle.z).applyAxisAngle(new THREE.Vector3(0, 1, 0), view.turn);
    camera.aspect = wide / tall;
    camera.near = Math.max(0.01, away / 200);
    camera.updateProjectionMatrix();
    camera.position.set(0, middle.y + Math.sin(view.tilt) * away, Math.cos(view.tilt) * away);
    camera.lookAt(0, middle.y, 0);
    this.levels.forEach((level, i) => { level.visible = i === view.level; });
    for (const part of this.solid) part.visible = view.solid;
    applyLook(this.levels[view.level], view.look);
    return this.booth.take(camera, wide, tall);
  }

  dispose() {
    // Some of these surfaces are the world's own.
    for (const level of this.levels) applyLook(level, "finished");
    this.booth.dispose();
    this.model.traverse((part) => { if (part instanceof THREE.Mesh) part.geometry.dispose(); });
  }
}
