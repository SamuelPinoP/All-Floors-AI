import * as THREE from "three";
import type { Preview, WaterFeature } from "../../types";
import type { Quality } from "../quality";
import { groundHeight } from "../playWorld";
import { SEA_REACH } from "../surroundings";
import { createBed, type Bed } from "./bed";
import { lakeMesh, riverMesh, still } from "./courses";
import { Mirror } from "./mirror";
import { createWaterMaterial, createWaterUniforms, type WaterLook } from "./surface";
import { hasSeaSurface } from "../water";
import { waterGeometry } from "../waterFeatures";
import { wavePicture } from "./waves";

/** How far the water stands over the level the backend gives. */
const LIFT = 0.2;
const NATURAL: Omit<WaterLook, "colour" | "waves" | "running"> = { murk: 0.42, roughness: 0.07, speed: 1, foam: 1 };

/** Every sea, lake, river and waterfall of a world. */
export class Waters extends THREE.Group {
  private uniforms = createWaterUniforms();
  private items: { dispose: () => void }[] = [];
  private bed: Bed | null = null;
  private bedOf: Preview["terrain"] | null = null;
  private mirror: Mirror | null;
  private spray: THREE.Points[] = [];
  private preview: Preview | null = null;
  /** Whether a mirroring water was in view when the last picture was drawn. */
  private seen = false;

  constructor(private renderer: THREE.WebGLRenderer, private quality: Quality) {
    super();
    this.mirror = quality.mirror > 0 ? new Mirror(quality.mirror) : null;
  }

  /** Draw a world's water. The old water goes last, so its shaders are still there for the new. */
  fill(preview: Preview, outside: ((x: number, z: number) => number) | null) {
    const old = this.items;
    this.items = [];
    this.clear();
    this.spray = [];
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
    const hidden = (id: string) => preview.hidden_water_ids?.includes(id) || preview.water_features?.some((feature) => feature.id === id);
    for (const river of preview.rivers) {
      if (hidden(river.id) || river.points.length < 2) continue;
      this.show(riverMesh({ ...river, points: river.points.map(([x, y, z]) => [x, y + LIFT, z]) }, ground), { ...NATURAL, colour, waves: 0.8, running: true }).userData.waterId = river.id;
    }
    for (const feature of preview.water_features ?? []) this.addFeature(feature, ground);
    for (const item of old) item.dispose();
  }

  private addFeature(feature: WaterFeature, ground: (x: number, z: number) => number) {
    const look: WaterLook = { colour: feature.color, murk: 0.12 + feature.opacity ** 3 * 0.9, roughness: feature.roughness * 0.5, speed: feature.speed, foam: feature.foam * 2, waves: 0.5, running: feature.kind !== "surface" };
    let geometry: THREE.BufferGeometry;
    if (feature.kind === "river") geometry = riverMesh({ points: feature.points, width_m: feature.width }, ground, 1);
    else {
      const { positions, indices } = waterGeometry(feature);
      geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      geometry.setIndex(indices);
      geometry.computeVertexNormals();
      still(geometry);
      if (feature.kind === "waterfall") this.pour(geometry, feature);
    }
    const mesh = this.show(geometry, look);
    mesh.userData.waterId = feature.id;
    this.addSpray(feature);
  }

  /** A waterfall's water runs down its own length, all of it white. */
  private pour(geometry: THREE.BufferGeometry, feature: WaterFeature) {
    const course = geometry.getAttribute("course") as THREE.BufferAttribute, rush = geometry.getAttribute("rush") as THREE.BufferAttribute, path = feature.points;
    const along = [0];
    for (let i = 1; i < path.length; i++) along.push(along[i - 1] + Math.hypot(...path[i].map((value, k) => value - path[i - 1][k])));
    for (let i = 0; i < course.count; i++) {
      const at = i % (path.length * 2), step = Math.floor(at / 2), a = path[Math.max(0, step - 1)], b = path[Math.min(path.length - 1, step + 1)], flat = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
      course.setXYZW(i, (at % 2 - 0.5) * feature.width, along[step], (b[0] - a[0]) / flat, (b[2] - a[2]) / flat);
      rush.setX(i, 0.85);
    }
  }

  private show(geometry: THREE.BufferGeometry, look: WaterLook): THREE.Mesh {
    const material = createWaterMaterial(look, this.uniforms, this.quality.detailedGround), mesh = new THREE.Mesh(geometry, material);
    this.items.push(geometry, material);
    mesh.receiveShadow = true;
    mesh.onBeforeRender = () => { this.seen = true; };
    this.add(mesh);
    return mesh;
  }

  private addSpray(feature: WaterFeature) {
    if (feature.kind !== "waterfall") return;
    const base: number[] = [], [x, y, z] = feature.points[feature.points.length - 1];
    for (let i = 0; i < Math.round(feature.splash * 90); i++) {
      const angle = i * 2.399963, r = (i % 13) / 13 * feature.width * 0.5;
      base.push(x + Math.cos(angle) * r, y + (i % 7) * feature.splash * 0.12, z + Math.sin(angle) * r);
    }
    if (!base.length) return;
    const geometry = new THREE.BufferGeometry(), material = new THREE.PointsMaterial({ color: "#d4f5ed", size: 0.24, transparent: true, opacity: 0.65, depthWrite: false });
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(base, 3));
    this.items.push(geometry, material);
    const points = new THREE.Points(geometry, material);
    points.userData.splash = { base: Float32Array.from(base), strength: feature.splash };
    this.spray.push(points);
    this.add(points);
  }

  tick(delta: number) {
    const time = this.uniforms.waterTime.value += delta;
    this.spray.forEach((points, i) => {
      const { base, strength } = points.userData.splash as { base: Float32Array; strength: number }, position = points.geometry.getAttribute("position") as THREE.BufferAttribute;
      (points.material as THREE.PointsMaterial).opacity = 0.55 + Math.sin(time * 2 + i) * 0.15;
      for (let j = 0; j < position.count; j++) position.setY(j, base[j * 3 + 1] + Math.sin((time * 0.8 + j * 0.618) % 1 * Math.PI) * strength * 0.7);
      position.needsUpdate = true;
    });
  }

  /** Draw the land's mirror image for the water nearest to the camera. Nothing is drawn while no water is in view. */
  reflect(scene: THREE.Scene, camera: THREE.PerspectiveCamera, hidden: THREE.Object3D[]) {
    const { mirrorPlane, mirrorPicture, mirrorMatrix } = this.uniforms, level = this.mirror && this.seen ? this.nearestLevel(camera.position) : null;
    this.seen = false;
    if (!this.mirror || level === null || camera.position.y <= level + 0.05) { mirrorPlane.value.y = 0; return; }
    this.mirror.render(this.renderer, scene, camera, level, [this, ...hidden]);
    mirrorPicture.value = this.mirror.target.texture;
    mirrorMatrix.value.copy(this.mirror.matrix);
    mirrorPlane.value.set(level, 1);
    this.seen = false;
  }

  private nearestLevel({ x, z }: THREE.Vector3): number | null {
    const { preview } = this;
    if (!preview) return null;
    let best: number | null = null, away = Infinity;
    const offer = (level: number, distance: number) => { if (distance < away) { best = level; away = distance; } };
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
    this.mirror?.dispose();
    this.uniforms.wavePicture.value?.dispose();
    this.uniforms.wavePicture.value = null;
  }
}
