import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { Preview, Road, SceneObject } from "../types";
import { buildAssetGeometry } from "./assets";
import { sameEnvironment } from "./environment";

export interface ViewportStats {
  fps: number;
  triangles: number;
  calls: number;
  objects: number;
}

interface Callbacks {
  onSelect: (id: string | null) => void;
  onStats: (stats: ViewportStats) => void;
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
  private objectsById = new Map<string, SceneObject>();
  private pickRanges = new Map<THREE.Mesh, Array<{ start: number; count: number; id: string }>>();
  private materialCache = new Map<string, THREE.Material>();
  private waterNormal: THREE.Texture | null = null;
  private rain: THREE.Points | null = null;
  private rainSpan = 0;
  private clock = new THREE.Clock();

  private frames = 0;
  private lastStats = performance.now();
  private resizeObserver: ResizeObserver;
  private bounds = { size: 800, relief: 100, water: 0 };

  constructor(container: HTMLElement, callbacks: Callbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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
    if (this.preview && sameEnvironment(this.preview, preview)) {
      this.preview = preview;
      this.clearObjects();
      this.buildObjects(preview.objects, preview);
      this.buildWeather(preview);
      if (this.selectedId) this.setSelection(this.selectedId);
      return;
    }
    this.preview = preview;
    this.clearScene();
    this.bounds = {
      size: preview.terrain.size_m,
      relief: Math.max(1, preview.terrain.relief_m),
      water: preview.terrain.water_level_m,
    };
    this.applyAtmosphere(preview);
    this.buildSky(preview);
    this.buildTerrain(preview);
    this.buildWater(preview);
    this.buildRoads(preview.roads, preview);
    this.buildRivers(preview.rivers);
    this.buildObjects(preview.objects, preview);
    this.buildWeather(preview);
    this.resetView();
    if (this.selectedId) this.setSelection(this.selectedId);
  }

  clear() {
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
    const object = this.objectsById.get(id);
    if (!object) return;
    const box = this.objectBox(object);
    box.expandByScalar(Math.max(1.5, this.bounds.size * 0.004));
    const material = new THREE.LineBasicMaterial({ color: 0x8ce9ff, transparent: true, opacity: 0.95 });
    this.selectionHelper = new THREE.Box3Helper(box, 0x8ce9ff);
    this.selectionHelper.material = material;
    this.selectionHelper.renderOrder = 3;
    this.scene.add(this.selectionHelper);
  }

  focus(id: string) {
    const object = this.objectsById.get(id);
    if (!object) return;
    const box = this.objectBox(object);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    let direction = new THREE.Vector3().subVectors(this.camera.position, this.controls.target).normalize();
    if (object.kind === "building" && object.size[1] < 30) {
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
    const lowRiseDistrict = buildings.length >= 4 && tallest <= 80;
    const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
    const meanX = average(buildings.map((object) => object.position[0]));
    const meanZ = average(buildings.map((object) => object.position[2]));
    // Low-rise coastal towns often have a few outlying houses on the plateau.
    // Frame the densest cluster beside the bay instead of the mean of all houses,
    // and look at it from the water so the bay sits in front of the town.
    let waterAngle = lowRiseDistrict ? this.waterAngle(meanX, meanZ) : null;
    const view = waterAngle !== null ? this.densestCluster(buildings, Math.min(8, buildings.length)) : buildings;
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
      distance = Math.min(size * 0.4, Math.max(size * 0.3, tallest * 8));
      lift = 0.46;
    } else if (lowRiseDistrict) {
      // Low-rise districts need a closer, higher camera than a tower skyline.
      distance = Math.min(size * 0.55, Math.max(size * 0.36, tallest * 8));
      lift = 0.8;
    }
    this.controls.target.set(cx, cy, cz);
    if (waterAngle !== null) {
      const angle = waterAngle + 0.35;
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

  dispose() {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener("pointerdown", this.onPointerDown);
    this.renderer.domElement.removeEventListener("pointerup", this.onPointerUp);
    this.clearScene();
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
      }
    }
    this.objectGroup.clear();
    for (const item of released) item.dispose();
    this.disposables = this.disposables.filter((item) => !released.has(item));
    this.objectsById.clear();
    this.pickRanges.clear();
    this.rain = null;
    this.rainSpan = 0;
  }

  private clearScene() {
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
    this.rain = null;
    this.rainSpan = 0;
    this.materialCache.clear();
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
      color(lighting.fog_color),
      Math.max(120, size * 0.5),
      Math.max(700, size * (2.8 - fog * 1.2)),
    );
    this.renderer.toneMappingExposure = lighting.exposure * (night ? 1.12 : 1);

    const ground = color(lighting.fog_color).multiplyScalar(0.55);
    const hemisphere = new THREE.HemisphereLight(
      color(lighting.sky_horizon),
      ground,
      lighting.ambient_intensity * (night ? 1.55 : 1.15),
    );
    this.lightGroup.add(hemisphere);

    const sun = new THREE.DirectionalLight(color(lighting.sun), lighting.sun_intensity);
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
    const extent = size * 0.72;
    sun.shadow.camera.left = -extent;
    sun.shadow.camera.right = extent;
    sun.shadow.camera.top = extent;
    sun.shadow.camera.bottom = -extent;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = size * 4.5;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = Math.max(0.5, size * 0.0015);
    this.lightGroup.add(sun, sun.target);
  }

  private buildSky(preview: Preview) {
    const lighting = preview.lighting;
    const radius = preview.terrain.size_m * 5;
    const geometry = this.track(new THREE.SphereGeometry(radius, 32, 20));
    const position = geometry.attributes.position;
    const colors = new Float32Array(position.count * 3);
    const top = color(lighting.sky_top);
    const horizon = color(lighting.sky_horizon);
    const mixed = new THREE.Color();
    for (let i = 0; i < position.count; i++) {
      const height = position.getY(i) / radius;
      const t = THREE.MathUtils.smoothstep(height, -0.08, 0.65);
      mixed.copy(horizon).lerp(top, t);
      colors[i * 3] = mixed.r;
      colors[i * 3 + 1] = mixed.g;
      colors[i * 3 + 2] = mixed.b;
    }
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    const material = this.track(
      new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }),
    );
    const sky = new THREE.Mesh(geometry, material);
    sky.frustumCulled = false;
    this.skyGroup.add(sky);

    const sunDirection = new THREE.Vector3(...(lighting.direction as [number, number, number])).normalize();
    const sunMaterial = this.track(
      new THREE.SpriteMaterial({
        map: this.glowTexture(),
        color: color(lighting.sun),
        transparent: true,
        opacity: preview.lighting.weather === "overcast" || preview.lighting.weather === "rain" ? 0.18 : 0.62,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
        toneMapped: false,
      }),
    );
    const sun = new THREE.Sprite(sunMaterial);
    sun.scale.setScalar(preview.terrain.size_m * 0.5);
    sun.position.copy(sunDirection.clone().multiplyScalar(radius * 0.82));
    this.skyGroup.add(sun);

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
      preset === "canyon" || preset === "plateau"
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
    const grassTint = color(preset === "canyon" || preset === "plateau" ? "#8a8a58" : "#5f8f45");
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
      const variation = 0.94 + (((i * 2654435761) >>> 0) % 1000) / 1000 * 0.1;
      colors[i * 3] = mixed.r * variation;
      colors[i * 3 + 1] = mixed.g * variation;
      colors[i * 3 + 2] = mixed.b * variation;
    }
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    const material = this.track(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.92,
        metalness: 0.02,
        bumpMap: this.terrainBumpTexture(),
        bumpScale: Math.max(0.35, Math.min(2.2, relief_m * 0.005)),
      }),
    );
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    this.terrainGroup.add(mesh);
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
          const waveX = Math.sin((x / 128) * Math.PI * 6 + Math.sin((y / 128) * Math.PI * 4) * 1.2);
          const waveY = Math.cos((y / 128) * Math.PI * 7 + Math.sin((x / 128) * Math.PI * 3) * 1.4);
          image.data[index * 4] = 128 + waveX * 22;
          image.data[index * 4 + 1] = 128 + waveY * 22;
          image.data[index * 4 + 2] = 255;
          image.data[index * 4 + 3] = 255;
        }
      }
      context.putImageData(image, 0, 0);
    }
    const texture = this.track(new THREE.CanvasTexture(canvas));
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(12, 12);
    texture.colorSpace = THREE.NoColorSpace;
    this.waterNormal = texture;
    return texture;
  }

  private waterMaterial(preview: Preview): THREE.Material {
    const night = preview.lighting.time_of_day === "night";
    const col = night ? "#12414f" : preview.lighting.neon ? "#1a4652" : "#2f7180";
    return this.material(`water-${col}`, () =>
      new THREE.MeshStandardMaterial({
        color: col,
        emissive: night ? "#07222c" : "#04181d",
        emissiveIntensity: 0.9,
        roughness: 0.08,
        metalness: 0.28,
        transparent: true,
        opacity: 0.94,
        normalMap: this.waterNormalTexture(),
        normalScale: new THREE.Vector2(0.38, 0.38),
      }),
    );
  }

  private buildWater(preview: Preview) {
    if (!preview.water.visible) return;
    const size = preview.terrain.size_m;
    const material = this.waterMaterial(preview);
    const geometry = this.track(new THREE.PlaneGeometry(size * 3.0, size * 3.0));
    geometry.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.y = preview.water.level_m + 0.2;
    mesh.receiveShadow = true;
    this.waterGroup.add(mesh);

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

  private buildRoads(roads: Road[], preview: Preview) {
    const asphalt = this.material("asphalt", () =>
      new THREE.MeshStandardMaterial({
        color: preview.lighting.time_of_day === "night" ? "#252d37" : "#333436",
        roughness: 0.95,
        metalness: 0.03,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );
    const lineColor = preview.lighting.neon ? "#ff5ec8" : preview.lighting.time_of_day === "night" ? "#c8d8e8" : "#d9c98e";
    const centre = this.material(`road-line-${lineColor}`, () =>
      new THREE.MeshBasicMaterial({
        color: lineColor,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
    );
    for (const road of roads) {
      if (road.points.length < 2) continue;
      const ribbon = this.buildRibbon(road.points, road.width_m, asphalt, 0.18, false);
      this.roadGroup.add(ribbon);
      const strip = this.buildRibbon(road.points, Math.max(0.4, road.width_m * 0.05), centre, 0.24, true);
      this.roadGroup.add(strip);
    }
  }

  private buildRivers(rivers: Road[]) {
    const preview = this.preview;
    if (!preview) return;
    const material = this.waterMaterial(preview);
    for (const river of rivers) {
      if (river.points.length < 2) continue;
      this.waterGroup.add(this.buildRibbon(river.points, river.width_m, material, 0.3, false));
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
    }
    for (let i = 0; i < points.length - 1; i++) {
      const a = i * 2;
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    const geometry = this.track(new THREE.BufferGeometry());
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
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
  ) {
    const position = geometry.getAttribute("position") as THREE.BufferAttribute;
    const normal = geometry.getAttribute("normal") as THREE.BufferAttribute;
    const colour = geometry.getAttribute("color") as THREE.BufferAttribute;
    const normalMatrix = new THREE.Matrix3().getNormalMatrix(matrix);
    const point = new THREE.Vector3();
    const direction = new THREE.Vector3();
    target.ranges.push({ start: target.positions.length / 9, count: position.count / 3, id: objectId });
    for (let index = 0; index < position.count; index++) {
      point.fromBufferAttribute(position as THREE.BufferAttribute, index).applyMatrix4(matrix);
      direction.fromBufferAttribute(normal as THREE.BufferAttribute, index).applyMatrix3(normalMatrix).normalize();
      target.positions.push(point.x, point.y, point.z);
      target.normals.push(direction.x, direction.y, direction.z);
      target.colors.push(colour.getX(index), colour.getY(index), colour.getZ(index));
    }
    geometry.dispose();
  }

  private buildObjects(objects: SceneObject[], preview: Preview) {
    this.objectsById.clear();
    const buckets = new Map<string, MergedBuffers>();
    const glow: MergedBuffers = { positions: [], normals: [], colors: [], ranges: [] };
    for (const object of objects) {
      this.objectsById.set(object.id, object);
      const built = buildAssetGeometry(object);
      const matrix = new THREE.Matrix4().makeRotationY(object.rotation_y);
      matrix.setPosition(object.position[0], object.position[1], object.position[2]);
      if (built.solid) {
        const target = buckets.get(built.bucket) ?? { positions: [], normals: [], colors: [], ranges: [] };
        buckets.set(built.bucket, target);
        this.mergeGeometry(target, built.solid, matrix, object.id);
      }
      if (built.glow) this.mergeGeometry(glow, built.glow, matrix, object.id);
    }

    const materials: Record<string, THREE.MeshStandardMaterial> = {
      structure: this.material("structure", () =>
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.58, metalness: 0.2 }),
      ) as THREE.MeshStandardMaterial,
      metal: this.material("metal", () =>
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.5 }),
      ) as THREE.MeshStandardMaterial,
      foliage: this.material("foliage", () =>
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0.0, side: THREE.DoubleSide }),
      ) as THREE.MeshStandardMaterial,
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
          toneMapped: false,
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
        size: Math.max(6, Math.min(26, preview.terrain.size_m * 0.02)),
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
  }

  private buildWeather(preview: Preview) {
    if (!preview.lighting.rain) return;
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
        size: Math.max(0.7, size * 0.0016),
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        sizeAttenuation: true,
      }),
    );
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
    const distance = Math.hypot(event.clientX - this.pointerStart.x, event.clientY - this.pointerStart.y);
    if (distance > 6) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.objectGroup.children, false);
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
    }
    this.callbacks.onSelect(found);
    this.setSelection(found);
  };

  // ------------------------------------------------------------------ loop
  private resize = () => {
    const width = this.container.clientWidth || 1;
    const height = this.container.clientHeight || 1;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  };

  private animate = () => {
    if (this.disposed) return;
    const delta = Math.min(0.05, this.clock.getDelta());
    if (this.waterNormal) {
      this.waterNormal.offset.x += 0.00035;
      this.waterNormal.offset.y += 0.00018;
    }
    if (this.rain && this.rainSpan > 0) {
      const attribute = this.rain.geometry.getAttribute("position") as THREE.BufferAttribute;
      const array = attribute.array as Float32Array;
      for (let index = 1; index < array.length; index += 3) {
        array[index] -= delta * this.rainSpan * 0.9;
        if (array[index] < 0) array[index] += this.rainSpan;
      }
      attribute.needsUpdate = true;
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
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
