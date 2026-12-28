import * as THREE from "three";
import type { Preview, WaterFeature } from "../../types";
import type { Quality } from "../quality";
import { groundHeight } from "../playWorld";
import { SEA_REACH } from "../surroundings";
import { createBed, type Bed } from "./bed";
import { lakeMesh, riverMesh, still } from "./courses";
import { ledOn, type Stream } from "./beyond";
import { createFallMaterial, createMist, fallGeometry } from "./falls";
import type { MirrorUniforms, Shiny } from "../reflections";
import type { WeatherUniforms } from "../terrainSurface";
import { createWaterMaterial, createWaterUniforms, type WaterLook } from "./surface";
import { hasSeaSurface } from "../water";
import { waterGeometry } from "../waterFeatures";
import { wavePicture } from "./waves";

/** How far the water stands over the level the backend gives. */
const LIFT = 0.2;
const NATURAL: Omit<WaterLook, "colour" | "waves" | "running"> = { murk: 0.42, roughness: 0.07, speed: 1, foam: 1 };

/** Every sea, lake, river and waterfall of a world. */
export class Waters extends THREE.Group {
  private uniforms: ReturnType<typeof createWaterUniforms>;
  private items: { dispose: () => void }[] = [];
  private bed: Bed | null = null;
  private bedOf: Preview["terrain"] | null = null;
  private preview: Preview | null = null;
  /** Whether any water was in view when the last frame was drawn. */
  private seen = false;

  constructor(private renderer: THREE.WebGLRenderer, private quality: Quality, mirror: MirrorUniforms, weather?: WeatherUniforms) {
    super();
    this.uniforms = createWaterUniforms(mirror, weather);
  }

  /** The ground under the water moved. */
  refresh() { this.bed?.refresh(); }

  /** Draw a world's water, and what goes on of its rivers past its edge. The old water goes last, so its shaders are still there for the new. */
  fill(preview: Preview, outside: ((x: number, z: number) => number) | null, streams: Stream[] = []) {
    const old = this.items;
    this.items = [];
    this.clear();
    this.preview = preview;
    this.uniforms.wavePicture.value ??= wavePicture(Math.min(8, this.renderer.capabilities.getMaxAnisotropy()));
    if (this.bedOf !== preview.terrain) {
      this.bed?.dispose();
      this.bed = createBed(preview.terrain, outside);
      this.bedOf = preview.terrain;
      this.uniforms.bedNear.value = this.bed.near;
      this.uniforms.bedFar.value = this.bed.far;
      this.uniforms.bedSize.value.set(this.bed.size, this.bed.reach);
    }
    const colour = preview.theme === "coastal" || preview.terrain.preset === "island" ? "#06546b" : preview.lighting.neon ? "#0c2c38" : "#0d4149";
    const ground = (x: number, z: number) => groundHeight(preview.terrain, x, z);
    if (preview.water.visible) {
      if (hasSeaSurface(preview.water)) {
        const sea = new THREE.CircleGeometry(preview.terrain.size_m * SEA_REACH, 96).rotateX(-Math.PI / 2);
        this.show(still(sea), { ...NATURAL, colour, waves: 1, running: false }).position.y = preview.water.level_m + LIFT;
      }
      for (const body of preview.water.bodies ?? []) {
        if (body.kind !== "lake") continue;
        const cell = preview.terrain.size_m / (preview.terrain.resolution - 1);
        this.show(lakeMesh({ ...body, level_m: body.level_m + LIFT }, ground, cell), { ...NATURAL, colour, waves: 0.45, running: false });
      }
    }
    const half = preview.terrain.size_m / 2, past = (x: number, z: number) => Math.max(Math.abs(x), Math.abs(z)) > half, within = (x: number, z: number) => (past(x, z) ? -Infinity : ground(x, z));
    const hidden = (id: string) => preview.hidden_water_ids?.includes(id) || preview.water_features?.some((feature) => feature.id === id);
    for (const river of preview.rivers) {
      if (hidden(river.id) || river.points.length < 2) continue;
      const { points, widths_m } = ledOn(river, streams), led = points.length > river.points.length;
      this.show(riverMesh({ width_m: river.width_m, widths_m, points: points.map(([x, y, z]) => [x, y + LIFT, z]) }, led ? within : ground, 1.3, led), { ...NATURAL, colour, waves: 0.8, running: true }).userData.waterId = river.id;
    }
    for (const feature of preview.water_features ?? []) {
      const { points, widths_m } = ledOn({ id: feature.id, points: feature.points, width_m: feature.width }, feature.kind === "river" ? streams : []);
      if (points.length > feature.points.length) this.addFeature({ ...feature, points }, within, widths_m); else this.addFeature(feature, ground);
    }
    for (const item of old) item.dispose();
  }

  private addFeature(feature: WaterFeature, ground: (x: number, z: number) => number, widths?: number[]) {
    if (feature.kind === "waterfall") return this.addFall(feature, ground);
    const look: WaterLook = { colour: feature.color, murk: 0.12 + feature.opacity ** 3 * 0.9, roughness: feature.roughness * 0.5, speed: feature.speed, foam: feature.foam * 2, waves: 0.5, running: feature.kind !== "surface" };
    let geometry: THREE.BufferGeometry;
    if (feature.kind === "river") geometry = riverMesh({ points: feature.points, width_m: feature.width, widths_m: widths }, ground, 1, Boolean(widths));
    else {
      const { positions, indices } = waterGeometry(feature);
      geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      geometry.setIndex(indices);
      geometry.computeVertexNormals();
      still(geometry);
    }
    this.show(geometry, look).userData.waterId = feature.id;
  }

  private addFall(feature: WaterFeature, ground: (x: number, z: number) => number) {
    const geometry = fallGeometry(feature, ground), material = createFallMaterial(feature, this.uniforms), sheet = new THREE.Mesh(geometry, material), mist = createMist(feature, this.uniforms);
    sheet.receiveShadow = true;
    sheet.renderOrder = 2;
    sheet.userData.waterId = feature.id;
    this.items.push(geometry, material);
    this.add(sheet);
    if (!mist) return;
    this.items.push(mist.geometry, mist.material as THREE.Material);
    this.add(mist);
  }

  private show(geometry: THREE.BufferGeometry, look: WaterLook): THREE.Mesh {
    const material = createWaterMaterial(look, this.uniforms, this.quality.detailedGround), mesh = new THREE.Mesh(geometry, material);
    this.items.push(geometry, material);
    mesh.receiveShadow = true;
    mesh.onBeforeRender = () => { this.seen = true; };
    this.add(mesh);
    return mesh;
  }

  tick(delta: number) { this.uniforms.waterTime.value += delta; }

  /** The water nearest to the viewer, or null while none was in view. */
  shiny({ x, z }: THREE.Vector3): Shiny | null {
    const { preview, seen } = this;
    this.seen = false;
    if (!preview || !seen) return null;
    let best: Shiny | null = null;
    const offer = (level: number, away: number) => { if (away < (best?.away ?? Infinity)) best = { level, away }; };
    if (preview.water.visible) {
      if (hasSeaSurface(preview.water)) offer(preview.water.level_m + LIFT, groundHeight(preview.terrain, x, z) < preview.water.level_m ? 0 : 60);
      for (const body of preview.water.bodies ?? []) if (body.kind === "lake") offer(body.level_m + LIFT, Math.max(0, Math.hypot(x - body.center[0], z - body.center[1]) - body.radius_m));
    }
    const shown = [...preview.rivers.filter(({ id }) => !preview.hidden_water_ids?.includes(id)).map(({ points }) => [points, LIFT] as const), ...(preview.water_features ?? []).filter(({ kind }) => kind !== "waterfall").map(({ points }) => [points, 0] as const)];
    for (const [points, lift] of shown) for (const point of points) offer(point[1] + lift, Math.hypot(x - point[0], z - point[2]));
    return best;
  }

  dispose() {
    for (const item of this.items) item.dispose();
    this.items = [];
    this.clear();
    this.bed?.dispose();
    this.bed = this.bedOf = null;
    this.uniforms.wavePicture.value?.dispose();
    this.uniforms.wavePicture.value = null;
  }
}
