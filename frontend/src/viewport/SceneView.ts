import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { Preview, Road, SceneObject } from "../types";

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
  private objectGroups = new Map<string, THREE.Group>();
  private materialCache = new Map<string, THREE.Material>();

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
    const group = this.objectGroups.get(id);
    if (!group) return;
    const box = new THREE.Box3().setFromObject(group);
    box.expandByScalar(Math.max(1.5, this.bounds.size * 0.004));
    const material = new THREE.LineBasicMaterial({ color: 0x8ce9ff, transparent: true, opacity: 0.95 });
    this.selectionHelper = new THREE.Box3Helper(box, 0x8ce9ff);
    this.selectionHelper.material = material;
    this.selectionHelper.renderOrder = 3;
    this.scene.add(this.selectionHelper);
  }

  focus(id: string) {
    const group = this.objectGroups.get(id);
    if (!group) return;
    const box = new THREE.Box3().setFromObject(group);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const direction = new THREE.Vector3().subVectors(this.camera.position, this.controls.target).normalize();
    direction.y = Math.max(0.28, direction.y);
    direction.normalize();
    const distance = Math.max(size.x, size.y, size.z) * 2.3 + Math.max(18, this.bounds.size * 0.035);
    const target = center.clone();
    this.controls.target.copy(target);
    this.camera.position.copy(target.clone().add(direction.multiplyScalar(distance)));
    this.controls.update();
  }

  resetView() {
    const { size, relief } = this.bounds;
    const buildings = this.preview?.objects.filter((object) => object.kind === "building") ?? [];
    let cx = 0;
    let cz = 0;
    if (buildings.length) {
      const limit = size * 0.16;
      cx = THREE.MathUtils.clamp(
        buildings.reduce((sum, object) => sum + object.position[0], 0) / buildings.length,
        -limit,
        limit,
      );
      cz = THREE.MathUtils.clamp(
        buildings.reduce((sum, object) => sum + object.position[2], 0) / buildings.length,
        -limit,
        limit,
      );
    }
    this.controls.target.set(cx, relief * 0.22, cz);
    // Look north-east from the south-west so a coastal district keeps its water in frame.
    this.camera.position.set(cx - size * 0.5, size * 0.36, cz + size * 0.55);
    this.camera.near = Math.max(0.4, size * 0.0005);
    this.camera.far = size * 12;
    this.camera.updateProjectionMatrix();
    this.controls.update();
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
    this.objectGroups.clear();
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
    const fog = Math.min(1, Math.max(0, lighting.fog_density));
    this.scene.background = color(lighting.sky_horizon);
    this.scene.fog = new THREE.Fog(
      color(lighting.fog_color),
      Math.max(80, size * 0.35),
      Math.max(500, size * (2.2 - fog * 1.3)),
    );
    this.renderer.toneMappingExposure = lighting.exposure;

    const hemisphere = new THREE.HemisphereLight(color(lighting.sky_horizon), 0x1a1c20, lighting.ambient_intensity);
    this.lightGroup.add(hemisphere);

    const sun = new THREE.DirectionalLight(color(lighting.sun), lighting.sun_intensity);
    const direction = new THREE.Vector3(...(lighting.direction as [number, number, number])).normalize();
    sun.position.copy(direction.multiplyScalar(size * 1.6));
    sun.target.position.set(0, 0, 0);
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

    const night = preview.lighting.time_of_day === "night" || preview.lighting.time_of_day === "dusk";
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
          size: Math.max(1.6, preview.terrain.size_m * 0.004),
          sizeAttenuation: true,
          transparent: true,
          opacity: 0.8,
          fog: false,
          depthWrite: false,
        }),
      );
      this.skyGroup.add(new THREE.Points(starGeometry, starMaterial));
    }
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
        mixed.lerp(low, (grass / 255) * 0.75);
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
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0.02 }),
    );
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    this.terrainGroup.add(mesh);
  }

  private waterMaterial(preview: Preview): THREE.Material {
    const night = preview.lighting.time_of_day === "night";
    const col = night ? "#12414f" : preview.lighting.neon ? "#1a4652" : "#2f7180";
    return this.material(`water-${col}`, () =>
      new THREE.MeshStandardMaterial({
        color: col,
        emissive: night ? "#07222c" : "#04181d",
        emissiveIntensity: 0.9,
        roughness: 0.12,
        metalness: 0.25,
        transparent: true,
        opacity: 0.93,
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

  private windowTexture(preview: Preview): THREE.Texture {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 256;
    const context = canvas.getContext("2d");
    if (context) {
      context.fillStyle = "#04060a";
      context.fillRect(0, 0, canvas.width, canvas.height);
      const rand = mulberry32(preview.terrain.seed + 77);
      const colours = preview.lighting.neon
        ? ["#ffd9a3", "#7fe8ff", "#ff6ed6", "#b3a5ff"]
        : ["#ffd9a3", "#c8d6e5", "#a8c4e8"];
      for (let y = 12; y < canvas.height - 12; y += 15) {
        for (let x = 9; x < canvas.width - 9; x += 13) {
          if (rand() > 0.62) {
            context.globalAlpha = 0.28 + rand() * 0.55;
            context.fillStyle = colours[Math.floor(rand() * colours.length)];
            context.fillRect(x, y, 4, 6);
          }
        }
      }
      context.globalAlpha = 1;
    }
    const texture = this.track(new THREE.CanvasTexture(canvas));
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(1.4, 2.1);
    texture.anisotropy = 4;
    return texture;
  }

  private buildObjects(objects: SceneObject[], preview: Preview) {
    const windows = this.windowTexture(preview);
    const glow = this.glowTexture();
    const buildingGeometry = this.track(new THREE.BoxGeometry(1, 1, 1));
    const edgesGeometry = this.track(new THREE.EdgesGeometry(buildingGeometry));
    const coneGeometry = this.track(new THREE.ConeGeometry(1, 1, 6));
    const cylinderGeometry = this.track(new THREE.CylinderGeometry(1, 1, 1, 7));
    const sphereGeometry = this.track(new THREE.SphereGeometry(1, 10, 8));
    const night = preview.lighting.time_of_day === "night" || preview.lighting.time_of_day === "dusk";

    for (const object of objects) {
      const group = new THREE.Group();
      group.position.set(object.position[0], object.position[1], object.position[2]);
      group.rotation.y = object.rotation_y;
      group.userData.objectId = object.id;
      const [w, h, d] = object.size;

      if (object.kind === "building") {
        const material = this.material(`bld-${object.color}-${object.emissive}`, () =>
          new THREE.MeshStandardMaterial({
            color: object.color,
            roughness: 0.68,
            metalness: 0.08,
            emissive: 0xffffff,
            emissiveMap: windows,
            emissiveIntensity: object.emissive * (night ? 0.85 : 0.18),
          }),
        ) as THREE.MeshStandardMaterial;
        const body = new THREE.Mesh(buildingGeometry, material);
        body.scale.set(w, h, d);
        body.position.y = h / 2;
        body.castShadow = true;
        body.receiveShadow = true;
        group.add(body);

        const trim = new THREE.MeshStandardMaterial({
          color: object.accent,
          emissive: color(object.accent),
          emissiveIntensity: night ? 1.1 : 0.15,
          roughness: 0.5,
          metalness: 0.2,
        });
        this.track(trim);
        const cap = new THREE.Mesh(buildingGeometry, trim);
        cap.scale.set(w * 0.62, Math.max(0.8, h * 0.012), d * 0.62);
        cap.position.y = h + Math.max(0.4, h * 0.006);
        group.add(cap);

        if (object.neon && night) {
          const lineMaterial = this.material(`edge-${object.accent}-${night}`, () =>
            new THREE.LineBasicMaterial({ color: object.accent, transparent: true, opacity: 0.5, toneMapped: false }),
          );
          const lines = new THREE.LineSegments(edgesGeometry, lineMaterial);
          lines.scale.set(w * 1.004, h * 1.004, d * 1.004);
          lines.position.y = h / 2;
          group.add(lines);

          const stripMaterial = this.material(`strip-${object.accent}`, () =>
            new THREE.MeshBasicMaterial({ color: object.accent, toneMapped: false }),
          );
          const strip = new THREE.Mesh(buildingGeometry, stripMaterial);
          strip.scale.set(Math.max(0.4, w * 0.025), h * 0.86, Math.max(0.4, d * 0.025));
          strip.position.set(w * 0.48, h * 0.48, d * 0.48);
          group.add(strip);
        }
      } else if (object.kind === "tree") {
        const canopyMaterial = this.material(`tree-${object.color}`, () =>
          new THREE.MeshStandardMaterial({ color: object.color, roughness: 0.92, metalness: 0 }),
        );
        const trunkMaterial = this.material("trunk", () =>
          new THREE.MeshStandardMaterial({ color: "#3b2c23", roughness: 0.95 }),
        );
        const trunk = new THREE.Mesh(cylinderGeometry, trunkMaterial);
        trunk.scale.set(Math.max(0.18, w * 0.07), h * 0.3, Math.max(0.18, w * 0.07));
        trunk.position.y = h * 0.15;
        const canopy = new THREE.Mesh(coneGeometry, canopyMaterial);
        canopy.scale.set(w * 0.52, h * 0.82, w * 0.52);
        canopy.position.y = h * 0.55;
        canopy.castShadow = false;
        group.add(trunk, canopy);
      } else if (object.kind === "streetlight") {
        const metal = this.material("lamp-metal", () =>
          new THREE.MeshStandardMaterial({ color: "#20262f", roughness: 0.55, metalness: 0.5 }),
        );
        const pole = new THREE.Mesh(cylinderGeometry, metal);
        pole.scale.set(0.14, h, 0.14);
        pole.position.y = h / 2;
        const arm = new THREE.Mesh(buildingGeometry, metal);
        arm.scale.set(1.6, 0.16, 0.16);
        arm.position.set(0.8, h - 0.15, 0);
        const lampMaterial = this.material(`lamp-${object.accent}`, () =>
          new THREE.MeshStandardMaterial({
            color: object.accent,
            emissive: color(object.accent),
            emissiveIntensity: night ? 3.2 : 0.4,
            roughness: 0.3,
            toneMapped: false,
          }),
        );
        const lamp = new THREE.Mesh(sphereGeometry, lampMaterial);
        lamp.scale.set(0.28, 0.28, 0.28);
        lamp.position.set(1.55, h - 0.22, 0);
        group.add(pole, arm, lamp);
        if (night) {
          const spriteMaterial = this.track(
            new THREE.SpriteMaterial({
              map: glow,
              color: color(object.accent),
              transparent: true,
              opacity: 0.55,
              blending: THREE.AdditiveBlending,
              depthWrite: false,
              toneMapped: false,
            }),
          );
          const halo = new THREE.Sprite(spriteMaterial);
          halo.scale.set(13, 13, 1);
          halo.position.set(1.55, h - 0.22, 0);
          group.add(halo);
        }
      } else if (object.kind === "vehicle") {
        const bodyMaterial = this.material(`vehicle-${object.color}`, () =>
          new THREE.MeshStandardMaterial({
            color: object.color,
            roughness: 0.42,
            metalness: 0.35,
            emissive: color(object.color),
            emissiveIntensity: 0.12,
          }),
        );
        const body = new THREE.Mesh(buildingGeometry, bodyMaterial);
        body.scale.set(w, h * 0.52, d);
        body.position.y = h * 0.3;
        body.castShadow = true;
        const cabinMaterial = this.material("vehicle-glass", () =>
          new THREE.MeshStandardMaterial({ color: "#101722", roughness: 0.2, metalness: 0.6 }),
        );
        const cabin = new THREE.Mesh(buildingGeometry, cabinMaterial);
        cabin.scale.set(w * 0.76, h * 0.42, d * 0.5);
        cabin.position.set(0, h * 0.75, -d * 0.04);
        group.add(body, cabin);
      } else if (object.kind === "sign") {
        const panelMaterial = this.material(`sign-${object.accent}-${object.emissive}`, () =>
          new THREE.MeshStandardMaterial({
            color: object.accent,
            emissive: color(object.accent),
            emissiveIntensity: night ? 2.4 : 0.5,
            roughness: 0.4,
            toneMapped: false,
          }),
        );
        const panel = new THREE.Mesh(buildingGeometry, panelMaterial);
        panel.scale.set(w, h, Math.max(0.2, d));
        panel.position.y = h / 2;
        group.add(panel);
        const support = new THREE.Mesh(
          cylinderGeometry,
          this.material("sign-support", () =>
            new THREE.MeshStandardMaterial({ color: "#23282f", roughness: 0.7, metalness: 0.4 }),
          ),
        );
        support.scale.set(0.1, 5, 0.1);
        support.position.y = -2.4;
        group.add(support);
      } else {
        const propMaterial = this.material(`prop-${object.color}-${object.emissive}`, () =>
          new THREE.MeshStandardMaterial({
            color: object.color,
            roughness: 0.8,
            metalness: 0.1,
            emissive: color(object.accent),
            emissiveIntensity: object.emissive * (night ? 0.5 : 0.1),
          }),
        );
        const box = new THREE.Mesh(buildingGeometry, propMaterial);
        box.scale.set(w, h, d);
        box.position.y = h / 2;
        box.castShadow = true;
        group.add(box);
      }

      this.objectGroups.set(object.id, group);
      this.objectGroup.add(group);
    }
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
    const hits = this.raycaster.intersectObjects(this.objectGroup.children, true);
    let found: string | null = null;
    for (const hit of hits) {
      let node: THREE.Object3D | null = hit.object;
      while (node && !node.userData.objectId) node = node.parent;
      if (node?.userData.objectId) {
        found = node.userData.objectId as string;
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
