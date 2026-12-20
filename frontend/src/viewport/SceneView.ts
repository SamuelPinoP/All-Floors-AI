import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import type { Preview, Road, SceneObject, WaterFeature } from "../types";
import { buildAssetGeometry } from "./assets";
import { sameEnvironment } from "./environment";
import { createSkyMaterial } from "./sky";
import { createReflectionSky } from "./skyEnvironment";
import { pavingTexture, terrainDetailTexture } from "./textures";
import { hasSeaSurface } from "./water";
import { waterGeometry } from "./waterFeatures";
import { resolvedLighting, sampleAtmosphere } from "./atmosphere";
import type { AtmosphereSettings } from "../types";
import { canWalk, findSpawn, groundHeight, moveWalker } from "./playWorld";
import { contactShadowVertices } from "./contactShadows";
import { advanceJump, beginJump, GROUNDED } from "./jumpMotion";
import { daylight, initialTime, nearbyObject, type PlayPosition } from "./playSession";
import { pbrMaterial, projectGeometry, projectTerrainUV } from "./pbr";

export interface ViewportStats {
  fps: number;
  triangles: number;
  calls: number;
  objects: number;
}

interface Callbacks {
  onSelect: (id: string | null) => void;
  onStats: (stats: ViewportStats) => void;
  onInteract?: (object: SceneObject) => void;
}

interface PickRange {
  start: number;
  count: number;
  id: string;
}

interface MergedBuffers {
  positions: number[];
  normals: number[];
  colors: number[];
  ranges: PickRange[];
  windWeights?: number[];
}

const PALETTES: Record<string, { shore: string; low: string; mid: string; high: string; peak: string }> = {
  cyberpunk: { shore: "#5b666d", low: "#26313d", mid: "#35434f", high: "#4d5b68", peak: "#6b7885" },
  coastal: { shore: "#c9b483", low: "#51683f", mid: "#6a7250", high: "#86837a", peak: "#e4e9ee" },
  natural: { shore: "#b6a276", low: "#3f6238", mid: "#57663f", high: "#86806f", peak: "#e7edf2" },
  industrial: { shore: "#6f685c", low: "#454c42", mid: "#59584c", high: "#77736a", peak: "#c7c5bd" },
  fantasy: { shore: "#7c7f9c", low: "#38445a", mid: "#4b516e", high: "#706b8e", peak: "#ded6ef" },
  modern: { shore: "#8e948b", low: "#4c5b4c", mid: "#5c6559", high: "#7b7f78", peak: "#dfe5e4" },
  post_apocalyptic: { shore: "#6d6455", low: "#3b3a34", mid: "#4c4a42", high: "#67645a", peak: "#a8a49a" },
};

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function color(value: string): THREE.Color {
  return new THREE.Color(value);
}

function decodeMask(encoded?: string): Uint8Array | null {
  if (!encoded) return null;
  try {
    const binary = atob(encoded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

export class SceneView {
  private container: HTMLElement;
  private callbacks: Callbacks;
  private renderer: THREE.WebGLRenderer;
  private environmentGenerator: THREE.PMREMGenerator | null = null;
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private output: OutputPass | null = null;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private pointerStart = { x: 0, y: 0 };
  private preview: Preview | null = null;
  private selectedId: string | null = null;
  private selectionHelper: THREE.Box3Helper | null = null;
  private disposed = false;
  private wireframe = false;

  private terrainGroup = new THREE.Group();
  private objectGroup = new THREE.Group();
  private roadGroup = new THREE.Group();
  private waterGroup = new THREE.Group();
  private skyGroup = new THREE.Group();
  private lightGroup = new THREE.Group();
  private disposables: Array<{ dispose: () => void }> = [];
  private objectDisposables: Array<{ dispose: () => void }> = [];
  private objectsById = new Map<string, SceneObject>();
  private pickRanges = new Map<THREE.Mesh, Array<{ start: number; count: number; id: string }>>();
  private materialCache = new Map<string, THREE.Material>();
  private waterNormal: THREE.Texture | null = null;
  private waterTime = { value: 0 };
  private waterEffects: THREE.Points[] = [];
  private atmosphereElapsed = 0;
  private atmosphereUpdate = 0;
  private liveAtmosphere: AtmosphereSettings | null = null;
  private foliageWind = {
    time: { value: 0 },
    strength: { value: 0.35 },
    direction: { value: new THREE.Vector2(0.82, 0.57) },
  };
  private rain: THREE.Points | null = null;
  private rainSpan = 0;
  private clock = new THREE.Clock();

  private frames = 0;
  private lastStats = performance.now();
  private resizeObserver: ResizeObserver;
  private bounds = { size: 800, relief: 100, water: 0 };
  private walker: THREE.Group | null = null;
  private guide: THREE.Group | null = null;
  private guidePosition: { x: number; z: number } | null = null;
  private limbs: THREE.Group[] = [];
  private playKeys = new Set<string>();
  private walkPosition = { x: 0, z: 0 };
  private walkYaw = 0;
  private walkPitch = 0.22;
  private walkPhase = 0;
  private jumpMotion = GROUNDED;
  private playTime = 0.5;
  private firstPerson = false;
  private cycleTime = true;
  private playLighting: {
    lights: Array<{ light: THREE.Light; intensity: number; position: THREE.Vector3 }>;
    sky: THREE.ShaderMaterial | null;
    uniforms: Record<string, THREE.Color | THREE.Vector3 | number>;
    exposure: number;
  } | null = null;
  private lastPlayShadow = 0;
  private walkObstacles: THREE.Box3[] = [];
  private walkGroundRay = new THREE.Raycaster();
  private walkDown = new THREE.Vector3(0, -1, 0);
  private walkRayOrigin = new THREE.Vector3();
  private dragPointer: { id: number; x: number; y: number } | null = null;
  private editorCamera: {
    position: THREE.Vector3; target: THREE.Vector3; near: number; far: number; autoRotate: boolean;
  } | null = null;

  constructor(container: HTMLElement, callbacks: Callbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.info.autoReset = false;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.domElement.className = "viewport-canvas";
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(52, 1, 0.5, 20000);
    this.camera.position.set(420, 380, 520);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.maxPolarAngle = Math.PI * 0.497;
    this.controls.minDistance = 25;
    this.controls.maxDistance = 4000;
    this.controls.autoRotateSpeed = 0.7;
    this.controls.target.set(0, 40, 0);

    this.scene.add(
      this.skyGroup,
      this.terrainGroup,
      this.waterGroup,
      this.roadGroup,
      this.objectGroup,
      this.lightGroup,
    );

    this.renderer.domElement.addEventListener("pointerdown", this.onPointerDown);
    this.renderer.domElement.addEventListener("pointerup", this.onPointerUp);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
    this.renderer.setAnimationLoop(this.animate);
  }

  // ------------------------------------------------------------------ public
  load(preview: Preview) {
    this.stopPlay();
    this.atmosphereElapsed = 0;
    this.atmosphereUpdate = 0;
    this.liveAtmosphere = null;
    const atmosphere = preview.atmosphere ? sampleAtmosphere(preview.atmosphere, preview.atmosphere.cursor) : null;
    const display = atmosphere ? { ...preview, lighting: resolvedLighting(preview.lighting, atmosphere) } : preview;
    if (this.preview?.wind?.time !== preview.wind?.time) this.foliageWind.time.value = preview.wind?.time ?? 0;
    if (this.preview && sameEnvironment(this.preview, preview)) {
      this.preview = preview;
      this.clearObjects();
      this.buildObjects(preview.objects, preview);
      this.buildWeather(display);
      if (atmosphere) this.applyLiveAtmosphere(atmosphere);
      this.renderer.shadowMap.needsUpdate = true;
      if (this.selectedId) this.setSelection(this.selectedId);
      return;
    }
    const keepView = this.preview &&
      sameEnvironment({ ...this.preview, terrain_material: preview.terrain_material, lighting: preview.lighting,
        atmosphere: preview.atmosphere, water_features: preview.water_features, hidden_water_ids: preview.hidden_water_ids }, preview);
    const view = keepView ? { position: this.camera.position.clone(), target: this.controls.target.clone() } : null;
    this.preview = preview;
    this.clearScene();
    this.bounds = {
      size: preview.terrain.size_m,
      relief: Math.max(1, preview.terrain.relief_m),
      water: preview.terrain.water_level_m,
    };
    this.applyAtmosphere(display);
    this.buildSky(display);
    this.buildTerrain(preview);
    this.buildWater(preview);
    this.buildRoads(preview.roads, preview);
    this.buildRivers(preview.rivers);
    this.buildWaterFeatures(preview);
    this.buildObjects(preview.objects, preview);
    this.buildWeather(display);
    if (atmosphere) this.applyLiveAtmosphere(atmosphere);
    this.renderer.shadowMap.needsUpdate = true;
    this.resetView();
    if (view) {
      this.camera.position.copy(view.position);
      this.controls.target.copy(view.target);
      this.controls.update();
    }
    if (this.selectedId) this.setSelection(this.selectedId);
  }

  clear() {
    this.stopPlay();
    this.preview = null;
    this.selectedId = null;
    this.clearScene();
    this.scene.fog = null;
    this.scene.background = new THREE.Color("#070a0f");
    this.controls.target.set(0, 0, 0);
    this.camera.position.set(420, 380, 520);
    this.controls.update();
  }

  setSelection(id: string | null) {
    this.selectedId = id;
    if (this.selectionHelper) {
      this.scene.remove(this.selectionHelper);
      this.selectionHelper.geometry.dispose();
      (this.selectionHelper.material as THREE.Material).dispose();
      this.selectionHelper = null;
    }
    if (!id) return;
    const box = this.selectionBox(id);
    if (!box) return;
    box.expandByScalar(Math.max(1.5, this.bounds.size * 0.004));
    const material = new THREE.LineBasicMaterial({ color: 0x8ce9ff, transparent: true, opacity: 0.95 });
    this.selectionHelper = new THREE.Box3Helper(box, 0x8ce9ff);
    this.selectionHelper.material = material;
    this.selectionHelper.renderOrder = 3;
    this.scene.add(this.selectionHelper);
  }

  focus(id: string) {
    const object = this.objectsById.get(id);
    const box = this.selectionBox(id);
    if (!box) return;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    let direction = new THREE.Vector3().subVectors(this.camera.position, this.controls.target).normalize();
    if (object?.kind === "building" && object.size[1] < 30) {
      // Low-rise facades have their balconies and doors on the local +Z side.
      // Look at that face from a near-street three-quarter angle.
      const yaw = object.rotation_y + 0.55;
      direction = new THREE.Vector3(Math.sin(yaw), 0.24, Math.cos(yaw)).normalize();
    } else {
      direction.y = Math.max(0.28, direction.y);
      direction.normalize();
    }
    const distance = Math.max(size.x, size.y, size.z) * 2.3 + Math.max(4, Math.min(40, Math.max(size.x, size.y, size.z) * 0.5));
    const target = center.clone();
    this.controls.target.copy(target);
    this.camera.position.copy(target.clone().add(direction.multiplyScalar(distance)));
    this.controls.update();
  }

  private objectBox(object: SceneObject): THREE.Box3 {
    const [w, h, d] = object.size;
    const angle = object.rotation_y;
    const cos = Math.abs(Math.cos(angle));
    const sin = Math.abs(Math.sin(angle));
    const halfX = (cos * w + sin * d) / 2;
    const halfZ = (sin * w + cos * d) / 2;
    const center = new THREE.Vector3(
      object.position[0],
      object.position[1] + h / 2,
      object.position[2],
    );
    return new THREE.Box3().setFromCenterAndSize(center, new THREE.Vector3(halfX * 2, h, halfZ * 2));
  }

  resetView() {
    const { size, relief } = this.bounds;
    const buildings = this.preview?.objects.filter((object) => object.kind === "building") ?? [];
    const tallest = buildings.reduce((best, object) => Math.max(best, object.size[1]), 0);
    const landscape = this.preview && ["mountains", "mountainous_island", "canyon", "valley", "island"]
      .includes(this.preview.terrain.preset);
    if (landscape) {
      const terrain = this.preview!.terrain;
      const peak = terrain.heights.reduce((best, height, index) => height > terrain.heights[best] ? index : best, 0);
      const n = terrain.resolution - 1;
      const px = (peak % terrain.resolution / n - 0.5) * size;
      const pz = (Math.floor(peak / terrain.resolution) / n - 0.5) * size;
      const length = Math.hypot(px, pz) || 1;
      const dx = px / length, dz = pz / length;
      const heightAt = (x: number, z: number) => {
        const ix = THREE.MathUtils.clamp(Math.round((x / size + 0.5) * n), 0, n);
        const iz = THREE.MathUtils.clamp(Math.round((z / size + 0.5) * n), 0, n);
        return terrain.heights[iz * terrain.resolution + ix];
      };
      const tx = px * 0.72, tz = pz * 0.72;
      const ty = heightAt(tx, tz) + relief * 0.08;
      const cx = -dx * size * 0.38, cz = -dz * size * 0.38;
      let cy = Math.max(relief * 0.75 + size * 0.16, heightAt(cx, cz) + size * 0.06);
      // Keep the initial view above intervening ridges on steep terrain.
      for (let i = 1; i <= 12; i++) {
        const t = i / 12;
        const ground = heightAt(THREE.MathUtils.lerp(tx, cx, t), THREE.MathUtils.lerp(tz, cz, t));
        cy = Math.max(cy, (ground + size * 0.015 - ty * (1 - t)) / t);
      }
      this.controls.target.set(tx, ty, tz);
      this.camera.position.set(cx, cy, cz);
      this.camera.near = Math.max(0.4, size * 0.0005);
      this.camera.far = size * 12;
      this.camera.updateProjectionMatrix();
      this.controls.update();
      return;
    }
    if (buildings.length && tallest > 30) {
      const district = this.densestCluster(buildings, Math.min(5, buildings.length));
      const cx = district.reduce((sum, object) => sum + object.position[0], 0) / district.length;
      const cz = district.reduce((sum, object) => sum + object.position[2], 0) / district.length;
      const cy = district.reduce((sum, object) => sum + object.position[1] + object.size[1] * 0.42, 0) / district.length;
      const radius = Math.max(...district.map((object) =>
        Math.hypot(object.position[0] - cx, object.position[2] - cz) + Math.max(object.size[0], object.size[2]) / 2,
      ));
      const districtHeight = Math.max(...district.map((object) => object.size[1]));
      const distance = Math.max(districtHeight * 2.4, radius * 2.2, size * 0.16);
      this.controls.target.set(cx, cy, cz);
      this.camera.position.set(cx - distance * 0.72, cy + distance * 0.22, cz + distance * 0.72);
      this.camera.near = Math.max(0.4, size * 0.0005);
      this.camera.far = size * 12;
      this.camera.updateProjectionMatrix();
      this.controls.update();
      return;
    }
    const lowRiseDistrict = buildings.length >= 4 && tallest <= 80;
    const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
    const meanX = average(buildings.map((object) => object.position[0]));
    const meanZ = average(buildings.map((object) => object.position[2]));
    // Low-rise coastal towns often have a few outlying houses on the plateau.
    // Frame the densest cluster beside the bay instead of the mean of all houses,
    // and look at it from the water so the bay sits in front of the town.
    let waterAngle = lowRiseDistrict ? this.waterAngle(meanX, meanZ) : null;
    const view = waterAngle !== null || (lowRiseDistrict && this.preview?.theme === "coastal")
      ? this.densestCluster(buildings, Math.min(6, buildings.length)) : buildings;
    if (waterAngle !== null) {
      waterAngle = this.waterAngle(average(view.map((object) => object.position[0])), average(view.map((object) => object.position[2]))) ?? waterAngle;
    }
    const limit = size * (waterAngle !== null ? 0.3 : 0.16);
    const cx = buildings.length ? THREE.MathUtils.clamp(average(view.map((object) => object.position[0])), -limit, limit) : 0;
    const cz = buildings.length ? THREE.MathUtils.clamp(average(view.map((object) => object.position[2])), -limit, limit) : 0;
    const cy = buildings.length
      ? average(view.map((object) => object.position[1] + object.size[1] * 0.5))
      : relief * 0.22;
    let distance = size * 0.52;
    let lift = 0.55;
    if (tallest > 80) {
      distance = Math.max(size * 0.55, tallest * 3.2);
    } else if (waterAngle !== null) {
      const radius = Math.max(...view.map((object) => Math.hypot(object.position[0] - cx, object.position[2] - cz)));
      distance = Math.min(size * 0.4, Math.max(size * 0.10, radius * 1.8, tallest * 5));
      lift = 0.38;
    } else if (lowRiseDistrict) {
      // Low-rise districts need a closer, higher camera than a tower skyline.
      distance = Math.min(size * 0.55, Math.max(size * 0.36, tallest * 8));
      lift = 0.8;
    }
    this.controls.target.set(cx, cy, cz);
    if (waterAngle !== null) {
      const angle = waterAngle + 2.05;
      this.camera.position.set(
        cx + Math.cos(angle) * distance,
        cy + distance * lift,
        cz + Math.sin(angle) * distance,
      );
    } else {
      this.camera.position.set(cx - distance * 0.72, distance * lift, cz + distance * 0.72);
    }
    this.camera.near = Math.max(0.4, size * 0.0005);
    this.camera.far = size * 12;
    this.camera.updateProjectionMatrix();
    this.controls.update();
  }

  private densestCluster(buildings: SceneObject[], count: number): SceneObject[] {
    if (buildings.length <= count) return buildings;
    let best: SceneObject[] = buildings.slice(0, count);
    let bestScore = Infinity;
    for (const anchor of buildings) {
      const nearest = buildings
        .map((object) => ({
          object,
          distance: Math.hypot(object.position[0] - anchor.position[0], object.position[2] - anchor.position[2]),
        }))
        .sort((a, b) => a.distance - b.distance)
        .slice(0, count);
      const score = nearest.reduce((sum, item) => sum + item.distance, 0);
      if (score < bestScore) {
        bestScore = score;
        best = nearest.map((item) => item.object);
      }
    }
    return best;
  }

  private waterAngle(cx: number, cz: number): number | null {
    const preview = this.preview;
    const terrain = preview?.terrain;
    const heights = terrain?.heights;
    if (!preview?.water?.visible || !terrain || !heights?.length) return null;
    const n = terrain.resolution;
    if (heights.length !== n * n) return null;
    const step = Math.max(1, Math.floor(n / 64));
    let sx = 0;
    let sz = 0;
    let count = 0;
    for (let iz = 0; iz < n; iz += step) {
      for (let ix = 0; ix < n; ix += step) {
        const height = heights[iz * n + ix];
        if (Number.isFinite(height) && height <= terrain.water_level_m + 0.01) {
          sx += (ix / (n - 1) - 0.5) * terrain.size_m;
          sz += (iz / (n - 1) - 0.5) * terrain.size_m;
          count += 1;
        }
      }
    }
    if (!count) return null;
    const dx = sx / count - cx;
    const dz = sz / count - cz;
    if (Math.hypot(dx, dz) < terrain.size_m * 0.02) return null;
    return Math.atan2(dz, dx);
  }

  topView() {
    const { size } = this.bounds;
    this.controls.target.set(0, 0, 0);
    this.camera.position.set(0.01, size * 1.35, 0.01);
    this.controls.update();
  }

  toggleAutoRotate(): boolean {
    this.controls.autoRotate = !this.controls.autoRotate;
    return this.controls.autoRotate;
  }

  setWireframe(on: boolean) {
    this.wireframe = on;
    for (const material of this.materialCache.values()) {
      if (material instanceof THREE.MeshStandardMaterial || material instanceof THREE.MeshBasicMaterial) {
        material.wireframe = on;
      }
    }
  }

  isPlaying(): boolean { return this.walker !== null; }

  getPlayPosition(): PlayPosition | null {
    if (!this.walker) return null;
    return { ...this.walkPosition, yaw: this.walkYaw, pitch: this.walkPitch, time: this.playTime,
      firstPerson: this.firstPerson, cycle: this.cycleTime };
  }

  restorePlayPosition(position: PlayPosition): boolean {
    if (!this.walker || !this.preview || !canWalk(position, this.preview)) return false;
    this.walkPosition = { x: position.x, z: position.z };
    this.walkYaw = position.yaw;
    this.walkPitch = position.pitch;
    this.playTime = position.time;
    this.firstPerson = position.firstPerson;
    this.cycleTime = position.cycle;
    this.updateWalker(0);
    this.updatePlayLighting();
    return true;
  }

  setPlayOptions(firstPerson: boolean, cycle: boolean) {
    this.firstPerson = firstPerson;
    this.cycleTime = cycle;
    this.updateWalker(0);
  }

  getPlayTarget(): SceneObject | null {
    return this.preview && this.walker ? nearbyObject(this.preview.objects, this.walkPosition.x, this.walkPosition.z) : null;
  }

  private capturePlayLighting() {
    const skyMesh = this.skyGroup.children[0];
    const sky = skyMesh instanceof THREE.Mesh && skyMesh.material instanceof THREE.ShaderMaterial
      ? skyMesh.material : null;
    const uniforms: Record<string, THREE.Color | THREE.Vector3 | number> = {};
    if (sky) for (const key of ["top", "horizon", "sunColor", "sunDirection", "night"]) {
      const value = sky.uniforms[key]?.value;
      if (value !== undefined) uniforms[key] = typeof value === "number" ? value : value.clone();
    }
    this.playLighting = {
      lights: this.lightGroup.children.filter((item): item is THREE.Light => item instanceof THREE.Light)
        .map((light) => ({ light, intensity: light.intensity, position: light.position.clone() })),
      sky, uniforms, exposure: this.renderer.toneMappingExposure,
    };
  }

  private updatePlayLighting() {
    if (this.preview?.atmosphere) {
      const track = this.preview.atmosphere;
      const cursor = track.playing ? (track.cursor + this.atmosphereElapsed / track.duration) % 1 : track.cursor;
      const settings = sampleAtmosphere(track, cursor);
      this.applyLiveAtmosphere(this.cycleTime ? { ...settings, hour: this.playTime * 24 } : settings);
      return;
    }
    const state = this.playLighting;
    if (!state) return;
    const day = daylight(this.playTime);
    const initialDay = daylight(initialTime(this.preview?.lighting.time_of_day ?? "day"));
    const angle = (this.playTime - 0.25) * Math.PI * 2;
    for (const { light, intensity } of state.lights) {
      light.intensity = intensity * (0.22 + day * 0.78) / (0.22 + initialDay * 0.78);
      if (light instanceof THREE.DirectionalLight && light.castShadow) {
        light.position.set(Math.cos(angle), Math.max(0.12, Math.sin(angle)), 0.45)
          .normalize().multiplyScalar((this.preview?.terrain.size_m ?? 800) * 1.6);
      }
    }
    this.renderer.toneMappingExposure = state.exposure * (0.85 + (1 - day) * 0.22);
    if (state.sky) {
      const u = state.sky.uniforms;
      for (const [key, night, noon] of [["top", "#14223d", "#508cc2"], ["horizon", "#394465", "#e3bb91"]]) {
        const original = state.uniforms[key] as THREE.Color;
        const value = u[key].value as THREE.Color;
        if (day >= initialDay) value.copy(original).lerp(new THREE.Color(noon),
          initialDay >= 1 ? 0 : (day - initialDay) / (1 - initialDay));
        else value.copy(new THREE.Color(night)).lerp(original, initialDay ? day / initialDay : 1);
      }
      (u.sunDirection.value as THREE.Vector3).set(Math.cos(angle), Math.sin(angle), 0.45).normalize();
      u.night.value = 1 - day;
    }
  }

  private restorePlayLighting() {
    const state = this.playLighting;
    if (!state) return;
    for (const { light, intensity, position } of state.lights) {
      light.intensity = intensity;
      light.position.copy(position);
    }
    if (state.sky) for (const [key, value] of Object.entries(state.uniforms)) {
      if (typeof value === "number") state.sky.uniforms[key].value = value;
      else state.sky.uniforms[key].value.copy(value);
    }
    this.renderer.toneMappingExposure = state.exposure;
    this.playLighting = null;
    this.renderer.shadowMap.needsUpdate = true;
  }

  startPlay(): boolean {
    if (!this.preview || this.walker) return false;
    const spawn = findSpawn(this.preview);
    if (!spawn) return false;
    this.editorCamera = {
      position: this.camera.position.clone(), target: this.controls.target.clone(),
      near: this.camera.near, far: this.camera.far, autoRotate: this.controls.autoRotate,
    };
    this.controls.enabled = false;
    this.controls.autoRotate = false;
    if (this.selectionHelper) this.selectionHelper.visible = false;
    this.walkPosition = spawn;
    const nearby = this.preview.objects.filter((object) => object.kind === "building")
      .sort((a, b) => Math.hypot(a.position[0] - spawn.x, a.position[2] - spawn.z)
        - Math.hypot(b.position[0] - spawn.x, b.position[2] - spawn.z))[0];
    this.walkYaw = nearby
      ? Math.atan2(spawn.x - nearby.position[0], spawn.z - nearby.position[2]) + 0.55
      : Math.atan2(this.camera.position.x - spawn.x, this.camera.position.z - spawn.z);
    this.walkObstacles = this.preview.objects.map((object) => this.objectBox(object));
    this.walkPitch = 0.22;
    this.walkPhase = 0;
    this.jumpMotion = GROUNDED;
    this.playTime = initialTime(this.preview.lighting.time_of_day);
    this.firstPerson = false;
    this.cycleTime = true;
    this.capturePlayLighting();
    this.updatePlayLighting();
    this.lastPlayShadow = performance.now();
    this.walker = this.makeWalker();
    this.scene.add(this.walker);
    for (const [dx, dz] of [[3, 0], [-3, 0], [0, 3], [0, -3]]) {
      const position = { x: spawn.x + dx, z: spawn.z + dz };
      if (!canWalk(position, this.preview)) continue;
      this.guidePosition = position;
      this.guide = this.makeWalker(false);
      this.guide.traverse((part) => {
        if (part instanceof THREE.Mesh && part.material instanceof THREE.MeshStandardMaterial
          && part.material.color.getHex() === 0x427c83) part.material.color.setHex(0xc08d50);
      });
      this.guide.position.set(position.x, this.walkSurface(position.x, position.z), position.z);
      this.guide.rotation.y = Math.PI;
      this.scene.add(this.guide);
      break;
    }
    this.camera.near = 0.1;
    this.camera.updateProjectionMatrix();
    window.addEventListener("keydown", this.onPlayKeyDown);
    window.addEventListener("keyup", this.onPlayKeyUp);
    window.addEventListener("blur", this.onPlayBlur);
    this.renderer.domElement.addEventListener("pointerdown", this.onPlayPointerDown);
    this.renderer.domElement.addEventListener("pointermove", this.onPlayPointerMove);
    this.renderer.domElement.addEventListener("pointerup", this.onPlayPointerUp);
    this.renderer.domElement.addEventListener("pointercancel", this.onPlayPointerUp);
    this.updateWalker(0);
    return true;
  }

  stopPlay() {
    if (!this.walker) return;
    window.removeEventListener("keydown", this.onPlayKeyDown);
    window.removeEventListener("keyup", this.onPlayKeyUp);
    window.removeEventListener("blur", this.onPlayBlur);
    const canvas = this.renderer.domElement;
    canvas.removeEventListener("pointerdown", this.onPlayPointerDown);
    canvas.removeEventListener("pointermove", this.onPlayPointerMove);
    canvas.removeEventListener("pointerup", this.onPlayPointerUp);
    canvas.removeEventListener("pointercancel", this.onPlayPointerUp);
    this.playKeys.clear();
    this.jumpMotion = GROUNDED;
    this.restorePlayLighting();
    this.dragPointer = null;
    this.scene.remove(this.walker);
    const disposeCharacter = (character: THREE.Group) => character.traverse((part) => {
      if (part instanceof THREE.Mesh) {
        part.geometry.dispose();
        const materials = Array.isArray(part.material) ? part.material : [part.material];
        materials.forEach((material) => material.dispose());
      }
    });
    disposeCharacter(this.walker);
    if (this.guide) { this.scene.remove(this.guide); disposeCharacter(this.guide); }
    this.guide = null;
    this.guidePosition = null;
    this.walker = null;
    this.limbs = [];
    this.walkObstacles = [];
    if (this.editorCamera) {
      const saved = this.editorCamera;
      this.camera.position.copy(saved.position);
      this.camera.near = saved.near;
      this.camera.far = saved.far;
      this.camera.updateProjectionMatrix();
      this.controls.target.copy(saved.target);
      this.controls.autoRotate = saved.autoRotate;
      this.controls.enabled = true;
      this.controls.update();
    }
    this.editorCamera = null;
    if (this.selectionHelper) this.selectionHelper.visible = true;
  }

  private makeWalker(animated = true): THREE.Group {
    const character = new THREE.Group();
    const part = (parent: THREE.Group, geometry: THREE.BufferGeometry, shade: number, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: shade, roughness: 0.78 }));
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      parent.add(mesh);
    };
    part(character, new THREE.CapsuleGeometry(0.24, 0.36, 5, 10), 0x427c83, 0, 1.18, 0);
    part(character, new THREE.SphereGeometry(0.19, 14, 10), 0xd2a486, 0, 1.66, -0.01);
    part(character, new THREE.SphereGeometry(0.2, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.56), 0x283643, 0, 1.72, 0);
    part(character, new THREE.BoxGeometry(0.33, 0.42, 0.18), 0xb39a68, 0, 1.19, 0.23);
    part(character, new THREE.BoxGeometry(0.25, 0.12, 0.08), 0x927953, 0, 1.04, 0.34);
    part(character, new THREE.BoxGeometry(0.26, 0.075, 0.08), 0x3b5365, 0, 1.68, -0.17);
    for (const side of [-1, 1]) {
      part(character, new THREE.BoxGeometry(0.045, 0.42, 0.055), 0x9b835b, side * 0.15, 1.25, -0.205);
    }
    for (const side of [-1, 1]) {
      const leg = new THREE.Group();
      leg.position.set(side * 0.12, 0.94, 0);
      part(leg, new THREE.CapsuleGeometry(0.095, 0.58, 4, 8), 0x303b4b, 0, -0.39, 0);
      part(leg, new THREE.BoxGeometry(0.17, 0.13, 0.32), 0x252b32, 0, -0.88, -0.055);
      character.add(leg);
      const arm = new THREE.Group();
      arm.position.set(side * 0.28, 1.43, 0);
      part(arm, new THREE.CapsuleGeometry(0.085, 0.36, 4, 8), 0x427c83, 0, -0.25, 0);
      part(arm, new THREE.SphereGeometry(0.085, 8, 6), 0xd2a486, 0, -0.49, 0);
      character.add(arm);
      if (animated) this.limbs.push(leg, arm);
    }
    return character;
  }

  private onPlayKeyDown = (event: KeyboardEvent) => {
    if (event.code === "KeyE" && !event.repeat && this.preview) {
      if (this.guidePosition && Math.hypot(this.guidePosition.x - this.walkPosition.x,
        this.guidePosition.z - this.walkPosition.z) < 3.5) {
        this.callbacks.onInteract?.({ id: "play-guide", label: "World guide", kind: "prop",
          category: "guide", position: [this.guidePosition.x, 0, this.guidePosition.z], size: [1, 2, 1],
          rotation_y: 0, color: "#c08d50", accent: "#c08d50", emissive: 0 });
        return;
      }
      const object = nearbyObject(this.preview.objects, this.walkPosition.x, this.walkPosition.z);
      if (object) this.callbacks.onInteract?.(object);
      return;
    }
    if (event.code === "Space") {
      event.preventDefault();
      if (!event.repeat) this.jumpMotion = beginJump(this.jumpMotion);
      return;
    }
    const key = event.key.toLowerCase();
    if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "shift"].includes(key)) {
      event.preventDefault();
      this.playKeys.add(key);
    }
  };
  private onPlayKeyUp = (event: KeyboardEvent) => { this.playKeys.delete(event.key.toLowerCase()); };
  private onPlayBlur = () => { this.playKeys.clear(); this.dragPointer = null; };
  private onPlayPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    this.dragPointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
    this.renderer.domElement.setPointerCapture(event.pointerId);
  };
  private onPlayPointerMove = (event: PointerEvent) => {
    if (!this.dragPointer || this.dragPointer.id !== event.pointerId) return;
    this.walkYaw -= (event.clientX - this.dragPointer.x) * 0.005;
    this.walkPitch = THREE.MathUtils.clamp(this.walkPitch + (event.clientY - this.dragPointer.y) * 0.004, -0.18, 0.9);
    this.dragPointer.x = event.clientX;
    this.dragPointer.y = event.clientY;
  };
  private onPlayPointerUp = () => { this.dragPointer = null; };

  private walkSurface(x: number, z: number): number {
    if (!this.preview) return 0;
    const terrain = groundHeight(this.preview.terrain, x, z);
    if (!this.roadGroup.children.length) return terrain;
    const reach = Math.max(100, this.bounds.relief * 2);
    this.walkRayOrigin.set(x, terrain + reach, z);
    this.walkGroundRay.set(this.walkRayOrigin, this.walkDown);
    this.walkGroundRay.far = reach + 1;
    const road = this.walkGroundRay.intersectObjects(this.roadGroup.children, false)[0];
    return Math.max(terrain, road?.point.y ?? terrain);
  }

  private updateWalker(delta: number) {
    if (!this.walker || !this.preview) return;
    const has = (...keys: string[]) => keys.some((key) => this.playKeys.has(key)) ? 1 : 0;
    const forward = has("w", "arrowup") - has("s", "arrowdown");
    const right = has("d", "arrowright") - has("a", "arrowleft");
    const magnitude = Math.hypot(forward, right);
    if (magnitude) {
      const speed = (this.playKeys.has("shift") ? 8 : 4) * delta / magnitude;
      const sin = Math.sin(this.walkYaw), cos = Math.cos(this.walkYaw);
      this.walkPosition = moveWalker(this.walkPosition, (-sin * forward + cos * right) * speed,
        (-cos * forward - sin * right) * speed, this.preview);
      this.walkPhase += delta * (this.playKeys.has("shift") ? 13 : 8);
      const direction = this.walkYaw + Math.atan2(-right, forward);
      this.walker.rotation.y = direction;
    }
    const { x, z } = this.walkPosition;
    this.jumpMotion = advanceJump(this.jumpMotion, delta);
    const y = this.walkSurface(x, z) + this.jumpMotion.height;
    this.walker.position.set(x, y + 0.02, z);
    this.walker.visible = !this.firstPerson;
    this.limbs.forEach((limb, index) => {
      const sign = index === 0 || index === 3 ? 1 : -1;
      limb.rotation.x = magnitude ? Math.sin(this.walkPhase) * 0.48 * sign : 0;
    });
    const target = new THREE.Vector3(x, y + 1.28, z);
    if (this.firstPerson) {
      this.camera.position.set(x, y + 1.65, z);
      this.camera.lookAt(x - Math.sin(this.walkYaw) * Math.cos(this.walkPitch),
        y + 1.65 - Math.sin(this.walkPitch), z - Math.cos(this.walkYaw) * Math.cos(this.walkPitch));
      return;
    }
    const offset = new THREE.Vector3(Math.sin(this.walkYaw) * Math.cos(this.walkPitch), Math.sin(this.walkPitch),
      Math.cos(this.walkYaw) * Math.cos(this.walkPitch)).multiplyScalar(4.8);
    const ray = new THREE.Ray(target, offset.clone().normalize());
    let distance = offset.length();
    const hit = new THREE.Vector3();
    for (const obstacle of this.walkObstacles) {
      if (ray.intersectBox(obstacle, hit)) {
        distance = Math.min(distance, Math.max(0.65, target.distanceTo(hit) - 0.25));
      }
    }
    this.camera.position.copy(target).addScaledVector(ray.direction, distance);
    this.camera.position.y = Math.max(this.camera.position.y,
      this.walkSurface(this.camera.position.x, this.camera.position.z) + 0.35);
    this.camera.lookAt(target);
  }

  dispose() {
    this.stopPlay();
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener("pointerdown", this.onPointerDown);
    this.renderer.domElement.removeEventListener("pointerup", this.onPointerUp);
    this.clearScene();
    this.composer?.dispose();
    this.bloom?.dispose();
    this.output?.dispose();
    this.environmentGenerator?.dispose();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  // ------------------------------------------------------------------ build
  private clearObjects() {
    const released = new Set<{ dispose: () => void }>();
    for (const child of this.objectGroup.children) {
      if (child instanceof THREE.Mesh || child instanceof THREE.Points) {
        released.add(child.geometry);
        if (child instanceof THREE.Points) {
          const materials = Array.isArray(child.material) ? child.material : [child.material];
          for (const material of materials) released.add(material);
        }
        if (child instanceof THREE.InstancedMesh) {
          released.add(child);
          const materials = Array.isArray(child.material) ? child.material : [child.material];
          for (const material of materials) released.add(material);
        }
      }
    }
    this.objectGroup.clear();
    for (const item of this.objectDisposables) item.dispose();
    this.objectDisposables = [];
    for (const item of released) item.dispose();
    this.disposables = this.disposables.filter((item) => !released.has(item));
    this.objectsById.clear();
    this.pickRanges.clear();
    this.rain = null;
    this.rainSpan = 0;
  }

  private clearScene() {
    this.scene.environment = null;
    for (const group of [this.terrainGroup, this.objectGroup, this.roadGroup, this.waterGroup, this.skyGroup, this.lightGroup]) {
      group.clear();
    }
    if (this.selectionHelper) {
      this.scene.remove(this.selectionHelper);
      this.selectionHelper.geometry.dispose();
      (this.selectionHelper.material as THREE.Material).dispose();
      this.selectionHelper = null;
    }
    this.objectsById.clear();
    this.pickRanges.clear();
    this.waterNormal = null;
    this.waterEffects = [];
    this.rain = null;
    this.rainSpan = 0;
    this.materialCache.clear();
    for (const item of this.objectDisposables) item.dispose();
    this.objectDisposables = [];
    for (const disposable of this.disposables) disposable.dispose();
    this.disposables = [];
  }

  private track<T extends { dispose: () => void }>(item: T): T {
    this.disposables.push(item);
    return item;
  }

  private material(key: string, factory: () => THREE.Material): THREE.Material {
    const existing = this.materialCache.get(key);
    if (existing) return existing;
    const created = factory();
    this.materialCache.set(key, created);
    this.track(created);
    return created;
  }

  private applyAtmosphere(preview: Preview) {
    const lighting = preview.lighting;
    const size = preview.terrain.size_m;
    const night = lighting.time_of_day === "night" || lighting.time_of_day === "dusk";
    const fog = Math.min(1, Math.max(0, lighting.fog_density));
    this.scene.background = color(lighting.sky_horizon);
    this.scene.fog = new THREE.Fog(
      color(lighting.sky_horizon).lerp(color(lighting.fog_color), night ? 0.45 : 0.18),
      Math.max(120, size * 0.5),
      Math.max(700, size * (2.8 - fog * 1.2)),
    );
    this.renderer.toneMappingExposure = lighting.exposure * (night ? 1.16 : 1.05);
    this.environmentGenerator ??= new THREE.PMREMGenerator(this.renderer);
    const reflectionSky = createReflectionSky(lighting);
    try {
      const environment = this.track(this.environmentGenerator.fromEquirectangular(reflectionSky));
      this.scene.environment = environment.texture;
      this.scene.environmentIntensity = 0.32;
    } finally {
      reflectionSky.dispose();
    }

    const ground = night ? color("#59657a") : color(lighting.fog_color).multiplyScalar(0.55);
    const hemisphere = new THREE.HemisphereLight(
      night ? color("#a1bce3") : color(lighting.sky_horizon),
      ground,
      lighting.ambient_intensity * (night ? 1.25 : 1.15),
    );
    this.lightGroup.add(hemisphere);

    const sun = new THREE.DirectionalLight(color(lighting.sun), lighting.sun_intensity * (night ? 0.7 : 1));
    const direction = new THREE.Vector3(...(lighting.direction as [number, number, number])).normalize();
    sun.position.copy(direction.clone().multiplyScalar(size * 1.6));
    sun.target.position.set(0, 0, 0);
    // A cool fill keeps whitewashed walls white at dusk instead of turning them orange.
    const fillColor = lighting.time_of_day === "dusk" ? lighting.ambient : lighting.sky_horizon;
    const fill = new THREE.DirectionalLight(color(fillColor), night ? 1.0 : 0.75);
    fill.position.set(-direction.x * size * 0.8, size * 0.65, -direction.z * size * 0.8);
    this.lightGroup.add(fill);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const extent = size * 0.52;
    sun.shadow.camera.left = -extent;
    sun.shadow.camera.right = extent;
    sun.shadow.camera.top = extent;
    sun.shadow.camera.bottom = -extent;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = size * 4.5;
    sun.shadow.bias = -0.00008;
    sun.shadow.normalBias = Math.max(0.035, size * 0.00015);
    this.lightGroup.add(sun, sun.target);
  }

  private applyLiveAtmosphere(settings: AtmosphereSettings) {
    if (!this.preview) return;
    if (this.liveAtmosphere) this.foliageWind.time.value += settings.wind.time - this.liveAtmosphere.wind.time;
    else this.foliageWind.time.value = settings.wind.time;
    this.liveAtmosphere = settings;
    const lighting = resolvedLighting(this.preview.lighting, settings);
    const direction = new THREE.Vector3(...lighting.direction).normalize();
    this.scene.background = color(lighting.sky_horizon);
    const fogColor = color(lighting.sky_horizon).lerp(color(lighting.fog_color), 0.25);
    const density = (0.12 + settings.fog * 0.9) / this.preview.terrain.size_m;
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.copy(fogColor);
      this.scene.fog.density = density;
    } else this.scene.fog = new THREE.FogExp2(fogColor, density);
    this.renderer.toneMappingExposure = settings.exposure;
    for (const light of this.lightGroup.children) {
      if (light instanceof THREE.HemisphereLight) {
        light.intensity = lighting.ambient_intensity;
        light.color.set(lighting.sky_horizon);
        light.groundColor.set(lighting.fog_color).multiplyScalar(0.55);
      } else if (light instanceof THREE.DirectionalLight && light.castShadow) {
        light.intensity = lighting.sun_intensity;
        light.color.set(lighting.sun);
        light.position.copy(direction).multiplyScalar(this.preview.terrain.size_m * 1.6);
      }
    }
    const sky = this.skyGroup.children[0];
    if (sky instanceof THREE.Mesh && sky.material instanceof THREE.ShaderMaterial) {
      const u = sky.material.uniforms;
      (u.top.value as THREE.Color).set(lighting.sky_top);
      (u.horizon.value as THREE.Color).set(lighting.sky_horizon);
      (u.sunColor.value as THREE.Color).set(lighting.sun);
      (u.sunDirection.value as THREE.Vector3).copy(direction);
      u.cloudAmount.value = settings.cloud;
      u.night.value = lighting.time_of_day === "night" ? 1 : 0;
    }
    if (this.rain) {
      this.rain.visible = settings.rain > 0.01;
      (this.rain.material as THREE.PointsMaterial).opacity = settings.rain * 0.65;
      this.rain.geometry.setDrawRange(0, Math.round(1800 * settings.rain));
    }
  }

  private buildSky(preview: Preview) {
    const radius = preview.terrain.size_m * 5;
    const geometry = this.track(new THREE.SphereGeometry(radius, 32, 20));
    const material = this.track(createSkyMaterial(preview.lighting));
    const sky = new THREE.Mesh(geometry, material);
    sky.frustumCulled = false;
    sky.renderOrder = -10;
    this.skyGroup.add(sky);

    const sunDirection = new THREE.Vector3(...preview.lighting.direction).normalize();
    const night = preview.lighting.time_of_day === "night" || preview.lighting.time_of_day === "dusk";
    if (night) {
      const moonMaterial = this.track(
        new THREE.SpriteMaterial({
          map: this.glowTexture(),
          color: 0xcfe0ff,
          transparent: true,
          opacity: 0.72,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
          toneMapped: false,
        }),
      );
      const moon = new THREE.Sprite(moonMaterial);
      moon.scale.setScalar(preview.terrain.size_m * 0.16);
      moon.position.copy(sunDirection.clone().multiplyScalar(-radius * 0.78));
      this.skyGroup.add(moon);
    }
    if (night && preview.lighting.weather === "clear") {
      const rand = mulberry32(preview.terrain.seed);
      const count = 700;
      const positions = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        const theta = rand() * Math.PI * 2;
        const phi = Math.acos(0.12 + rand() * 0.88);
        positions[i * 3] = Math.cos(theta) * Math.sin(phi) * radius * 0.92;
        positions[i * 3 + 1] = Math.cos(phi) * radius * 0.92;
        positions[i * 3 + 2] = Math.sin(theta) * Math.sin(phi) * radius * 0.92;
      }
      const starGeometry = this.track(new THREE.BufferGeometry());
      starGeometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      const starMaterial = this.track(
        new THREE.PointsMaterial({
          color: 0xbed6ff,
          size: Math.max(2.4, preview.terrain.size_m * 0.006),
          sizeAttenuation: true,
          transparent: true,
          opacity: 0.9,
          fog: false,
          depthWrite: false,
        }),
      );
      this.skyGroup.add(new THREE.Points(starGeometry, starMaterial));
    }
  }

  private terrainBumpTexture(): THREE.Texture {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;
    const context = canvas.getContext("2d");
    if (context) {
      const image = context.createImageData(128, 128);
      const rand = mulberry32(9137);
      const base = new Float32Array(128 * 128);
      for (let i = 0; i < base.length; i++) base[i] = rand();
      for (let y = 0; y < 128; y++) {
        for (let x = 0; x < 128; x++) {
          const index = y * 128 + x;
          // small value-noise blur, tiled by wrapping the sample coordinates
          let value = 0;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const sx = (x + dx + 128) % 128;
              const sy = (y + dy + 128) % 128;
              value += base[sy * 128 + sx];
            }
          }
          value = 150 + (value / 9) * 44;
          image.data[index * 4] = value;
          image.data[index * 4 + 1] = value;
          image.data[index * 4 + 2] = value;
          image.data[index * 4 + 3] = 255;
        }
      }
      context.putImageData(image, 0, 0);
    }
    const texture = this.track(new THREE.CanvasTexture(canvas));
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(48, 48);
    texture.colorSpace = THREE.NoColorSpace;
    return texture;
  }

  private buildTerrain(preview: Preview) {
    const { resolution, size_m, heights, water_level_m, relief_m, preset } = preview.terrain;
    const dry: Record<string, string> = {
      shore: "#d8c08f",
      low: "#9c8058",
      mid: "#846b4c",
      high: "#6e5a45",
      peak: "#e2d6c2",
    };
    const palette =
      preview.theme === "cyberpunk" || preview.theme === "industrial"
        ? { shore: "#555965", low: "#343d49", mid: "#414c59", high: "#565d68", peak: "#777e88" }
        : preset === "canyon" || preset === "plateau"
        ? dry
        : PALETTES[preview.theme] ?? PALETTES.natural;
    const geometry = this.track(new THREE.PlaneGeometry(size_m, size_m, resolution - 1, resolution - 1));
    geometry.rotateX(-Math.PI / 2);
    const position = geometry.attributes.position;
    const colors = new Float32Array(position.count * 3);
    const shore = color(palette.shore);
    const low = color(palette.low);
    const mid = color(palette.mid);
    const high = color(palette.high);
    const peak = color(palette.peak);
    const urban = preview.theme === "cyberpunk" || preview.theme === "industrial";
    const grassTint = color(urban ? "#4d575a" : preset === "canyon" || preset === "plateau" ? "#8a8a58" : "#5f8f45");
    const dryGrass = color("#a49a63");
    const vegetation = preview.objects.filter((object) => object.kind === "tree").length;
    const lush = preview.theme === "cyberpunk" || preview.theme === "industrial" ? 0 : Math.min(0.7, vegetation / 140);
    const mixed = new THREE.Color();
    const relief = Math.max(1, relief_m);
    const masks = preview.terrain.masks
      ? {
          water: decodeMask(preview.terrain.masks.water),
          sand: decodeMask(preview.terrain.masks.sand),
          grass: decodeMask(preview.terrain.masks.grass),
          rock: decodeMask(preview.terrain.masks.rock),
          snow: decodeMask(preview.terrain.masks.snow),
        }
      : null;

    for (let i = 0; i < position.count; i++) {
      const h = heights[i] ?? 0;
      position.setY(i, h);
      const above = h - water_level_m;
      const heightNorm = THREE.MathUtils.clamp(h / Math.max(1, relief), 0, 1);
      mixed.copy(low).lerp(mid, heightNorm * 0.7);
      if (preview.water.visible && above < 2.5) {
        mixed.lerp(shore, 0.35);
      }
      if (preview.theme === "coastal" && preview.water.kind !== "none" && above < 9) {
        mixed.lerp(shore, (1 - THREE.MathUtils.smoothstep(above, 1, 9)) * 0.88);
      }
      if (masks) {
        const water = masks.water?.[i] ?? 0;
        const sand = masks.sand?.[i] ?? 0;
        const grass = masks.grass?.[i] ?? 0;
        const rock = masks.rock?.[i] ?? 0;
        const snow = masks.snow?.[i] ?? 0;
        mixed.lerp(shore, (sand / 255) * 0.72);
        mixed.lerp(low, (grass / 255) * 0.55);
        mixed.lerp(grassTint, (grass / 255) * 0.5 + lush * 0.7);
        mixed.lerp(high, (rock / 255) * 0.9);
        mixed.lerp(peak, (snow / 255) * 0.95);
        if (water > 127) mixed.multiplyScalar(0.58);
      }
      if (!urban && preset !== "canyon" && preset !== "plateau") {
        const x = position.getX(i), z = position.getZ(i);
        const patch = (Math.sin(x * 0.026 + Math.sin(z * 0.018) * 2) +
          Math.cos(z * 0.034 - x * 0.012) + Math.sin(x * 0.071 + z * 0.049) * 0.35) / 2.35;
        mixed.lerp(dryGrass, Math.max(0, patch) * 0.17);
      }
      const variation = 0.94 + (((i * 2654435761) >>> 0) % 1000) / 1000 * 0.1;
      colors[i * 3] = mixed.r * variation;
      colors[i * 3 + 1] = mixed.g * variation;
      colors[i * 3 + 2] = mixed.b * variation;
    }
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    if (preview.terrain_material) projectTerrainUV(geometry, preview.terrain_material);
    const material = preview.terrain_material ? pbrMaterial(preview.terrain_material, (item) => this.track(item)) : this.track(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.92,
        metalness: 0.02,
        map: this.track(urban ? this.urbanGroundTexture(size_m) : terrainDetailTexture(size_m)),
        bumpMap: this.terrainBumpTexture(),
        bumpScale: Math.max(0.35, Math.min(2.2, relief_m * 0.005)),
      }),
    );
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    this.terrainGroup.add(mesh);
    if (!hasSeaSurface(preview.water)) {
      const floorY = heights.reduce((lowest, height) => Math.min(lowest, height), Infinity) - 0.5;
      const floorGeometry = this.track(new THREE.PlaneGeometry(size_m * 20, size_m * 20));
      floorGeometry.rotateX(-Math.PI / 2);
      const floorMaterial = this.track(new THREE.MeshStandardMaterial({ color: color(palette.low).multiplyScalar(0.83), roughness: 0.95 }));
      const floor = new THREE.Mesh(floorGeometry, floorMaterial);
      floor.position.y = floorY;
      floor.receiveShadow = true;
      this.terrainGroup.add(floor);
      const apronPositions: number[] = [], apronColors: number[] = [], apronIndices: number[] = [], apronUvs: number[] = [];
      const edges = [
        Array.from({ length: resolution }, (_, i) => i),
        Array.from({ length: resolution }, (_, i) => i * resolution + resolution - 1),
        Array.from({ length: resolution }, (_, i) => (resolution - 1) * resolution + i),
        Array.from({ length: resolution }, (_, i) => i * resolution),
      ];
      const floorColor = color(palette.low).multiplyScalar(0.83);
      for (const edge of edges) {
        const start = apronPositions.length / 3;
        for (let ring = 0; ring <= 24; ring++) {
          const t = ring / 24, blend = THREE.MathUtils.smoothstep(t, 0, 0.6);
          for (const index of edge) {
            const x = position.getX(index), z = position.getZ(index);
            const ax = x * (1 + t * 0.9), az = z * (1 + t * 0.9);
            const wave = Math.sin(ax * 0.028 + Math.cos(az * 0.019)) * Math.cos(az * 0.025);
            const y = THREE.MathUtils.lerp(position.getY(index), floorY, blend) + wave * relief_m * 0.035 * Math.sin(t * Math.PI);
            apronPositions.push(ax, y, az);
            apronUvs.push(ax / size_m, az / size_m);
            mixed.setRGB(colors[index*3], colors[index*3+1], colors[index*3+2])
              .lerp(floorColor, THREE.MathUtils.smoothstep(t, 0, 0.18)).multiplyScalar(1 + wave * t * 0.08);
            apronColors.push(mixed.r, mixed.g, mixed.b);
          }
        }
        for (let ring = 0; ring < 24; ring++) for (let i = 0; i < resolution - 1; i++) {
          const a = start + ring * resolution + i, b = a + resolution;
          apronIndices.push(a, b, a+1, a+1, b, b+1);
        }
      }
      const apron = this.track(new THREE.BufferGeometry());
      apron.setAttribute("position", new THREE.Float32BufferAttribute(apronPositions, 3));
      apron.setAttribute("color", new THREE.Float32BufferAttribute(apronColors, 3));
      apron.setAttribute("uv", new THREE.Float32BufferAttribute(apronUvs, 2));
      apron.setIndex(apronIndices);
      apron.computeVertexNormals();
      const apronMaterial = this.track(new THREE.MeshStandardMaterial({
        vertexColors: true, roughness: 0.95, side: THREE.DoubleSide, map: this.track(terrainDetailTexture(size_m)),
      }));
      const surround = new THREE.Mesh(apron, apronMaterial);
      surround.receiveShadow = true;
      this.terrainGroup.add(surround);
    }
  }

  private urbanGroundTexture(size: number): THREE.Texture {
    const texture = pavingTexture();
    texture.repeat.set(size / 16, size / 16);
    return texture;
  }

  private waterNormalTexture(): THREE.Texture {
    if (this.waterNormal) return this.waterNormal;
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;
    const context = canvas.getContext("2d");
    if (context) {
      const image = context.createImageData(128, 128);
      for (let y = 0; y < 128; y++) {
        for (let x = 0; x < 128; x++) {
          const index = y * 128 + x;
          const u = x / 128 * Math.PI * 2, v = y / 128 * Math.PI * 2;
          const waveX = Math.sin(u * 13 + v * 7 + Math.sin(v * 5) * 2) * 0.5
            + Math.sin(u * 23 - v * 11) * 0.3 + Math.cos(u * 5 + v * 3) * 0.2;
          const waveY = Math.cos(v * 17 + u * 6 + Math.sin(u * 4) * 2) * 0.5
            + Math.cos(v * 27 - u * 9) * 0.3 + Math.sin(v * 7 + u * 2) * 0.2;
          image.data[index * 4] = 128 + waveX * 20;
          image.data[index * 4 + 1] = 128 + waveY * 20;
          image.data[index * 4 + 2] = 255;
          image.data[index * 4 + 3] = 255;
        }
      }
      context.putImageData(image, 0, 0);
    }
    const texture = this.track(new THREE.CanvasTexture(canvas));
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(32, 32);
    texture.colorSpace = THREE.NoColorSpace;
    this.waterNormal = texture;
    return texture;
  }

  private selectionBox(id: string): THREE.Box3 | null {
    const object = this.objectsById.get(id);
    if (object) return this.objectBox(object);
    const water = this.waterGroup.children.find((child) => child.userData.waterId === id);
    return water ? new THREE.Box3().setFromObject(water) : null;
  }

  private waterMaterial(preview: Preview, feature?: WaterFeature): THREE.Material {
    const night = preview.lighting.time_of_day === "night";
    const col = feature?.color ?? (night ? "#12414f" : preview.lighting.neon ? "#1a4652" : "#2f7180");
    return this.material(`water-${col}-${feature?.id ?? "base"}-${feature?.speed ?? 1}-${feature?.roughness ?? 0.2}-${feature?.opacity ?? 0.96}`, () => {
      const material = new THREE.MeshStandardMaterial({
        color: col,
        emissive: night ? "#07222c" : "#04181d",
        emissiveIntensity: 0.35,
        roughness: feature?.roughness ?? 0.2,
        metalness: 0.12,
        transparent: true,
        opacity: feature?.opacity ?? 0.96,
        side: THREE.DoubleSide,
        normalMap: this.waterNormalTexture(),
        normalScale: new THREE.Vector2(0.55, 0.55),
      });
      const horizon = color(preview.lighting.sky_horizon);
      const sun = color(preview.lighting.sun);
      const direction = new THREE.Vector3(...preview.lighting.direction).normalize();
      material.onBeforeCompile = (shader) => {
        shader.uniforms.waterHorizon = { value: horizon };
        shader.uniforms.waterSun = { value: sun };
        shader.uniforms.waterSunDirection = { value: direction };
        shader.uniforms.waterTime = this.waterTime;
        shader.uniforms.waterSpeed = { value: feature?.speed ?? 1 };
        shader.fragmentShader = `uniform vec3 waterHorizon, waterSun, waterSunDirection; uniform float waterTime, waterSpeed;\n` +
          shader.fragmentShader.replace("#include <opaque_fragment>", `
            float rippleWater = sin(vNormalMapUv.x * 17.0 + vNormalMapUv.y * 9.0 - waterTime * waterSpeed * 2.0);
            outgoingLight *= 1.0 + rippleWater * 0.035;
            float fresnelWater = pow(1.0 - max(dot(normal, normalize(vViewPosition)), 0.0), 4.0);
            vec3 reflectedWater = reflect(-normalize(vViewPosition), normal);
            vec3 sunView = normalize(mat3(viewMatrix) * waterSunDirection);
            float glitter = pow(max(dot(reflectedWater, sunView), 0.0), 150.0);
            outgoingLight = mix(outgoingLight, waterHorizon, fresnelWater * 0.42);
            outgoingLight += waterSun * glitter * 0.65;
            #include <opaque_fragment>
          `);
      };
      return material;
    });
  }

  private buildWater(preview: Preview) {
    if (!preview.water.visible) return;
    const size = preview.terrain.size_m;
    const material = this.waterMaterial(preview);
    if (hasSeaSurface(preview.water)) {
      const geometry = this.track(new THREE.PlaneGeometry(size * 12.0, size * 12.0));
      geometry.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.y = preview.water.level_m + 0.2;
      mesh.receiveShadow = true;
      this.waterGroup.add(mesh);
      this.buildShoreline(preview);
    }

    for (const body of preview.water.bodies ?? []) {
      if (body.kind !== "lake") continue;
      const lakeGeometry = this.track(new THREE.CircleGeometry(body.radius_m, 64));
      lakeGeometry.rotateX(-Math.PI / 2);
      const lake = new THREE.Mesh(lakeGeometry, material);
      lake.position.set(body.center[0], body.level_m + 0.2, body.center[1]);
      lake.receiveShadow = true;
      this.waterGroup.add(lake);
    }
  }

  private buildShoreline(preview: Preview) {
    const { resolution: n, size_m: size, heights } = preview.terrain;
    const level = preview.water.level_m;
    const positions: number[] = [], colors: number[] = [];
    const foam = color("#c8e4d9"), shallow = color("#429e9b");
    const point = (index: number): [number, number, number] => [
      (index % n / (n - 1) - 0.5) * size, heights[index],
      (Math.floor(index / n) / (n - 1) - 0.5) * size,
    ];
    const triangle = (indices: number[]) => {
      const vertices = indices.map(point), crossings: [number, number][] = [];
      for (let i = 0; i < 3; i++) {
        const a = vertices[i], b = vertices[(i + 1) % 3];
        if ((a[1] < level) === (b[1] < level)) continue;
        const t = (level - a[1]) / (b[1] - a[1]);
        crossings.push([THREE.MathUtils.lerp(a[0], b[0], t), THREE.MathUtils.lerp(a[2], b[2], t)]);
      }
      if (crossings.length !== 2) return;
      const [a, b] = crossings, length = Math.hypot(b[0]-a[0], b[1]-a[1]);
      if (length < 0.01) return;
      const dx = (b[1]-a[1]) / length * size * 0.0018, dz = -(b[0]-a[0]) / length * size * 0.0018;
      const add = (x: number, z: number, tint: THREE.Color) => {
        positions.push(x, level + 0.24, z);
        colors.push(tint.r, tint.g, tint.b);
      };
      for (const sign of [-1, 1]) {
        add(a[0], a[1], foam); add(b[0], b[1], foam); add(a[0]+dx*sign, a[1]+dz*sign, shallow);
        add(a[0]+dx*sign, a[1]+dz*sign, shallow); add(b[0], b[1], foam);
        add(b[0]+dx*sign, b[1]+dz*sign, shallow);
      }
    };
    for (let z = 0; z < n - 1; z++) for (let x = 0; x < n - 1; x++) {
      const a = z*n+x;
      triangle([a, a+n, a+1]);
      triangle([a+1, a+n, a+n+1]);
    }
    if (!positions.length) return;
    const geometry = this.track(new THREE.BufferGeometry());
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    const material = this.track(new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, opacity: 0.48, depthWrite: false, side: THREE.DoubleSide,
    }));
    this.waterGroup.add(new THREE.Mesh(geometry, material));
  }

  private buildRoads(roads: Road[], preview: Preview) {
    const pavement = this.material("pavement", () => new THREE.MeshStandardMaterial({
      color: preview.lighting.time_of_day === "night" ? "#52606a" : "#777873",
      roughness: 0.86, side: THREE.DoubleSide,
    }));
    const asphalt = this.material("asphalt", () =>
      new THREE.MeshStandardMaterial({
        color: preview.lighting.time_of_day === "night" ? "#252d37" : "#333436",
        roughness: 0.72,
        metalness: 0.08,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );
    const lineColor = preview.lighting.time_of_day === "night" ? "#a8b6c0" : "#dbce9f";
    const centre = this.material(`road-line-${lineColor}`, () =>
      new THREE.MeshBasicMaterial({
        color: lineColor,
        transparent: true,
        opacity: 0.8,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
    );
    const markings: number[] = [];
    const addMark = (a: THREE.Vector3, b: THREE.Vector3, nx: number, nz: number, width: number) => {
      const x = nx * width / 2, z = nz * width / 2;
      markings.push(a.x-x,a.y,a.z-z, a.x+x,a.y,a.z+z, b.x+x,b.y,b.z+z,
        a.x-x,a.y,a.z-z, b.x+x,b.y,b.z+z, b.x-x,b.y,b.z-z);
    };
    for (const road of roads) {
      if (road.points.length < 2) continue;
      this.roadGroup.add(this.buildRibbon(road.points, road.width_m + 3.6, pavement, 0.20, false));
      const ribbon = this.buildRibbon(road.points, road.width_m, asphalt, 0.28, false);
      this.roadGroup.add(ribbon);
      for (let i = 1; i < road.points.length; i++) {
        const p = road.points[i - 1], q = road.points[i];
        const dx = q[0] - p[0], dz = q[2] - p[2], length = Math.hypot(dx, dz);
        if (length < 0.01) continue;
        const nx = -dz / length, nz = dx / length;
        const at = (t: number, offset: number) => new THREE.Vector3(
          p[0] + dx * t + nx * offset, p[1] + (q[1] - p[1]) * t + 0.36, p[2] + dz * t + nz * offset,
        );
        for (const side of [-1, 1]) {
          const offset = side * road.width_m * 0.43;
          addMark(at(0, offset), at(1, offset), nx, nz, 0.22);
        }
        const count = Math.max(1, Math.round(length / 9));
        for (let dash = 0; dash < count; dash++) {
          addMark(at((dash + 0.18) / count, 0), at((dash + 0.65) / count, 0), nx, nz, 0.28);
        }
      }
    }
    if (markings.length) {
      const geometry = this.track(new THREE.BufferGeometry());
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(markings, 3));
      this.roadGroup.add(new THREE.Mesh(geometry, centre));
    }
  }

  private buildRivers(rivers: Road[]) {
    const preview = this.preview;
    if (!preview) return;
    const material = this.waterMaterial(preview);
    for (const river of rivers) {
      if (preview.hidden_water_ids?.includes(river.id) || preview.water_features?.some((f) => f.id === river.id)) continue;
      if (river.points.length < 2) continue;
      const mesh = this.buildRibbon(river.points, river.width_m, material, 0.3, false);
      mesh.userData.waterId = river.id;
      this.waterGroup.add(mesh);
    }
  }

  private buildWaterFeatures(preview: Preview) {
    for (const feature of preview.water_features ?? []) {
      const { positions, indices } = waterGeometry(feature);
      const geometry = this.track(new THREE.BufferGeometry());
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      const uv: number[] = [];
      const distances = [0];
      for (let i = 1; i < feature.points.length; i++) {
        const a = feature.points[i - 1], b = feature.points[i];
        distances.push(distances[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
      }
      for (let i = 0; i < positions.length / 3; i++) {
        if (feature.kind === "surface") uv.push(positions[i * 3] * 0.005, positions[i * 3 + 2] * 0.005);
        else {
          const n = feature.points.length * 2, vertex = i % n;
          uv.push((vertex % 2) * feature.width * 0.005, distances[Math.floor(vertex / 2)] * 0.005);
        }
      }
      geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
      geometry.setIndex(indices);
      geometry.computeVertexNormals();
      const mesh = new THREE.Mesh(geometry, this.waterMaterial(preview, feature));
      mesh.userData.waterId = feature.id;
      mesh.receiveShadow = true;
      this.waterGroup.add(mesh);
      const particles: number[] = [], path = feature.points;
      if (feature.kind === "waterfall") {
        const p = path[path.length - 1];
        for (let i = 0; i < Math.round(feature.splash * 90); i++) {
          const angle = i * 2.399963, r = (i % 13) / 13 * feature.width * 0.5;
          particles.push(p[0] + Math.cos(angle) * r, p[1] + (i % 7) * feature.splash * 0.12, p[2] + Math.sin(angle) * r);
        }
      } else if (feature.kind === "river") {
        for (let j = 1; j < path.length; j++) {
          const a = path[j - 1], b = path[j], dx = b[0] - a[0], dz = b[2] - a[2], len = Math.hypot(dx, dz) || 1;
          const count = Math.min(60, Math.round(len * feature.foam));
          for (let i = 0; i < count; i++) {
            const t = (i + 0.5) / count, side = (i % 2 ? 1 : -1) * feature.width * (0.4 + (i % 5) * 0.02);
            particles.push(a[0] + dx * t - dz / len * side, a[1] + (b[1] - a[1]) * t + 0.08, a[2] + dz * t + dx / len * side);
          }
        }
      } else {
        const [a, b] = path, angle = Math.atan2(b[2] - a[2], b[0] - a[0]), length = Math.hypot(b[0] - a[0], b[2] - a[2]);
        for (let i = 0; i < Math.round(feature.foam * 100); i++) {
          const t = i * 2.399963, x = Math.cos(t) * length, z = Math.sin(t) * feature.width / 2;
          particles.push(a[0] + x * Math.cos(angle) - z * Math.sin(angle), a[1] + 0.08,
            a[2] + x * Math.sin(angle) + z * Math.cos(angle));
        }
      }
      if (particles.length) {
        const g = this.track(new THREE.BufferGeometry());
        g.setAttribute("position", new THREE.Float32BufferAttribute(particles, 3));
        const m = this.track(new THREE.PointsMaterial({ color: "#d4f5ed", size: 0.24, transparent: true, opacity: 0.65, depthWrite: false }));
        const points = new THREE.Points(g, m);
        if (feature.kind === "waterfall") {
          points.userData.splash = { base: Float32Array.from(particles), strength: feature.splash };
        }
        this.waterEffects.push(points);
        this.waterGroup.add(points);
      }
    }
  }

  private buildRibbon(
    points: [number, number, number][],
    width: number,
    material: THREE.Material,
    yOffset: number,
    simplified: boolean,
  ): THREE.Mesh {
    const positions: number[] = [];
    const uv: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i < points.length; i++) {
      const previous = points[Math.max(0, i - 1)];
      const next = points[Math.min(points.length - 1, i + 1)];
      const dx = next[0] - previous[0];
      const dz = next[2] - previous[2];
      const length = Math.hypot(dx, dz) || 1;
      const nx = -dz / length;
      const nz = dx / length;
      const half = width / 2;
      const point = points[i];
      positions.push(point[0] + nx * half, point[1] + yOffset, point[2] + nz * half);
      positions.push(point[0] - nx * half, point[1] + yOffset, point[2] - nz * half);
      uv.push(0, i * 0.1, 1, i * 0.1);
    }
    for (let i = 0; i < points.length - 1; i++) {
      const a = i * 2;
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    const geometry = this.track(new THREE.BufferGeometry());
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = !simplified;
    return mesh;
  }

  private mergeGeometry(
    target: MergedBuffers,
    geometry: THREE.BufferGeometry,
    matrix: THREE.Matrix4,
    objectId: string,
    windHeight?: number,
  ) {
    const position = geometry.getAttribute("position") as THREE.BufferAttribute;
    const normal = geometry.getAttribute("normal") as THREE.BufferAttribute;
    const colour = geometry.getAttribute("color") as THREE.BufferAttribute;
    const normalMatrix = new THREE.Matrix3().getNormalMatrix(matrix);
    const point = new THREE.Vector3();
    const direction = new THREE.Vector3();
    target.ranges.push({ start: target.positions.length / 9, count: position.count / 3, id: objectId });
    for (let index = 0; index < position.count; index++) {
      if (windHeight && target.windWeights) {
        target.windWeights.push(Math.max(0, Math.min(1, position.getY(index) / windHeight)) ** 1.5);
      }
      point.fromBufferAttribute(position as THREE.BufferAttribute, index).applyMatrix4(matrix);
      direction.fromBufferAttribute(normal as THREE.BufferAttribute, index).applyMatrix3(normalMatrix).normalize();
      target.positions.push(point.x, point.y, point.z);
      target.normals.push(direction.x, direction.y, direction.z);
      target.colors.push(colour.getX(index), colour.getY(index), colour.getZ(index));
    }
    geometry.dispose();
  }

  private buildObjects(objects: SceneObject[], preview: Preview) {
    this.buildBuildingSites(objects, preview);
    this.buildContactShadows(objects, preview);
    this.objectsById.clear();
    const buckets = new Map<string, MergedBuffers>();
    const glow: MergedBuffers = { positions: [], normals: [], colors: [], ranges: [] };
    for (const object of objects) {
      this.objectsById.set(object.id, object);
      const built = buildAssetGeometry(object);
      const matrix = new THREE.Matrix4().makeRotationY(object.rotation_y);
      matrix.setPosition(object.position[0], object.position[1], object.position[2]);
      if (built.solid) {
        if (object.material) {
          projectGeometry(built.solid, object.size, object.material);
          const material = pbrMaterial(object.material, (item) => {
            this.objectDisposables.push(item);
            return item;
          });
          const mesh = new THREE.Mesh(this.track(built.solid), material);
          mesh.applyMatrix4(matrix);
          mesh.castShadow = mesh.receiveShadow = true;
          this.pickRanges.set(mesh, [{ start: 0, count: built.solid.getAttribute("position").count / 3, id: object.id }]);
          this.objectGroup.add(mesh);
        } else {
          const target = buckets.get(built.bucket) ?? { positions: [], normals: [], colors: [], ranges: [] };
          if (built.bucket === "foliage") target.windWeights ??= [];
          buckets.set(built.bucket, target);
          this.mergeGeometry(target, built.solid, matrix, object.id, built.bucket === "foliage" ? object.size[1] : undefined);
        }
      }
      if (built.glow) this.mergeGeometry(glow, built.glow, matrix, object.id);
    }

    const materials: Record<string, THREE.MeshStandardMaterial> = {
      structure: this.material("structure", () =>
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.2 }),
      ) as THREE.MeshStandardMaterial,
      metal: this.material("metal", () =>
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.55 }),
      ) as THREE.MeshStandardMaterial,
      foliage: this.material("foliage", () => {
        const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0, side: THREE.DoubleSide });
        material.onBeforeCompile = (shader) => {
          shader.uniforms.uWindTime = this.foliageWind.time;
          shader.uniforms.uWindStrength = this.foliageWind.strength;
          shader.uniforms.uWindDirection = this.foliageWind.direction;
          shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>
            attribute float windWeight;
            uniform float uWindTime;
            uniform float uWindStrength;
            uniform vec2 uWindDirection;`)
            .replace("#include <begin_vertex>", `#include <begin_vertex>
              float gust = sin(uWindTime * 1.7 + position.x * 0.13 + position.z * 0.09)
                + 0.35 * sin(uWindTime * 3.1 + position.z * 0.4);
              transformed.xz += uWindDirection * gust * uWindStrength * windWeight * 0.22;`);
        };
        return material;
      }) as THREE.MeshStandardMaterial,
      wood: this.material("wood", () =>
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.04 }),
      ) as THREE.MeshStandardMaterial,
    };

    for (const [bucket, data] of buckets) {
      if (!data.positions.length) continue;
      const geometry = this.track(new THREE.BufferGeometry());
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(data.positions, 3));
      geometry.setAttribute("normal", new THREE.Float32BufferAttribute(data.normals, 3));
      geometry.setAttribute("color", new THREE.Float32BufferAttribute(data.colors, 3));
      if (data.windWeights) geometry.setAttribute("windWeight", new THREE.Float32BufferAttribute(data.windWeights, 1));
      geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry, materials[bucket] ?? materials.structure);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.kind = bucket;
      this.pickRanges.set(mesh, data.ranges);
      this.objectGroup.add(mesh);
    }

    this.buildLightPoints(objects, preview);

    if (glow.positions.length) {
      const geometry = this.track(new THREE.BufferGeometry());
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(glow.positions, 3));
      geometry.setAttribute("normal", new THREE.Float32BufferAttribute(glow.normals, 3));
      geometry.setAttribute("color", new THREE.Float32BufferAttribute(glow.colors, 3));
      geometry.computeBoundingSphere();
      const material = this.material("asset-glow", () =>
        new THREE.MeshBasicMaterial({
          vertexColors: true,
            color: preview.lighting.neon ? new THREE.Color(1.65, 1.65, 1.65) : new THREE.Color(1, 1, 1),
            toneMapped: !!preview.lighting.neon,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: preview.lighting.time_of_day === "day" ? 0.82 : 1.0,
        }),
      );
      const mesh = new THREE.Mesh(geometry, material);
      mesh.userData.kind = "glow";
      this.pickRanges.set(mesh, glow.ranges);
      this.objectGroup.add(mesh);
    }
  }

  private buildContactShadows(objects: SceneObject[], preview: Preview) {
    if (!objects.length) return;
    const positions: number[] = [], colors: number[] = [], indices: number[] = [];
    for (const object of objects) {
      const patch = contactShadowVertices(object, preview.terrain);
      const offset = positions.length / 3;
      positions.push(...patch.positions);
      colors.push(...patch.colors);
      for (const index of patch.indices) indices.push(index + offset);
    }
    const geometry = this.track(new THREE.BufferGeometry());
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 4));
    geometry.setIndex(indices);
    const material = this.material("contact-shadows", () => new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
      polygonOffset: true, polygonOffsetFactor: -1,
    }));
    this.objectGroup.add(new THREE.Mesh(geometry, material));
  }

  private buildBuildingSites(objects: SceneObject[], preview: Preview) {
    const buildings = objects.filter((object) => object.kind === "building");
    if (!buildings.length) return;
    const heightAt = (x: number, z: number) => groundHeight(preview.terrain, x, z);
    const paving = { positions: [] as number[], uvs: [] as number[], indices: [] as number[] };
    const curbs = { positions: [] as number[], uvs: [] as number[], indices: [] as number[] };
    const beds = { positions: [] as number[], uvs: [] as number[], indices: [] as number[] };
    const shrubs: { x: number; y: number; z: number; scale: number; tint: THREE.Color }[] = [];
    const random = mulberry32(4817);
    const patch = (corners: [number, number][], surface = paving, elevation = 0.16) => {
      const { positions, uvs, indices } = surface;
      const start = positions.length / 3;
      for (let row = 0; row <= 4; row++) for (let col = 0; col <= 4; col++) {
        const u = col / 4, v = row / 4;
        const x = THREE.MathUtils.lerp(THREE.MathUtils.lerp(corners[0][0], corners[1][0], u),
          THREE.MathUtils.lerp(corners[3][0], corners[2][0], u), v);
        const z = THREE.MathUtils.lerp(THREE.MathUtils.lerp(corners[0][1], corners[1][1], u),
          THREE.MathUtils.lerp(corners[3][1], corners[2][1], u), v);
        positions.push(x, heightAt(x, z) + elevation, z);
        uvs.push(x / 5, z / 5);
      }
      for (let row = 0; row < 4; row++) for (let col = 0; col < 4; col++) {
        const a = start + row * 5 + col;
        indices.push(a, a+5, a+1, a+1, a+5, a+6);
      }
    };
    for (const object of buildings) {
      const [x, , z] = object.position, [w, , d] = object.size;
      const c = Math.cos(object.rotation_y), s = Math.sin(object.rotation_y);
      const margin = Math.max(1.8, Math.min(4, Math.min(w, d) * 0.18));
      const hw = w / 2 + margin, hd = d / 2 + margin, edge = 0.28;
      const localPatch = (x0: number, z0: number, x1: number, z1: number, surface = paving, elevation = 0.16) =>
        patch([[x0,z0],[x1,z0],[x1,z1],[x0,z1]].map(([u,v]) => [x+u*c+v*s, z-u*s+v*c]), surface, elevation);
      localPatch(-hw, -hd, hw, hd);
      // Leave a pedestrian opening in the front curb.
      localPatch(-hw, -hd, hw, -hd+edge, curbs, 0.27);
      localPatch(-hw, -hd+edge, -hw+edge, hd-edge, curbs, 0.27);
      localPatch(hw-edge, -hd+edge, hw, hd-edge, curbs, 0.27);
      const opening = Math.min(2.2, w * 0.2);
      localPatch(-hw, hd-edge, -opening, hd, curbs, 0.27);
      localPatch(opening, hd-edge, hw, hd, curbs, 0.27);
      const frontX = x + s * hd, frontZ = z + c * hd;
      if (margin >= 2.2) for (const side of [-1, 1]) {
        const centre = side * w * 0.32, bedHalf = Math.min(w * 0.12, 2.1);
        const near = d / 2 + 0.32, far = hd - 0.46;
        localPatch(centre-bedHalf, near, centre+bedHalf, far, curbs, 0.24);
        localPatch(centre-bedHalf+0.14, near+0.14, centre+bedHalf-0.14, far-0.14, beds, 0.26);
        for (let i = 0; i < 3; i++) {
          const u = centre + (i-1) * bedHalf * 0.52, v = (near+far) / 2;
          const sx = x + u*c + v*s, sz = z - u*s + v*c;
          shrubs.push({ x: sx, y: heightAt(sx, sz) + 0.28, z: sz, scale: Math.min(0.8, margin * 0.23) * (0.85 + random()*0.2),
            tint: color(["#547449", "#708b54", "#486a45"][Math.floor(random()*3)]) });
        }
      }
      let nearest: [number, number, number] = [Infinity, 0, 0];
      for (const road of preview.roads) for (let i = 1; i < road.points.length; i++) {
        const p = road.points[i-1], q = road.points[i];
        const dx = q[0]-p[0], dz = q[2]-p[2];
        const t = THREE.MathUtils.clamp(((frontX-p[0])*dx + (frontZ-p[2])*dz) / (dx*dx+dz*dz || 1), 0, 1);
        const rx = p[0]+t*dx, rz = p[2]+t*dz, distance = Math.hypot(rx-frontX, rz-frontZ);
        if (distance < nearest[0]) nearest = [distance, rx, rz];
      }
      if (nearest[0] < 65 && nearest[0] > 2) {
        const dx = (nearest[1]-frontX)/nearest[0], dz = (nearest[2]-frontZ)/nearest[0];
        patch([[frontX-dz,frontZ+dx],[frontX+dz,frontZ-dx],
          [nearest[1]+dz,nearest[2]-dx],[nearest[1]-dz,nearest[2]+dx]]);
      }
    }
    const surfaceMesh = (surface: typeof paving, material: THREE.Material) => {
      if (!surface.positions.length) return;
      const geometry = this.track(new THREE.BufferGeometry());
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(surface.positions, 3));
      geometry.setAttribute("uv", new THREE.Float32BufferAttribute(surface.uvs, 2));
      geometry.setIndex(surface.indices);
      geometry.computeVertexNormals();
      const mesh = new THREE.Mesh(geometry, material);
      mesh.receiveShadow = true;
      this.objectGroup.add(mesh);
    };
    const material = this.material("building-paving", () => new THREE.MeshStandardMaterial({
      color: preview.theme === "coastal" ? "#b4a28d" : "#69717a", map: this.track(pavingTexture()),
      roughness: 0.88, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1,
    }));
    surfaceMesh(paving, material);
    surfaceMesh(curbs, this.material("building-curbs", () => new THREE.MeshStandardMaterial({
      color: "#a49e90", roughness: 0.93, side: THREE.DoubleSide,
    })));
    surfaceMesh(beds, this.material("building-beds", () => new THREE.MeshStandardMaterial({
      color: "#50483a", roughness: 1, side: THREE.DoubleSide,
    })));
    if (!shrubs.length) return;
    const shrubGeometry = this.track(new THREE.IcosahedronGeometry(1, 1));
    const shrubMaterial = this.track(new THREE.MeshStandardMaterial({ roughness: 0.95 }));
    const planting = this.track(new THREE.InstancedMesh(shrubGeometry, shrubMaterial, shrubs.length));
    const transform = new THREE.Object3D();
    shrubs.forEach((shrub, index) => {
      transform.position.set(shrub.x, shrub.y, shrub.z);
      transform.rotation.y = random() * Math.PI * 2;
      transform.scale.set(shrub.scale, shrub.scale * 0.75, shrub.scale * 0.85);
      transform.updateMatrix();
      planting.setMatrixAt(index, transform.matrix);
      planting.setColorAt(index, shrub.tint);
    });
    planting.castShadow = true;
    planting.receiveShadow = true;
    this.objectGroup.add(planting);
  }

  private buildLightPoints(objects: SceneObject[], preview: Preview) {
    const night = preview.lighting.time_of_day === "night" || preview.lighting.time_of_day === "dusk";
    const lights = objects.filter((object) => {
      const archetype = object.asset?.archetype;
      return (
        object.kind === "streetlight" ||
        object.kind === "vehicle" ||
        archetype === "neon_sign" ||
        archetype === "billboard" ||
        archetype === "antenna" ||
        archetype === "vending_machine"
      );
    });
    if (!lights.length) return;
    const positions = new Float32Array(lights.length * 3);
    const colours = new Float32Array(lights.length * 3);
    lights.forEach((object, index) => {
      const archetype = object.asset?.archetype;
      const offset =
        object.kind === "streetlight"
          ? object.size[1] * 0.82
          : object.kind === "vehicle"
            ? object.size[1] * 0.32
            : archetype === "antenna"
              ? object.size[1] * 0.97
              : archetype === "vending_machine"
                ? object.size[1] * 0.55
                : object.size[1] * 0.62;
      positions[index * 3] = object.position[0];
      positions[index * 3 + 1] = object.position[1] + offset;
      positions[index * 3 + 2] = object.position[2];
      const tint = new THREE.Color(object.kind === "vehicle" ? "#ffe6b0" : object.accent);
      colours[index * 3] = tint.r;
      colours[index * 3 + 1] = tint.g;
      colours[index * 3 + 2] = tint.b;
    });
    const geometry = this.track(new THREE.BufferGeometry());
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.BufferAttribute(colours, 3));
    const material = this.track(
      new THREE.PointsMaterial({
        map: this.glowTexture(),
        vertexColors: true,
        size: Math.max(2, Math.min(6, preview.terrain.size_m * 0.006)),
        sizeAttenuation: true,
        transparent: true,
        opacity: night ? 0.9 : 0.32,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    this.objectGroup.add(points);

    if (night) {
      const positions: number[] = [], colors: number[] = [];
      const warm = color("#ffc58a"), cool = color("#74cfff");
      for (const [index, object] of lights.entries()) {
        if (object.kind !== "streetlight") continue;
        const strength = preview.lighting.time_of_day === "dusk" ? 0.055 : 0.16;
        const tint = (preview.lighting.neon && index % 3 === 0 ? cool : warm).clone().multiplyScalar(strength);
        const [x, y, z] = object.position;
        const radius = Math.max(3, Math.min(8, object.size[1] * 0.65));
        for (let i = 0; i < 12; i++) {
          const a = i / 12 * Math.PI * 2, b = (i + 1) / 12 * Math.PI * 2;
          positions.push(x,y+0.42,z, x+Math.cos(a)*radius,y+0.42,z+Math.sin(a)*radius,
            x+Math.cos(b)*radius,y+0.42,z+Math.sin(b)*radius);
          colors.push(tint.r,tint.g,tint.b, 0,0,0, 0,0,0);
        }
      }
      if (positions.length) {
        const pools = this.track(new THREE.BufferGeometry());
        pools.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
        pools.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
        const poolMaterial = this.material("street-light-pools", () => new THREE.MeshBasicMaterial({
          vertexColors: true, transparent: true, blending: THREE.AdditiveBlending,
          depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
        }));
        this.objectGroup.add(new THREE.Mesh(pools, poolMaterial));
      }
    }
  }

  private buildWeather(preview: Preview) {
    if (!preview.lighting.rain && !preview.atmosphere) return;
    const size = preview.terrain.size_m;
    const count = 1800;
    const positions = new Float32Array(count * 3);
    const rand = mulberry32(preview.terrain.seed + 71);
    for (let index = 0; index < count; index++) {
      positions[index * 3] = (rand() - 0.5) * size * 1.3;
      positions[index * 3 + 1] = rand() * size * 0.5;
      positions[index * 3 + 2] = (rand() - 0.5) * size * 1.3;
    }
    const geometry = this.track(new THREE.BufferGeometry());
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const material = this.track(
      new THREE.PointsMaterial({
        color: 0xb8d4e8,
        size: Math.max(1.5, size * 0.003),
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        sizeAttenuation: true,
      }),
    );
    material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace("#include <map_particle_fragment>", `
        #include <map_particle_fragment>
        vec2 streak = gl_PointCoord - vec2(0.5);
        diffuseColor.a *= (1.0 - smoothstep(0.03, 0.16, abs(streak.x + streak.y * 0.16)))
          * (1.0 - smoothstep(0.25, 0.5, abs(streak.y)));
      `);
    };
    this.rain = new THREE.Points(geometry, material);
    this.rain.frustumCulled = false;
    this.rainSpan = size * 0.5;
    this.objectGroup.add(this.rain);
  }

  private glowTexture(): THREE.Texture {
    const existing = this.materialCache.get("glow-texture");
    if (existing) return existing as unknown as THREE.Texture;
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const context = canvas.getContext("2d");
    if (context) {
      const gradient = context.createRadialGradient(32, 32, 1, 32, 32, 31);
      gradient.addColorStop(0, "rgba(255,255,255,1)");
      gradient.addColorStop(0.35, "rgba(255,255,255,0.55)");
      gradient.addColorStop(1, "rgba(255,255,255,0)");
      context.fillStyle = gradient;
      context.fillRect(0, 0, 64, 64);
    }
    const texture = this.track(new THREE.CanvasTexture(canvas));
    this.materialCache.set("glow-texture", texture as unknown as THREE.Material);
    return texture;
  }

  // ------------------------------------------------------------------ interaction
  private onPointerDown = (event: PointerEvent) => {
    this.pointerStart = { x: event.clientX, y: event.clientY };
  };

  private onPointerUp = (event: PointerEvent) => {
    if (this.walker) return;
    const distance = Math.hypot(event.clientX - this.pointerStart.x, event.clientY - this.pointerStart.y);
    if (distance > 6) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const pickable = [...this.objectGroup.children, ...this.waterGroup.children].filter((child) =>
      this.pickRanges.has(child as THREE.Mesh) || child.userData.objectId || child.userData.waterId);
    const hits = this.raycaster.intersectObjects(pickable, false);
    let found: string | null = null;
    for (const hit of hits) {
      const ranges = this.pickRanges.get(hit.object as THREE.Mesh);
      if (ranges && hit.faceIndex != null) {
        const range = ranges.find(
          (item) => hit.faceIndex! >= item.start && hit.faceIndex! < item.start + item.count,
        );
        if (range) {
          found = range.id;
          break;
        }
      }
      if (hit.object.userData.objectId) {
        found = hit.object.userData.objectId as string;
        break;
      }
      if (hit.object.userData.waterId) {
        found = hit.object.userData.waterId as string;
        break;
      }
    }
    this.callbacks.onSelect(found);
    this.setSelection(found);
  };

  // ------------------------------------------------------------------ loop
  private resize = () => {
    const width = this.container.clientWidth || 1;
    const height = this.container.clientHeight || 1;
    this.renderer.setSize(width, height, false);
    this.composer?.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  };

  private animate = () => {
    if (this.disposed) return;
    const delta = Math.min(0.05, this.clock.getDelta());
    // Modal editors cover the viewport. Release the GPU while their controls are in use.
    if (document.querySelector("dialog[open]")) return;
    const track = this.preview?.atmosphere;
    if (track?.playing) {
      this.atmosphereElapsed += delta;
      this.atmosphereUpdate += delta;
      if (this.atmosphereUpdate >= 0.1) {
        const cursor = (track.cursor + this.atmosphereElapsed / track.duration) % 1;
        const settings = sampleAtmosphere(track, cursor);
        this.applyLiveAtmosphere(this.walker && this.cycleTime ? { ...settings, hour: this.playTime * 24 } : settings);
        this.atmosphereUpdate = 0;
        if (Math.floor(this.atmosphereElapsed * 10) % 10 === 0) this.renderer.shadowMap.needsUpdate = true;
      }
    }
    this.waterTime.value += delta;
    for (let i = 0; i < this.waterEffects.length; i++) {
      const effect = this.waterEffects[i], material = effect.material as THREE.PointsMaterial;
      material.opacity = 0.55 + Math.sin(this.waterTime.value * 2 + i) * 0.15;
      const splash = effect.userData.splash as { base: Float32Array; strength: number } | undefined;
      if (splash) {
        const attribute = effect.geometry.getAttribute("position") as THREE.BufferAttribute;
        for (let j = 0; j < attribute.count; j++) {
          const phase = (this.waterTime.value * 0.8 + j * 0.618) % 1;
          attribute.setY(j, splash.base[j * 3 + 1] + Math.sin(phase * Math.PI) * splash.strength * 0.7);
        }
        attribute.needsUpdate = true;
      }
    }
    const wind = this.liveAtmosphere?.wind ?? this.preview?.wind;
    this.foliageWind.time.value += delta * (wind?.speed ?? 1);
    this.foliageWind.strength.value = wind?.strength ?? 0.35;
    const windAngle = (wind?.direction ?? 35) * Math.PI / 180;
    this.foliageWind.direction.value.set(Math.cos(windAngle), Math.sin(windAngle));
    const sky = this.skyGroup.children[0];
    if (sky instanceof THREE.Mesh && sky.material instanceof THREE.ShaderMaterial && sky.material.uniforms.cloudTime) {
      sky.material.uniforms.cloudTime.value += delta * (wind?.speed ?? 1);
      (sky.material.uniforms.cloudWind.value as THREE.Vector2).set(
        Math.cos(windAngle) * (wind?.strength ?? 0.35), Math.sin(windAngle) * (wind?.strength ?? 0.35));
    }
    if (this.waterNormal) {
      this.waterNormal.offset.x += delta * 0.015;
      this.waterNormal.offset.y += delta * 0.008;
    }
    if (this.rain && this.rainSpan > 0) {
      const attribute = this.rain.geometry.getAttribute("position") as THREE.BufferAttribute;
      const array = attribute.array as Float32Array;
      const drift = (wind?.strength ?? 0.35) * Math.cos((wind?.direction ?? 35) * Math.PI / 180);
      for (let index = 0; index < array.length; index += 3) {
        array[index] += delta * this.rainSpan * drift * 0.12;
        array[index + 1] -= delta * this.rainSpan * 0.9;
        if (array[index + 1] < 0) array[index + 1] += this.rainSpan;
        const limit = this.bounds.size * 0.65;
        if (array[index] > limit) array[index] -= limit * 2;
        if (array[index] < -limit) array[index] += limit * 2;
      }
      attribute.needsUpdate = true;
    }
    if (this.walker) {
      if (this.cycleTime) this.playTime = (this.playTime + delta / 240) % 1;
      this.updateWalker(delta);
      if (performance.now() - this.lastPlayShadow > 1000) {
        this.updatePlayLighting();
        this.renderer.shadowMap.needsUpdate = true;
        this.lastPlayShadow = performance.now();
      }
    }
    else this.controls.update();
    this.renderer.info.reset();
    if (this.preview?.lighting.neon && this.preview.lighting.time_of_day === "night") {
      if (!this.composer) {
        this.composer = new EffectComposer(this.renderer);
        this.composer.setPixelRatio(Math.min(this.renderer.getPixelRatio(), 1));
        this.composer.addPass(new RenderPass(this.scene, this.camera));
        this.bloom = new UnrealBloomPass(new THREE.Vector2(this.container.clientWidth, this.container.clientHeight), 0.42, 0.45, 0.48);
        this.composer.addPass(this.bloom);
        this.output = new OutputPass();
        this.composer.addPass(this.output);
        this.composer.setSize(this.container.clientWidth, this.container.clientHeight);
      }
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    this.frames += 1;
    const now = performance.now();
    if (now - this.lastStats > 700) {
      const fps = (this.frames * 1000) / (now - this.lastStats);
      this.frames = 0;
      this.lastStats = now;
      this.callbacks.onStats({
        fps: Math.round(fps),
        triangles: this.renderer.info.render.triangles,
        calls: this.renderer.info.render.calls,
        objects: this.preview?.stats.object_count ?? 0,
      });
    }
  };
}
