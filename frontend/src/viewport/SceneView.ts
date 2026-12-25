import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { Preview, River, Road, SceneObject, WaterFeature } from "../types";
import { Arrival, arrivalParts, type ArrivalPart, type ArrivalStep } from "./arrival";
import { Buildings } from "./buildings/buildings";
import { bush } from "./buildings/parts";
import { planOf } from "./buildings/plan";
import { buildAssetGeometry } from "./assets";
import { changedParts } from "./environment";
import { pavingTexture } from "./textures";
import { chooseQuality, type Quality } from "./quality";
import { createGroundTextures, type GroundTextures } from "./groundTextures";
import { createTerrainSurface, type TerrainSurface } from "./terrainSurface";
import { SEA_REACH, surroundings } from "./surroundings";
import { Cast } from "./character/cast";
import type { Person } from "./character/person";
import { exportTrees, Forest, treeKind } from "./forest";
import { GroundCover, planting } from "./groundCover";
import { firstView } from "./firstView";
import { ObjectModels, toGlb, worldScene } from "./worldExport";
import { hasSeaSurface, waterLevelAt } from "./water";
import { waterGeometry } from "./waterFeatures";
import { atmosphereFromLighting, resolvedLighting, sampleAtmosphere } from "./atmosphere";
import { LightRig } from "./lightRig";
import { Finish } from "./postprocess";
import type { AtmosphereSettings, MaterialSettings } from "../types";
import { canWalk, groundHeight } from "./playWorld";
import { openingView } from "./playStart";
import { FollowCamera } from "./followCamera";
import { canReach } from "./walkable";
import { advance, JOG, SPRINT, standing, type Walker } from "./walker";
import { contactShadowVertices } from "./contactShadows";
import { FOUND_AT, initialTime, nearbyObject, type PlayPosition } from "./playSession";
import { pbrMaterial, projectGeometry, projectTerrainUV } from "./pbr";
import { pictureOf } from "./picture";
import { keyView } from "./keyView";
import { Handles, type HandleMode } from "./handles";
import { Mover, type PickRange } from "./mover";
import { Brush, type BrushTool, type GroundSpot } from "./brush";
import { LiveMaterial } from "./liveMaterial";
import { groundPoint, poseOf, type Pose } from "./poses";

export interface ViewportStats {
  fps: number;
  triangles: number;
  calls: number;
  objects: number;
}

interface Callbacks {
  /** `add` keeps what was selected and adds this, or takes it out. */
  onSelect: (id: string | null, add: boolean) => void;
  /** Objects were dragged from one set of poses to another. */
  onPosed: (from: Pose[], to: Pose[]) => void;
  /** What a drag has done so far, or null when it is over. */
  onNote: (note: string | null) => void;
  /** The brush touched the ground, once or along a stroke. */
  onStroke: (path: GroundSpot[]) => void;
  onStats: (stats: ViewportStats) => void;
  /** The part of a new world that is appearing, or null when it is all there. */
  onArriving?: (part: ArrivalPart | null) => void;
}

export interface PlayListener {
  /** The player pressed E next to something. */
  use: (object: SceneObject) => void;
  /** What E would use right now, or null. Called when it changes. */
  nearby: (label: string | null) => void;
}

interface MergedBuffers {
  positions: number[];
  normals: number[];
  colors: number[];
  ranges: PickRange[];
  windWeights?: number[];
}

/** Real seconds one day lasts in Play. */
const PLAY_DAY_SECONDS = 900;
/** How far the camera sees, in terrain sizes: past the surroundings and the sea. */
const VIEW_REACH = 26;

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

/** Places on a picture that covers `reach` metres from straight above. */
function planarUV(geometry: THREE.BufferGeometry, reach: number) {
  const { position } = geometry.attributes, uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    uv[i * 2] = position.getX(i) / reach + 0.5;
    uv[i * 2 + 1] = 0.5 - position.getZ(i) / reach;
  }
  return new THREE.BufferAttribute(uv, 2);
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
  private quality: Quality;
  private groundTextures: GroundTextures | null = null;
  private terrainSurface: TerrainSurface | null = null;
  private rig: LightRig;
  private lampGlow: THREE.MeshBasicMaterial | null = null;
  private finish: Finish | null = null;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private pointerStart = { x: 0, y: 0 };
  /** What is on screen. It differs from `saved` while a change is being tried out. */
  private preview: Preview | null = null;
  private saved: Preview | null = null;
  /** An object that is being tried out: its meshes, the one with a chosen material first. */
  private trial: { id: string; meshes: THREE.Mesh[]; dressed: boolean; material: LiveMaterial } | null = null;
  private brush: Brush;
  private groundMesh: THREE.Mesh | null = null;
  private groundUV: THREE.BufferAttribute | null = null;
  private groundMaterial = new LiveMaterial();
  private waterItems: Array<{ dispose: () => void }> = [];
  private selected: string[] = [];
  private selectionHelper: THREE.Box3Helper | null = null;
  private handles: Handles;
  private mover: Mover;
  private shadowsDue = 0;
  private arrival: Arrival;
  private disposed = false;
  private wireframe = false;

  /** The land around the ground you can edit. */
  private aroundMesh: THREE.Mesh | null = null;
  private dressing: THREE.Object3D[] = [];
  private terrainGroup = new THREE.Group();
  private objectGroup = new THREE.Group();
  private roadGroup = new THREE.Group();
  private waterGroup = new THREE.Group();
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
  private cast: Cast;
  private player: Person | null = null;
  private guidePerson: Person | null = null;
  private playKeys = new Set<string>();
  /** What a gamepad or a touch screen asks for, beside the keys. */
  private steer = { forward: 0, right: 0, run: false };
  private look = { speed: 1, inverted: false };
  private walk: Walker = standing(0, 0);
  private follow = new FollowCamera();
  private jumpAsked = false;
  private paused = false;
  private nearby: string | null = null;
  private listener: PlayListener | null = null;
  private walkYaw = 0;
  private walkPitch = 0.22;
  private playTime = 0.5;
  private firstPerson = false;
  private cycleTime = true;
  private lastPlayLight = 0;
  private walkGroundRay = new THREE.Raycaster();
  private walkDown = new THREE.Vector3(0, -1, 0);
  private walkRayOrigin = new THREE.Vector3();
  private groundCover: GroundCover | null = null;
  private forest: Forest;
  private buildings: Buildings;
  private outsideHeight: ((x: number, z: number) => number) | null = null;
  private dragPointer: { id: number; x: number; y: number } | null = null;
  private editorCamera: {
    position: THREE.Vector3; target: THREE.Vector3; near: number; far: number; fov: number; autoRotate: boolean;
  } | null = null;

  constructor(container: HTMLElement, callbacks: Callbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.arrival = new Arrival((part) => this.callbacks.onArriving?.(part));

    this.quality = chooseQuality();
    this.renderer = new THREE.WebGLRenderer({ antialias: this.quality.antialias, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality.pixelRatio));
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
    this.rig = new LightRig(this.scene, this.renderer, this.quality);
    this.cast = new Cast(this.quality.figureCoarse);
    this.buildings = new Buildings(this.renderer, this.quality);
    this.forest = new Forest(this.quality, this.foliageWind, Math.min(8, this.renderer.capabilities.getMaxAnisotropy()));
    if (this.quality.contactSamples) {
      this.finish = new Finish(this.renderer, this.scene, this.camera, this.quality.contactSamples);
    }

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.maxPolarAngle = Math.PI * 0.497;
    this.controls.minDistance = 25;
    this.controls.maxDistance = 4000;
    this.controls.autoRotateSpeed = 0.7;
    this.controls.target.set(0, 40, 0);

    this.scene.add(
      this.terrainGroup,
      this.waterGroup,
      this.roadGroup,
      this.objectGroup,
    );

    this.mover = new Mover(this.pickRanges, this.objectsById);
    this.handles = new Handles(this.camera, this.renderer.domElement, this.controls, {
      onChange: (poses) => this.showPoses(poses),
      onDone: (from, to) => this.callbacks.onPosed(from, to),
      onCancel: () => this.resetPoses(),
      onNote: (note) => this.callbacks.onNote(note),
    });
    this.brush = new Brush(container, (x, y) => this.groundAt(x, y, false), this.ground,
      (path) => this.callbacks.onStroke(path), (held) => {
        this.controls.mouseButtons = held ? { MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE }
          : { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
      });
    this.renderer.domElement.addEventListener("pointerdown", this.onPointerDown);
    this.renderer.domElement.addEventListener("pointerup", this.onPointerUp);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
    this.renderer.setAnimationLoop(this.animate);
  }

  // ------------------------------------------------------------------ public
  load(preview: Preview) {
    this.arrival.stop();
    this.open(preview);
  }

  /** Shows a new world one part at a time: its land, then its water, its plants and its buildings. */
  arrive(preview: Preview) {
    const [land, ...parts] = arrivalParts(preview);
    this.arrival.stop();
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      this.open(preview);
      this.callbacks.onArriving?.(null);
      return;
    }
    const bare = { ...preview, objects: [] };
    this.open(bare);
    // Look at the world the way it will be, so the view doesn't jump when the rest is there.
    this.preview = preview;
    this.resetView();
    this.preview = bare;
    this.saved = preview;
    const { water_level_m: level, min_height_m: lowest = level } = preview.terrain;
    const objects = (part: ArrivalPart, plants: boolean): ArrivalStep => ({
      part, seconds: 0.9, begin: () => {
        if (this.preview === bare) this.show(preview, this.resolved(preview));
        const isPlant = (item: THREE.Object3D) => item === this.forest || item.userData.kind === "foliage";
        const all = this.objectGroup.children.filter((item) => item !== this.rain);
        const tallest = preview.objects.reduce((most, object) =>
          ((object.kind === "tree") === plants ? Math.max(most, object.size[1]) : most), 1);
        return { rise: all.filter((item) => isPlant(item) === plants), depth: tallest,
          later: plants ? all.filter((item) => !isPlant(item)) : [] };
      },
    });
    this.waterGroup.visible = !parts.includes("Water");
    this.arrival.start([
      { part: land, seconds: 0.4, begin: () => ({ rise: [], depth: 0 }) },
      ...parts.map((part): ArrivalStep => (part === "Water" ? {
        part, seconds: 0.9, begin: () => {
          this.waterGroup.visible = true;
          return { rise: [this.waterGroup], depth: Math.max(1, level - lowest) + 0.5 };
        },
      } : objects(part, part === "Plants"))),
    ]);
  }

  isArriving(): boolean {
    return this.arrival.active;
  }

  /** The world with the light of its own sky, where it has one. */
  private resolved(preview: Preview): Preview {
    const atmosphere = preview.atmosphere ? sampleAtmosphere(preview.atmosphere, preview.atmosphere.cursor) : null;
    return atmosphere ? { ...preview, lighting: resolvedLighting(preview.lighting, atmosphere) } : preview;
  }

  /** Puts a world that is still arriving in place, so it can be changed or played. */
  private settle() {
    if (this.arrival.active && this.saved) this.load(this.saved);
  }

  private open(preview: Preview) {
    this.stopPlay();
    this.atmosphereElapsed = 0;
    this.atmosphereUpdate = 0;
    this.liveAtmosphere = null;
    if (this.preview?.wind?.time !== preview.wind?.time) this.foliageWind.time.value = preview.wind?.time ?? 0;
    this.saved = preview;
    this.waterGroup.visible = true;
    this.show(preview, this.resolved(preview));
  }

  /** Shows changes that aren't saved yet. Null goes back to what is saved. */
  tryOut(change: Partial<Preview> | null) {
    if (!this.saved || this.walker) return;
    this.settle();
    this.show(change ? { ...this.saved, ...change } : this.saved);
  }

  /** Shows one object with another look before it is saved. Null goes back. */
  tryObject(object: SceneObject | null) {
    const id = object?.id ?? this.trial?.id;
    if (!id) return;
    const saved = this.objectsById.get(id);
    if (object && saved && this.forest.has(id)) {
      this.forest.show(object);
      this.trial ??= { id, meshes: [], dressed: false, material: new LiveMaterial() };
      return;
    }
    if (object?.material && this.trial?.id === id && this.trial.meshes.length && this.trial.dressed) {
      projectGeometry(this.trial.meshes[0].geometry, object.size, object.material);
      this.trial.meshes[0].material = this.trial.material.set(object.material);
      return;
    }
    this.dropTrial();
    if (!object || !saved) {
      if (saved) this.forest.show(saved);
      this.mover.reset();
      this.rig.invalidate();
      return;
    }
    this.mover.hide(id);
    const material = new LiveMaterial(), own = object.material ? material.set(object.material) : null;
    this.trial = { id, meshes: this.buildings.draws(object) ? this.buildings.alone(object, own) : this.drawProp(object, own), dressed: Boolean(own), material };
    if (this.trial.meshes.length) this.scene.add(...this.trial.meshes);
    this.rig.invalidate();
  }

  private drawProp(object: SceneObject, own: THREE.Material | null): THREE.Mesh[] {
    const built = buildAssetGeometry(object);
    if (!built.solid) return [];
    if (object.material) projectGeometry(built.solid, object.size, object.material);
    const mesh = new THREE.Mesh(built.solid, own ?? this.materialCache.get(built.bucket) ?? this.materialCache.get("structure"));
    mesh.position.set(...object.position);
    mesh.rotation.y = object.rotation_y;
    mesh.castShadow = mesh.receiveShadow = true;
    return [mesh];
  }

  private dropTrial() {
    if (!this.trial) return;
    for (const mesh of this.trial.meshes) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
    }
    this.trial.material.dispose();
    this.trial = null;
  }

  /** Takes the brush out, or puts it away with null. */
  setBrush(tool: BrushTool | null) {
    this.brush.use(tool);
  }

  private show(preview: Preview, display = preview) {
    const before = this.preview, changed = before ? changedParts(before, preview) : new Set(["world"]);
    this.preview = preview;
    if (changed.has("world")) {
      this.build(preview, display, before);
      return;
    }
    if (changed.has("ground")) this.dressGround(preview.terrain_material ?? null);
    if (changed.has("water")) this.fillWater(preview);
    if (changed.has("objects")) {
      this.terrainSurface?.update(preview);
      this.clearObjects();
      this.buildObjects(preview.objects, preview);
    }
    if (!this.rain) this.buildWeather(display);
    this.applyAtmosphere();
    if (changed.has("objects") || changed.has("ground")) this.rig.invalidate();
    // A change that is only being tried out keeps the handles as they are.
    if (preview === this.saved) this.setSelection(this.selected);
  }

  private build(preview: Preview, display: Preview, before: Preview | null) {
    const { terrain: ground } = preview, keepView = before && before.terrain.size_m === ground.size_m &&
      JSON.stringify(before.terrain.heights) === JSON.stringify(ground.heights);
    const view = keepView ? { position: this.camera.position.clone(), target: this.controls.target.clone() } : null;
    this.clearScene();
    this.bounds = {
      size: preview.terrain.size_m,
      relief: Math.max(1, preview.terrain.relief_m),
      water: preview.terrain.water_level_m,
    };
    const terrain = preview.terrain;
    const highest = preview.objects.reduce((best, object) => Math.max(best, object.position[1] + object.size[1]),
      terrain.max_height_m ?? terrain.relief_m);
    this.rig.setWorld(terrain.size_m, highest - Math.min(0, terrain.min_height_m ?? 0));
    this.applyAtmosphere();
    this.buildTerrain(preview);
    this.buildRoads(preview.roads, preview);
    this.fillWater(preview);
    this.buildObjects(preview.objects, preview);
    this.buildWeather(display);
    this.resetView();
    if (view) {
      this.camera.position.copy(view.position);
      this.controls.target.copy(view.target);
      this.controls.update();
    }
    this.setSelection(this.selected);
    this.cast.prepare();
  }

  clear() {
    this.arrival.stop();
    this.stopPlay();
    this.preview = this.saved = null;
    this.setSelection([]);
    this.clearScene();
    this.rig.hide();
    this.scene.background = new THREE.Color("#070a0f");
    this.controls.target.set(0, 0, 0);
    this.camera.position.set(420, 380, 520);
    this.controls.update();
  }

  setSelection(ids: string[]) {
    this.selected = ids;
    const objects = ids.flatMap((id) => this.objectsById.get(id) ?? []);
    this.handles.select(objects.map(poseOf), { ground: this.ground, half: this.bounds.size / 2 });
    if (this.selectionHelper) {
      this.scene.remove(this.selectionHelper);
      this.selectionHelper.geometry.dispose();
      (this.selectionHelper.material as THREE.Material).dispose();
      this.selectionHelper = null;
    }
    // Objects get handles. Water only gets a box around it.
    const box = ids.length === 1 && !objects.length ? this.selectionBox(ids[0]) : null;
    if (!box) return;
    box.expandByScalar(Math.max(1.5, this.bounds.size * 0.004));
    const material = new THREE.LineBasicMaterial({ color: 0xe9b76b, transparent: true, opacity: 0.95 });
    this.selectionHelper = new THREE.Box3Helper(box);
    this.selectionHelper.material = material;
    this.selectionHelper.renderOrder = 3;
    this.scene.add(this.selectionHelper);
  }

  setHandleMode(mode: HandleMode) {
    this.handles.setMode(mode);
  }

  setSnap(on: boolean) {
    this.handles.setSnap(on);
  }

  /** Off while a change is being saved. */
  setHandlesEnabled(on: boolean) {
    this.handles.setEnabled(on);
  }

  /** Gives up a drag that is going on. Returns false when there is none. */
  cancelDrag(): boolean {
    return this.handles.cancel();
  }

  /** Puts dragged objects back where they are saved. */
  resetPoses() {
    this.mover.reset();
    for (const id of this.selected) {
      const object = this.objectsById.get(id);
      if (object) this.forest.show(object);
    }
    this.rig.invalidate();
    this.setSelection(this.selected);
  }

  /** The ground under a point of the page, marked with a ring until `mark` is false. */
  groundAt(clientX: number, clientY: number, mark = true): [number, number, number] | null {
    if (!this.preview) return null;
    this.aim(clientX, clientY);
    const { origin, direction } = this.raycaster.ray;
    const point = groundPoint(origin.toArray(), direction.toArray(), this.ground, this.bounds.size);
    this.handles.mark(mark ? point : null);
    return point;
  }

  private ground = (x: number, z: number) => (this.preview ? groundHeight(this.preview.terrain, x, z) : 0);

  private showPoses(poses: Pose[]) {
    const solid = poses.filter((pose) => {
      const object = this.objectsById.get(pose.id);
      return !object || !this.forest.show({ ...object, ...pose });
    });
    this.mover.show(solid);
    if (performance.now() < this.shadowsDue) return;
    this.rig.invalidate();
    this.shadowsDue = performance.now() + 90;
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
    const first = this.preview && firstView(this.preview, (x, z) =>
      groundHeight(this.preview!.terrain, x, z) < (waterLevelAt(this.preview!, x, z) ?? -Infinity));
    if (first) {
      this.controls.target.set(...first.target);
      this.camera.position.set(...first.camera);
      this.camera.near = Math.max(0.4, size * 0.0005);
      this.camera.far = size * VIEW_REACH;
      this.camera.updateProjectionMatrix();
      this.controls.update();
      return;
    }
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
      this.camera.far = size * VIEW_REACH;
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
      this.camera.far = size * VIEW_REACH;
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
    this.camera.far = size * VIEW_REACH;
    this.camera.updateProjectionMatrix();
    this.controls.update();
  }

  /** Orbiting or zooming out must not end inside a hill, in the terrain or around it. */
  private keepCameraAboveGround() {
    if (!this.preview || !this.outsideHeight) return;
    const { x, z } = this.camera.position, half = this.bounds.size / 2;
    const inside = Math.abs(x) < half && Math.abs(z) < half;
    const ground = inside ? groundHeight(this.preview.terrain, x, z) : this.outsideHeight(x, z);
    const lowest = ground + this.camera.near + (inside ? 1.5 : 6);
    if (this.camera.position.y >= lowest) return;
    this.camera.position.y = lowest;
    this.camera.lookAt(this.controls.target);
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
        const x = (ix / (n - 1) - 0.5) * terrain.size_m, z = (iz / (n - 1) - 0.5) * terrain.size_m;
        if (heights[iz * n + ix] <= (waterLevelAt(preview, x, z) ?? -Infinity) + 0.01) {
          sx += x;
          sz += z;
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

  /** Looks around with the keyboard. Returns false for a key that means nothing here. */
  lookByKey(key: string, move: boolean): boolean {
    if (!this.preview || this.walker) return false;
    if (key === "Enter") {
      const { left, top, width, height } = this.container.getBoundingClientRect();
      const x = left + width / 2, y = top + height / 2;
      if (this.brush.touch(x, y)) return true;
      this.callbacks.onSelect(this.pick({ clientX: x, clientY: y })?.id ?? null, false);
      return true;
    }
    const view = keyView(this.camera.position.toArray(), this.controls.target.toArray(), key, move);
    if (!view) return false;
    const [position, target] = view;
    if (Math.hypot(...position.map((value, i) => value - target[i])) > this.controls.maxDistance) return true;
    this.camera.position.set(...position);
    this.controls.target.set(...target);
    this.controls.update();
    return true;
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
    return { x: this.walk.x, z: this.walk.z, yaw: this.walkYaw, pitch: this.walkPitch, time: this.playTime,
      firstPerson: this.firstPerson, cycle: this.cycleTime };
  }

  restorePlayPosition(position: PlayPosition): boolean {
    if (!this.walker || !this.preview || !canWalk(position, this.preview)) return false;
    this.walk = standing(position.x, position.z);
    this.walkYaw = position.yaw;
    this.walkPitch = position.pitch;
    this.playTime = position.time;
    this.firstPerson = position.firstPerson;
    this.cycleTime = position.cycle;
    this.updateWalker(0);
    this.applyAtmosphere();
    return true;
  }

  setPlayOptions(firstPerson: boolean, cycle: boolean) {
    this.firstPerson = firstPerson;
    this.cycleTime = cycle;
    this.updateWalker(0);
  }

  /** The world on screen as a binary glTF file, made from the same shapes and surfaces. */
  exportModel(side = 2048): Promise<Blob> {
    this.settle();
    const { preview, groundMesh, aroundMesh: around, terrainSurface: surface } = this;
    if (!preview || !groundMesh || !around || !surface || !this.groundUV) return Promise.reject(new Error("Open a world before you export it."));
    this.scene.updateMatrixWorld(true);
    // A material moves the ground's places on its pictures; the natural ground needs its own.
    const natural = !preview.terrain_material, terrain = natural ? new THREE.Mesh(groundMesh.geometry.clone().setAttribute("uv", this.groundUV)) : groundMesh;
    const reach = new THREE.Box3().setFromBufferAttribute(around.geometry.attributes.position as THREE.BufferAttribute).max.x * 2;
    around.geometry.setAttribute("uv", planarUV(around.geometry, reach));
    return toGlb(worldScene({
      terrain, around, roads: this.roadGroup, water: this.waterGroup, dressing: this.dressing, objects: preview.objects,
      surfaces: this.ownSurfaces(), walls: this.buildings.pictures, sky: this.rig.state,
      ground: natural ? surface.picture(this.renderer, [terrain.geometry], side) : null,
      aroundGround: surface.picture(this.renderer, [around.geometry, terrain.geometry], this.quality.level === "low" ? side : side * 2, reach),
    })).finally(() => { if (natural) terrain.geometry.dispose(); });
  }

  /** Surfaces that were made for a single object, by its id. */
  private ownSurfaces(): Map<string, THREE.Material> {
    const surfaces = new Map<string, THREE.Material>();
    for (const [mesh, [{ id }]] of this.pickRanges) {
      if (this.objectsById.get(id)?.material && mesh.userData.kind === undefined && !surfaces.has(id)) surfaces.set(id, mesh.material as THREE.Material);
    }
    return surfaces;
  }

  /** One object as a binary glTF file, standing at the origin. */
  exportObject(id: string): Promise<Blob> {
    this.settle();
    const object = this.objectsById.get(id);
    if (!object) return Promise.reject(new Error("This object is no longer in the world."));
    const placed = { ...object, position: [0, 0, 0] as [number, number, number], rotation_y: 0 };
    return toGlb(treeKind(placed) ? exportTrees([placed])[0] : new ObjectModels(this.buildings.pictures).model(placed, this.ownSurfaces().get(id)));
  }

  /** A small JPEG of the world as it looks now. */
  async picture(): Promise<Blob | null> {
    await this.arrival.settled();
    if (!this.preview || this.disposed) return null;
    if (this.finish) this.finish.render(this.rig.state?.night ?? 0);
    else this.renderer.render(this.scene, this.camera);
    return pictureOf(this.renderer.domElement);
  }

  /** The ground point at the middle of the view, as x and z. */
  lookedAt(): [number, number] {
    const half = (this.preview?.terrain.size_m ?? 0) / 2;
    return [this.controls.target.x, this.controls.target.z].map(
      (value) => Math.min(half, Math.max(-half, value))) as [number, number];
  }

  getPlayTarget(): SceneObject | null {
    return this.preview && this.walker ? nearbyObject(this.preview.objects, this.walk.x, this.walk.z) : null;
  }

  /** Hear what happens in Play. Returns how to stop listening. */
  listen(listener: PlayListener): () => void {
    this.listener = listener;
    listener.nearby(this.nearby);
    return () => { if (this.listener === listener) this.listener = null; };
  }

  /** Let the mouse look around without holding a button. The browser asks for a click or a key first. */
  capturePointer() {
    if (!this.walker) return;
    const canvas = this.renderer.domElement;
    if (document.pointerLockElement === canvas) return;
    try {
      // Older browsers return nothing; a refusal only means that looking needs a held button.
      void Promise.resolve(canvas.requestPointerLock?.() as unknown).catch(() => {});
    } catch {
      // The same: dragging still works.
    }
  }

  holdsPointer(): boolean { return document.pointerLockElement === this.renderer.domElement; }

  /** Stop the player while a menu is open. The world goes on around them. */
  setPaused(on: boolean) {
    this.paused = on;
    this.playKeys.clear();
    this.dragPointer = null;
    if (on && this.holdsPointer()) document.exitPointerLock();
  }

  /** Where Play begins. */
  private opening(preview: Preview) {
    return openingView(preview, this.outsideHeight, this.rig.lightAt(initialTime(preview.lighting.time_of_day) * 24));
  }

  /** Whether a player can walk from where Play begins to an object. */
  canReach(id: string): boolean {
    this.settle();
    const goal = this.objectsById.get(id), spawn = this.preview && this.opening(this.preview);
    return Boolean(this.preview && goal && spawn && canReach(this.preview, spawn, goal, FOUND_AT));
  }

  startPlay(): boolean {
    this.settle();
    if (!this.preview || this.walker) return false;
    const spawn = this.opening(this.preview);
    if (!spawn) return false;
    this.playTime = initialTime(this.preview.lighting.time_of_day);
    this.editorCamera = {
      position: this.camera.position.clone(), target: this.controls.target.clone(),
      near: this.camera.near, far: this.camera.far, fov: this.camera.fov, autoRotate: this.controls.autoRotate,
    };
    this.controls.enabled = false;
    this.controls.autoRotate = false;
    if (this.selectionHelper) this.selectionHelper.visible = false;
    this.handles.select([], { ground: this.ground, half: 1 });
    this.walk = standing(spawn.x, spawn.z);
    this.walkYaw = spawn.yaw;
    this.walkPitch = 0.13;
    this.follow.setWalls(this.preview.objects);
    this.paused = this.jumpAsked = false;
    this.nearby = null;
    this.firstPerson = false;
    this.cycleTime = true;
    this.applyAtmosphere();
    const walker = this.walker = new THREE.Group();
    walker.rotation.y = this.walkYaw;
    this.scene.add(walker);
    void this.cast.invite("explorer").then((person) => {
      if (!person || this.walker !== walker) return person?.dispose();
      this.player = person;
      walker.add(person.group);
    });
    this.greet(spawn);
    this.camera.near = 0.1;
    this.camera.updateProjectionMatrix();
    window.addEventListener("keydown", this.onPlayKeyDown);
    window.addEventListener("keyup", this.onPlayKeyUp);
    window.addEventListener("blur", this.onPlayBlur);
    this.capturePointer();
    this.renderer.domElement.addEventListener("pointerdown", this.onPlayPointerDown);
    this.renderer.domElement.addEventListener("pointermove", this.onPlayPointerMove);
    this.renderer.domElement.addEventListener("pointerup", this.onPlayPointerUp);
    this.renderer.domElement.addEventListener("pointercancel", this.onPlayPointerUp);
    this.updateWalker(0);
    return true;
  }

  /** The guide waits a few steps ahead and to the side, turned to the player. */
  private greet(spawn: { x: number; z: number }) {
    if (!this.preview) return;
    for (const side of [0.95, -0.95, 1.5, -1.5, 2.2, -2.2, Math.PI]) {
      const position = { x: spawn.x - Math.sin(this.walkYaw + side) * 3.2, z: spawn.z - Math.cos(this.walkYaw + side) * 3.2 };
      if (!canWalk(position, this.preview)) continue;
      const guide = this.guide = new THREE.Group();
      this.guidePosition = position;
      guide.position.set(position.x, this.walkSurface(position.x, position.z), position.z);
      guide.rotation.y = Math.atan2(position.x - spawn.x, position.z - spawn.z);
      this.scene.add(guide);
      void this.cast.invite("guide").then((person) => {
        if (!person || this.guide !== guide) return person?.dispose();
        this.guidePerson = person;
        guide.add(person.group);
      });
      return;
    }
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
    if (this.holdsPointer()) document.exitPointerLock();
    this.dragPointer = null;
    this.scene.remove(this.walker);
    if (this.guide) this.scene.remove(this.guide);
    this.player?.dispose();
    this.guidePerson?.dispose();
    this.player = this.guidePerson = null;
    this.guide = null;
    this.guidePosition = null;
    this.walker = null;
    this.applyAtmosphere();
    this.rig.invalidate();
    if (this.editorCamera) {
      const saved = this.editorCamera;
      this.camera.position.copy(saved.position);
      this.camera.near = saved.near;
      this.camera.far = saved.far;
      this.camera.fov = saved.fov;
      this.camera.updateProjectionMatrix();
      this.controls.target.copy(saved.target);
      this.controls.autoRotate = saved.autoRotate;
      this.controls.enabled = true;
      this.controls.update();
    }
    this.editorCamera = null;
    this.setSelection(this.selected);
  }

  /** Use what is close enough: talk to the guide, or look at an object. */
  useNearby() {
    if (!this.walker || this.paused || !this.preview) return;
    if (this.guidePosition && Math.hypot(this.guidePosition.x - this.walk.x,
      this.guidePosition.z - this.walk.z) < 3.5) {
      this.listener?.use({ id: "play-guide", label: "World guide", kind: "prop",
        category: "guide", position: [this.guidePosition.x, 0, this.guidePosition.z], size: [1, 2, 1],
        rotation_y: 0, color: "#c08d50", accent: "#c08d50", emissive: 0 });
      return;
    }
    const object = nearbyObject(this.preview.objects, this.walk.x, this.walk.z);
    if (object) this.listener?.use(object);
  }

  jump() {
    if (this.walker && !this.paused) this.jumpAsked = true;
  }

  /** Walk without keys: how far a stick is pushed, from -1 to 1 each way. */
  steerBy(forward: number, right: number, run: boolean) {
    this.steer = { forward, right, run };
  }

  /** Turn the view by a distance on screen, in pixels. */
  lookBy(across: number, down: number) {
    if (!this.walker || this.paused) return;
    const { speed, inverted } = this.look;
    this.walkYaw -= across * 0.005 * speed;
    this.walkPitch = THREE.MathUtils.clamp(this.walkPitch + down * 0.004 * speed * (inverted ? -1 : 1), this.firstPerson ? -1.2 : -0.35, this.firstPerson ? 1.3 : 1.1);
  }

  /** How fast the view turns, next to 1, and whether up and down are swapped. */
  setLook(speed: number, inverted: boolean) {
    this.look = { speed, inverted };
  }

  private onPlayKeyDown = (event: KeyboardEvent) => {
    if (this.paused) return;
    if (event.code === "KeyE" && !event.repeat) return this.useNearby();
    if (event.code === "Space") {
      event.preventDefault();
      if (!event.repeat) this.jump();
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
    if (event.button !== 0 || this.paused) return;
    if (this.holdsPointer()) return;
    this.capturePointer();
    this.dragPointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
    this.renderer.domElement.setPointerCapture(event.pointerId);
  };
  private onPlayPointerMove = (event: PointerEvent) => {
    if (this.paused) return;
    let across: number, down: number;
    if (this.holdsPointer()) {
      across = event.movementX * 0.55;
      down = event.movementY * 0.55;
    } else {
      if (!this.dragPointer || this.dragPointer.id !== event.pointerId) return;
      across = event.clientX - this.dragPointer.x;
      down = event.clientY - this.dragPointer.y;
      this.dragPointer.x = event.clientX;
      this.dragPointer.y = event.clientY;
    }
    this.lookBy(across, down);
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
    const steer = this.paused ? { forward: 0, right: 0, run: false } : this.steer;
    const forward = has("w", "arrowup") - has("s", "arrowdown") + steer.forward;
    const right = has("d") - has("a") + steer.right;
    // Without a mouse, the left and right arrows turn.
    this.walkYaw += (has("arrowleft") - has("arrowright")) * delta * 1.8;
    // A stick that is only half pushed walks slowly.
    const speed = (this.playKeys.has("shift") || steer.run ? SPRINT : JOG) / Math.max(1, Math.hypot(forward, right));
    const sin = Math.sin(this.walkYaw), cos = Math.cos(this.walkYaw);
    this.walk = advance(this.walk, (-sin * forward + cos * right) * speed, (-cos * forward - sin * right) * speed, this.jumpAsked, delta, this.preview);
    this.jumpAsked = false;
    if (forward || right) {
      const turn = this.walkYaw + Math.atan2(-right, forward) - this.walker.rotation.y;
      this.walker.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-delta * 12));
    }
    const { x, z, vx, vz, jump } = this.walk, pace = Math.hypot(vx, vz);
    this.walker.position.set(x, this.walkSurface(x, z) + jump.height + 0.005, z);
    this.walker.visible = !this.firstPerson;
    this.moveBodies(delta, pace);
    const terrain = this.preview.terrain;
    this.follow.update(this.camera, delta, this.walker.position, this.walkYaw, this.walkPitch, pace, this.firstPerson,
      (px, pz) => groundHeight(terrain, px, pz), (px, pz) => this.walkSurface(px, pz));
    const guide = this.guidePosition && Math.hypot(this.guidePosition.x - x, this.guidePosition.z - z) < 3.5;
    const nearby = guide ? "Talk to the guide" : nearbyObject(this.preview.objects, x, z)?.label ?? null;
    if (nearby !== this.nearby) this.listener?.nearby(this.nearby = nearby);
  }

  /** Bodies follow what the walker did: steps match its speed, and feet find the ground. */
  private moveBodies(delta: number, pace: number) {
    const terrain = this.preview?.terrain;
    if (!terrain || !this.walker) return;
    const under = (body: THREE.Group) => {
      const { x, z } = body.position, sin = Math.sin(body.rotation.y), cos = Math.cos(body.rotation.y), here = groundHeight(terrain, x, z);
      return (ahead: number, left: number) => groundHeight(terrain, x - sin * ahead - cos * left, z - cos * ahead + sin * left) - here;
    };
    if (this.player && !this.firstPerson) this.player.animate(delta, { speed: pace, height: this.walk.jump.height }, under(this.walker));
    if (this.guidePerson && this.guide) {
      const { x, z } = this.guide.position, turn = Math.atan2(x - this.walk.x, z - this.walk.z) - this.guide.rotation.y;
      const near = Math.hypot(x - this.walk.x, z - this.walk.z) < 14;
      const glance = near ? THREE.MathUtils.clamp(Math.atan2(Math.sin(turn), Math.cos(turn)), -1.1, 1.1) : 0;
      this.guidePerson.animate(delta, { speed: 0, height: 0, glance }, under(this.guide));
    }
  }

  dispose() {
    this.stopPlay();
    this.cast.dispose();
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener("pointerdown", this.onPointerDown);
    this.renderer.domElement.removeEventListener("pointerup", this.onPointerUp);
    this.handles.dispose();
    this.brush.dispose();
    this.clearScene();
    this.forest.dispose();
    this.buildings.dispose();
    this.finish?.dispose();
    this.rig.dispose();
    this.groundTextures?.dispose();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  // ------------------------------------------------------------------ build
  private clearObjects() {
    this.mover.clear();
    this.dropTrial();
    this.brush.clear();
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
    for (const group of [this.terrainGroup, this.objectGroup, this.roadGroup, this.waterGroup]) {
      group.clear();
    }
    if (this.selectionHelper) {
      this.scene.remove(this.selectionHelper);
      this.selectionHelper.geometry.dispose();
      (this.selectionHelper.material as THREE.Material).dispose();
      this.selectionHelper = null;
    }
    this.mover.clear();
    this.dropTrial();
    this.brush.clear();
    this.groundMaterial.dispose();
    this.groundMesh = this.groundUV = null;
    for (const item of this.waterItems) item.dispose();
    this.waterItems = [];
    this.objectsById.clear();
    this.pickRanges.clear();
    this.waterNormal = null;
    this.terrainSurface = null;
    this.outsideHeight = null;
    this.groundCover = null;
    this.lampGlow = null;
    this.waterEffects = [];
    this.rain = null;
    this.rainSpan = 0;
    this.aroundMesh = null;
    this.dressing = [];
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

  /** Light the scene for its saved atmosphere, or for the hour of the day in Play. */
  private applyAtmosphere(gradual = false) {
    const preview = this.preview;
    if (!preview) return;
    const track = preview.atmosphere;
    const cursor = !track ? 0 : track.playing ? (track.cursor + this.atmosphereElapsed / track.duration) % 1 : track.cursor;
    let settings = track ? sampleAtmosphere(track, cursor) : atmosphereFromLighting(preview.lighting, preview.wind);
    if (track) {
      if (this.liveAtmosphere) this.foliageWind.time.value += settings.wind.time - this.liveAtmosphere.wind.time;
      else this.foliageWind.time.value = settings.wind.time;
      this.liveAtmosphere = settings;
    }
    if (this.walker && (this.cycleTime || !track)) settings = { ...settings, hour: this.playTime * 24 };
    this.rig.apply(settings, gradual);
    if (this.rig.state) this.buildings.light(this.rig.state, preview.lighting.neon);
    this.lampGlow?.color.setScalar(THREE.MathUtils.lerp(0.75, preview.lighting.neon ? 2.5 : 2.2, this.rig.state?.lamps ?? 0));
    if (this.rain) {
      this.rain.visible = settings.rain > 0.01;
      (this.rain.material as THREE.PointsMaterial).opacity = settings.rain * 0.65;
      this.rain.geometry.setDrawRange(0, Math.round(1800 * settings.rain));
    }
  }

  private buildTerrain(preview: Preview) {
    const { resolution, size_m, heights } = preview.terrain;
    const geometry = this.track(new THREE.PlaneGeometry(size_m, size_m, resolution - 1, resolution - 1));
    geometry.rotateX(-Math.PI / 2);
    const position = geometry.attributes.position;
    for (let i = 0; i < position.count; i++) position.setY(i, heights[i] ?? 0);
    geometry.computeVertexNormals();
    this.groundTextures ??= createGroundTextures(this.renderer, this.quality.surfaceSize);
    const masks = preview.terrain.masks;
    const surface = this.track(createTerrainSurface(preview, {
      grass: decodeMask(masks?.grass), sand: decodeMask(masks?.sand),
      rock: decodeMask(masks?.rock), snow: decodeMask(masks?.snow),
    }, this.groundTextures, this.quality));
    this.terrainSurface = surface;
    const mesh = new THREE.Mesh(geometry, surface.material);
    this.groundMesh = mesh;
    this.groundUV = geometry.getAttribute("uv").clone() as THREE.BufferAttribute;
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    this.terrainGroup.add(mesh);
    const around = this.buildSurroundings(preview, geometry, surface.material);
    const outside = around.heightAt;
    this.aroundMesh = around.mesh;
    const plants = planting(preview.theme, preview.terrain.preset);
    if (plants) {
      this.groundCover = this.track(new GroundCover(preview, plants, surface, outside, this.quality, this.foliageWind, this.rig.uniforms.lightDirection));
      this.terrainGroup.add(this.groundCover.group);
    }
    this.dressGround(preview.terrain_material ?? null);
  }

  /** Covers the ground with a chosen material, or shows the natural ground and its plants. */
  private dressGround(settings: MaterialSettings | null) {
    if (!this.groundMesh || !this.groundUV || !this.terrainSurface) return;
    if (settings) projectTerrainUV(this.groundMesh.geometry, settings, this.groundUV);
    this.groundMesh.material = settings ? this.groundMaterial.set(settings) : this.terrainSurface.material;
    if (this.groundCover) this.groundCover.group.visible = !settings;
  }

  /** Draws all water again. The old water goes last, so its shaders are still there for the new. */
  private fillWater(preview: Preview) {
    this.waterNormalTexture();
    const old = this.waterItems, others = this.disposables;
    for (const key of [...this.materialCache.keys()]) if (key.startsWith("water-")) this.materialCache.delete(key);
    this.waterGroup.clear();
    this.waterEffects = [];
    this.disposables = this.waterItems = [];
    this.buildWater(preview);
    this.buildRivers(preview.rivers);
    this.buildWaterFeatures(preview);
    this.disposables = others;
    for (const item of old) item.dispose();
  }

  /** Hills, mountains or sea bed from the terrain's edge out into the haze. */
  private buildSurroundings(preview: Preview, terrain: THREE.BufferGeometry, material: THREE.Material) {
    const land = surroundings(preview.terrain, hasSeaSurface(preview.water) ? preview.water.level_m : null, this.quality.horizonSpacing);
    this.outsideHeight = land.heightAt;
    const geometry = this.track(new THREE.BufferGeometry());
    geometry.setAttribute("position", new THREE.BufferAttribute(land.positions, 3));
    geometry.setIndex(new THREE.BufferAttribute(land.indices, 1));
    geometry.computeVertexNormals();
    // Both sides of the join get the same normals, so light runs across it without a line.
    const inside = terrain.attributes.normal, outside = geometry.attributes.normal, normal = new THREE.Vector3(), other = new THREE.Vector3();
    land.edge.forEach((point, index) => {
      normal.fromBufferAttribute(inside, point).add(other.fromBufferAttribute(outside, index)).normalize();
      inside.setXYZ(point, normal.x, normal.y, normal.z);
      outside.setXYZ(index, normal.x, normal.y, normal.z);
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    this.terrainGroup.add(mesh);
    return { mesh, heightAt: land.heightAt };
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
      material.onBeforeCompile = (shader) => {
        shader.uniforms.waterHorizon = this.rig.uniforms.horizon;
        shader.uniforms.waterSun = this.rig.uniforms.light;
        shader.uniforms.waterSunDirection = this.rig.uniforms.lightDirection;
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
      const geometry = this.track(new THREE.CircleGeometry(size * SEA_REACH, 96));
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

  private buildRivers(rivers: River[]) {
    const preview = this.preview;
    if (!preview) return;
    const material = this.waterMaterial(preview);
    for (const river of rivers) {
      if (preview.hidden_water_ids?.includes(river.id) || preview.water_features?.some((f) => f.id === river.id)) continue;
      if (river.points.length < 2) continue;
      const mesh = this.buildRibbon(river.points, river.widths_m ?? river.width_m, material, 0.3, false);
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
    width: number | number[],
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
      const half = (typeof width === "number" ? width : width[i]) / 2;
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
    const trees = this.forest.plant(objects, preview, this.outsideHeight);
    if (trees.size) this.objectGroup.add(this.forest);
    const keep = <T extends { dispose: () => void }>(item: T) => { this.objectDisposables.push(item); return item; };
    const raised = this.buildings.build(objects, (object) => pbrMaterial(object.material!, keep));
    if (raised.size) this.objectGroup.add(this.buildings);
    if (this.rig.state) this.buildings.light(this.rig.state, preview.lighting.neon);
    for (const [mesh, ranges] of this.buildings.ranges) this.pickRanges.set(mesh, ranges);
    const buckets = new Map<string, MergedBuffers>();
    const glow: MergedBuffers = { positions: [], normals: [], colors: [], ranges: [] };
    for (const object of objects) {
      this.objectsById.set(object.id, object);
      if (trees.has(object.id) || raised.has(object.id)) continue;
      const built = buildAssetGeometry(object);
      const matrix = new THREE.Matrix4().makeRotationY(object.rotation_y);
      matrix.setPosition(object.position[0], object.position[1], object.position[2]);
      if (built.solid) {
        if (object.material) {
          projectGeometry(built.solid, object.size, object.material);
          const material = pbrMaterial(object.material, keep);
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
          side: THREE.DoubleSide,
        }),
      );
      this.lampGlow = material as THREE.MeshBasicMaterial;
      this.applyAtmosphere();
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
    this.dressing = [];
    // Houses stand in their gardens; the others get a paved strip and planted beds.
    const buildings = objects.filter((object) => object.kind === "building" && planOf(object).look !== "house");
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
            tint: color(["#d8e6cf", "#ffffff", "#c9d8bd"][Math.floor(random()*3)]) });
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
      this.dressing.push(mesh);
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
    const shrubGeometry = this.track(bush(this.quality.buildingDetail > 0 ? 420 : 120));
    const shrubMaterial = this.track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }));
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
    planting.name = "Shrubs";
    this.objectGroup.add(planting);
    this.dressing.push(planting);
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
    if (this.walker || event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey || this.handles.holding || !this.selected.length) return;
    const hit = this.pick(event);
    if (hit && this.selected.includes(hit.id) && this.objectsById.has(hit.id)) this.handles.grab(event, hit.point);
  };

  private aim(clientX: number, clientY: number) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
  }

  private onPointerUp = (event: PointerEvent) => {
    if (this.handles.took() || this.walker || event.button !== 0) return;
    const distance = Math.hypot(event.clientX - this.pointerStart.x, event.clientY - this.pointerStart.y);
    if (distance > 6) return;
    const add = event.shiftKey || event.ctrlKey || event.metaKey, found = this.pick(event)?.id ?? null;
    if (found || !add) this.callbacks.onSelect(found, add);
  };

  /** The nearest object or water under the pointer, and where the pointer touches it. */
  private pick(event: { clientX: number; clientY: number }): { id: string; point: THREE.Vector3 } | null {
    this.aim(event.clientX, event.clientY);
    const pickable = [...this.objectGroup.children, ...this.buildings.children, ...this.waterGroup.children].filter((child) =>
      child === this.forest || this.pickRanges.has(child as THREE.Mesh) || child.userData.objectId || child.userData.waterId);
    const hits = this.raycaster.intersectObjects(pickable, false);
    for (const hit of hits) {
      if (hit.object === this.forest) {
        const id = this.forest.idOf(hit.instanceId);
        return id ? { id, point: hit.point } : null;
      }
      const ranges = this.pickRanges.get(hit.object as THREE.Mesh);
      if (ranges && hit.faceIndex != null) {
        const range = ranges.find(
          (item) => hit.faceIndex! >= item.start && hit.faceIndex! < item.start + item.count,
        );
        if (range) return { id: range.id, point: hit.point };
      }
      const id = (hit.object.userData.objectId ?? hit.object.userData.waterId) as string | undefined;
      if (id) return { id, point: hit.point };
    }
    return null;
  }

  // ------------------------------------------------------------------ loop
  private resize = () => {
    const width = this.container.clientWidth || 1;
    const height = this.container.clientHeight || 1;
    this.renderer.setSize(width, height, false);
    this.finish?.setSize(width, height, this.renderer.getPixelRatio());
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
        this.applyAtmosphere(true);
        this.atmosphereUpdate = 0;
      }
    }
    if (this.arrival.update(performance.now() / 1000)) this.rig.invalidate();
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
      if (this.cycleTime) this.playTime = (this.playTime + delta / PLAY_DAY_SECONDS) % 1;
      this.updateWalker(delta);
      if (performance.now() - this.lastPlayLight > 200) {
        this.applyAtmosphere(true);
        this.lastPlayLight = performance.now();
      }
    }
    else {
      this.controls.update();
      this.keepCameraAboveGround();
    }
    const focus = this.walker ? this.walker.position : this.controls.target;
    const near = this.walker ? 26 : THREE.MathUtils.clamp(this.camera.position.distanceTo(focus) * 0.55, 30, this.bounds.size * 0.4);
    this.rig.update(delta * (wind?.speed ?? 1), this.camera, focus, near, this.walker !== null, this.foliageWind.direction.value);
    if (this.forest.update(this.camera.position)) this.rig.invalidate();
    if (this.groundCover && this.preview) {
      const { x, z } = this.camera.position;
      this.groundCover.update(this.camera, groundHeight(this.preview.terrain, x, z), this.walker?.position ?? null);
    }
    this.renderer.info.reset();
    if (this.finish) this.finish.render(this.rig.state?.night ?? 0);
    else this.renderer.render(this.scene, this.camera);
    if (!this.walker) {
      this.handles.render(this.renderer);
      this.brush.render(this.renderer, this.camera);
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
