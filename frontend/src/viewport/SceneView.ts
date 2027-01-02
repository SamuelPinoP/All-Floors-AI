import * as THREE from "three";
import { holdPointer } from "./holdPointer";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { Preview, Road, SavedView, SceneObject } from "../types";
import { Air } from "./air";
import { Trodden, type Tread } from "./meadow/trodden";
import { Life } from "./life/life";
import { gradeOf, sunShare } from "./grade";
import { Arrival, arrivalParts, type ArrivalPart, type ArrivalStep } from "./arrival";
import { Buildings, chosen, ironLamps, lay, type Clad, type Own } from "./buildings/buildings";
import { doorOf } from "./buildings/doors";
import { PlainWalls } from "./buildings/models";
import { insideOf } from "./buildings/rooms";
import { buildingSites } from "./buildings/sites";
import { LampLight } from "./streets/lampLight";
import { pathStoneMaterial, pathStones } from "./streets/pathStones";
import { createRoadMaterial, lanesOf, RoadHeights, roadGeometry, type Lane } from "./streets/roads";
import { roadsBeyond } from "./streets/beyond";
import { buildAssetGeometry } from "./assets";
import { changedParts } from "./environment";
import { pavingTexture } from "./textures";
import { chooseQuality, quality, rendererName, type Quality, type QualityLevel } from "./quality";
import { CostProbe, heaviest, withTips, type Costs, type DrawCost, type Part, type Weight } from "./costs";
import { flight, SpeedTest, type SpeedResult } from "./speedTest";
import { createGroundTextures, type GroundTextures } from "./groundTextures";
import { createTerrainSurface, groundKinds, type TerrainSurface } from "./terrainSurface";
import { surroundings } from "./surroundings";
import type { Banks, Stream } from "./waters/beyond";
import { Cast } from "./character/cast";
import { Crowd, free } from "./people/crowd";
import { Ground } from "./people/ground";
import { Tailor } from "./people/tailor";
import { Trail } from "./people/trail";
import type { Person } from "./character/person";
import { exportTrees, Forest, treeKind, TreeLooks } from "./forest";
import { barkPictures } from "./treeBark";
import { GroundCover, planting, wantsFlowers } from "./groundCover";
import { firstView } from "./firstView";
import { overlook } from "./tableModel";
import { PICTURE_SIDE } from "../lib/exportPictures";
import { isBeast, Leavers, type Leaver } from "./creatures/leave";
import { inWorldSize, ObjectModels, personModel, toGlb, worldScene, type WorldParts } from "./worldExport";
import { packScene, plainName } from "./gamePack";
import { dressed, toWorkOn } from "./models/dress";
import { readModel } from "./models/files";
import { closeGlb, openGlb, without } from "./models/glbFile";
import { checkRoundTrip, isHelper } from "./models/roundTrip";
import { propFile } from "./streets/props";
import { hasSeaSurface, WADE, waterLevelAt, waterOver } from "./water";
import { Below } from "./waters/below";
import { Traces, type Happened } from "./waters/traces";
import { Wake } from "./waters/wake";
import { Reflections } from "./reflections";
import { farCity, Skyline } from "./skyline";
import { Waters } from "./waters/waters";
import { atmosphereFromLighting, resolvedLighting, sampleAtmosphere } from "./atmosphere";
import { Bounce } from "./bounce/bounce";
import { LightRig } from "./lightRig";
import { groundColour } from "./skyEnvironment";
import { Finish } from "./postprocess";
import type { AtmosphereSettings, MaterialSettings } from "../types";
import { canWalk, floorAt, groundHeight, landAt, lidOver, type Blocked } from "./playWorld";
import { changing, type GameState, type Host } from "../engine/gameWorld";
import type { Drawn } from "./liveObjects";
import { PlayStage } from "./playStage";
import type { Foe } from "../engine/foes";
import { Foes } from "./foes/foes";
import { FieldPreview } from "./magic/fieldPreview";
import { FieldPull } from "./magic/fieldPull";
import { Magic } from "./magic/magic";
import { Models } from "./magic/models";
import type { FieldPulled, FieldShown } from "../engine/fields";
import { TIMING } from "../engine/spells";
import type { Fight, Look as Gaze } from "../engine/fight";
import { underfoot, type Cover } from "../sound/hearing";
import { FightSound } from "../sound/fightSound";
import { WorldSound } from "../sound/worldSound";
import { isWinter, Weather } from "./weather";
import { Wings, type Waiting } from "./wings";
import { meadowModels } from "./meadow/leave";
import { WildBlocks } from "./wild/places";
import { Wild } from "./wild/wild";
import { woodPictures } from "./wild/wildModels";
import type { BarkKind } from "./treeShapes";
import { Rocks } from "./scenery/rocks";
import { scatterMeadow } from "./unreal/meadow";
import { unrealProject } from "./unreal/project";
import { collectPack, PackMaker, solidsOf, worldPack, type PackSource } from "./worldPack";
import { Workbench } from "./editor/workbench";
import { Turntable } from "./turntable";
import { clutterOf } from "./streets/clutter";
import { meetingView, openingView } from "./playStart";
import { FollowCamera } from "./followCamera";
import { canReach } from "./walkable";
import { advance, feetOf, paceOf, standing, tooSteep, type Walker } from "./walker";
import { contactShadowVertices } from "./contactShadows";
import { FOUND_AT, initialTime, nearbyObject, type PlayPosition } from "./playSession";
import { pbrMaterial, projectGeometry, projectTerrainUV } from "./pbr";
import { seated, shapeGround } from "./ground/shape";
import { onSolidGround } from "./ground/pads";
import { groundNormal, GroundTiles } from "./ground/tiles";
import { pictureOf } from "./picture";
import { blurSize, fieldOfView, fly, LENSES, lensOf, photoSize, type PhotoSettings } from "./photo";
import { portrait, Sitter } from "./portrait";
import { surfaceLook } from "./surfaceLook";
import type { Portrait } from "../lib/usePortraits";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { CameBack, Stand } from "../lib/designs";
import { FileStand, PersonStand, ThingStand } from "./stand";
import type { Settings } from "../lib/settings";
import { keyView, orbited } from "./keyView";
import type { Facing } from "../lib/axisBall";
import { applyLook, type WorldLook } from "./worldLook";
import { clearView, obstacle, type Box, type View } from "./cameraPath";
import { Steering } from "./steering";
import { Marquee, type Frame } from "./marquee";
import { Handles, type HandleMode } from "./handles";
import { Mover, type PickRange } from "./mover";
import { Brush, type BrushTool, type GroundSpot } from "./brush";
import { LiveMaterial } from "./liveMaterial";
import { groundPoint, poseOf, type Pose } from "./poses";

export interface MenuSpot { x: number; y: number; id: string | null; ground: [number, number, number] | null }
/** How far the view turns for each pixel the axis ball is dragged. */
const DRAG_TURN = 0.012;

/** Things further apart than this, in metres, don't fit in one look. */
const MOST_IN_SIGHT = 90;

export type Side = "above" | "front" | "back" | "left" | "right";

const plain = ({ min, max }: THREE.Box3): Box => ({ min: min.toArray(), max: max.toArray() });

export interface ViewportStats {
  fps: number;
  triangles: number;
  calls: number;
  objects: number;
  /** The graphics card that draws the world, in the browser's own words. */
  card: string;
  /** The level the world is drawn at. */
  level: QualityLevel;
  /** The world has stood still long enough for its speed to mean something. */
  settled: boolean;
}

export interface Look { position: THREE.Vector3; target: THREE.Vector3 }

/** Looks that the graphics card builds, or models that are read while `total` is 0. */
export type Loading = Waiting;

interface Callbacks {
  /** `add` keeps what was selected and adds this, or takes it out. */
  /** A click: on what, whether to add it, and whether it alone is meant when it is in a group. */
  onSelect: (id: string | null, add: boolean, alone?: boolean) => void;
  /** A click that hit no thing: the spot when grass grows there, or null. */
  onGrass?: (spot: [number, number, number] | null) => void;
  /** Everything in a frame drawn over the world. */
  onFrame: (ids: string[], add: boolean) => void;
  /** The camera faces another way. */
  onTurned: (facing: Facing) => void;
  /** Objects were dragged from one set of poses to another. */
  onPosed: (from: Pose[], to: Pose[]) => void;
  /** What a drag has done so far, or null when it is over. */
  onNote: (note: string | null) => void;
  /** The graphics card came back after it stopped. What it held is gone. */
  onRestored: () => void;
  /** A right-click: where, on what, and the ground there. */
  onMenu: (spot: MenuSpot) => void;
  /** The brush touched the ground, once or along a stroke. */
  onStroke: (path: GroundSpot[]) => void;
  onStats: (stats: ViewportStats) => void;
  /** The part of a new world that is appearing, or null when it is all there. */
  onArriving?: (part: ArrivalPart | null) => void;
  /** What a world that was just opened still waits for, and null when it is complete. */
  onLoading?: (loading: Loading | null) => void;
}

/** For a page that only plays, and so never selects, drags or paints. */
const UNHEARD: Callbacks = { onSelect() {}, onPosed() {}, onNote() {}, onMenu() {}, onFrame() {}, onTurned() {}, onStroke() {}, onStats() {}, onRestored() {} };

export interface PlayListener {
  /** The player pressed E next to something. */
  use: (object: SceneObject) => void;
  /** What E would use right now, or null. Called when it changes. */
  nearby: (label: string | null) => void;
  /** An object says something. */
  say?: (text: string, from: string | null) => void;
  /** How much was picked up, out of everything there is. */
  items?: (taken: number, total: number) => void;
  /** How much air a diver has left, from 0 to 1. Null once they have breathed in. */
  breath?: (share: number | null) => void;
  /** The player started to swim, or has solid ground under their feet again. */
  swims?: (on: boolean) => void;
  /** A rule says the game is won. */
  win?: (text: string | null) => void;
  /** A rule was switched off because it can't work. */
  trouble?: (text: string) => void;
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
/** A world shows after this long, complete or not. In milliseconds. */
const LONGEST_OPENING = 45_000;
/** Seconds that somebody can stay under water, unless the world says otherwise. After that they swim up by themselves. */
const BREATH = 45;
/** How far the camera sees, in terrain sizes: past the surroundings and the sea. */
const VIEW_REACH = 26;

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

/** How far the view turns in Play for a movement of the held mouse: 0.1 degrees for each count. */
const HELD_MOUSE = 0.35;
/** Seconds in which the view turns nearly two thirds of what the mouse asks for. */
const LOOK_SOFT = 0.02;

export class SceneView {
  private container: HTMLElement;
  private callbacks: Callbacks;
  private renderer: THREE.WebGLRenderer;
  /** The graphics card that draws, as the browser names it. */
  private card: string;
  private quality: Quality;
  private groundTextures: GroundTextures | null = null;
  private terrainSurface: TerrainSurface | null = null;
  private rig: LightRig;
  private lampGlow: THREE.MeshBasicMaterial | null = null;
  private finish: Finish | null = null;
  private air: Air | null = null;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private steering: Steering;
  /** Makes things for their pictures in the Add panel. */
  private pictured: { models: ObjectModels; trees: TreeLooks } | null = null;
  private marquee: Marquee;
  /** Which way the camera faced when that was last told. */
  private faced = new THREE.Quaternion();
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private pointerStart = { x: 0, y: 0 };
  /** What is on screen. It differs from `saved` while a change is being tried out. */
  private preview: Preview | null = null;
  private saved: Preview | null = null;
  /** An object that is being tried out: its meshes, and the surfaces chosen for them. */
  /** A creature that is being modelled, to be shown once it's here. */
  private awaits: SceneObject | null = null;
  private trial: { id: string; meshes: THREE.Mesh[]; own: Own<LiveMaterial>; pose: string } | null = null;
  private brush: Brush;
  private land: GroundTiles | null = null;
  private trail = new Trail((x, z) => this.walkSurface(x, z));
  /** Where people can walk in the world that is shown. */
  private walkable: { world: Preview; ground: Ground } | null = null;
  private groundMaterial = new LiveMaterial();
  private selected: string[] = [];
  private selectionHelper: THREE.Box3Helper | null = null;
  private handles: Handles;
  private fieldPull: FieldPull;
  private mover: Mover;
  private shadowsDue = 0;
  private arrival: Arrival;
  private wings: Wings;
  private loading: Loading | null = null;
  /** The world was put together again after a change, so what is new in it stands in for what somebody saw. */
  private mended = false;
  /** Who has their picture taken for Add. */
  private sitting: { id: string; sitter: Sitter } | null = null;
  private openedAt = 0;
  private disposed = false;
  private worldLook: WorldLook = "finished";

  /** The land around the ground you can edit. */
  private aroundMesh: THREE.Mesh | null = null;
  private dressing: THREE.Mesh[] = [];
  private terrainGroup = new THREE.Group();
  /** Where the camera was before the whole world was looked at from outside, or null. */
  private before: View | null = null;
  private tinted = false;
  private objectGroup = new THREE.Group();
  private roadGroup = new THREE.Group();
  private waters: Waters;
  private reflections: Reflections;
  private skyline: Skyline | null = null;
  private test: SpeedTest | null = null;
  private probe: CostProbe | null = null;
  private mirrored = true;
  private route: { from: THREE.Vector3; target: THREE.Vector3; spot: { x: number; y: number; z: number; yaw: number } } | null = null;
  private changedAt = 0;
  private sharpness = 1;
  private disposables: Array<{ dispose: () => void }> = [];
  private objectDisposables: Array<{ dispose: () => void }> = [];
  private objectsById = new Map<string, SceneObject>();
  private pickRanges = new Map<THREE.Mesh, Array<{ start: number; count: number; id: string }>>();
  private materialCache = new Map<string, THREE.Material>();
  private atmosphereElapsed = 0;
  private atmosphereUpdate = 0;
  private liveAtmosphere: AtmosphereSettings | null = null;
  private foliageWind = {
    time: { value: 0 },
    strength: { value: 0.35 },
    direction: { value: new THREE.Vector2(0.82, 0.57) },
  };
  private weather: Weather;
  private life: Life;
  /** Light that bounces around the viewer, from high quality up. */
  private bounce: Bounce | null = null;
  private clock = new THREE.Timer();

  private frames = 0;
  private lastStats = performance.now();
  private resizeObserver: ResizeObserver;
  private bounds = { size: 800, relief: 100, water: 0 };
  private walker: THREE.Group | null = null;
  private guide: THREE.Group | null = null;
  private guidePosition: { x: number; z: number } | null = null;
  private tailor: Tailor;
  private cast: Cast;
  private crowd: Crowd;
  private player: Person | null = null;
  private guidePerson: Person | null = null;
  private playKeys = new Set<string>();
  /** What a gamepad or a touch screen asks for, beside the keys. */
  private steer = { forward: 0, right: 0, run: false };
  private mouse = { speed: 1, inverted: false };
  /** How far the view has still to turn. It gets there within a few frames, so that the jumps of a mouse don't show. */
  private owed = { yaw: 0, pitch: 0 };
  private walk: Walker = standing(0, 0);
  /** Where Play began, and what runs in the world while it's played. */
  private spawn = { x: 0, z: 0, yaw: 0 };
  private stage: PlayStage | null = null;
  /** Enemies and spells on the screen, in a world that has any. */
  private foes: Foes | null = null;
  /** Where the grass was trodden down. */
  private trodden: Trodden;
  private magic: Magic | null = null;
  /** The models that spells of a played world send. */
  private sent: Models | null = null;
  private sound = new WorldSound();
  private fightSound = new FightSound(this.sound);
  /** A field spell that is being set up, shown in the world. */
  private field: FieldPreview | null = null;
  /** What covers the ground, for the sound of steps. */
  private cover: Cover = {};
  private follow = new FollowCamera();
  private jumpAsked = false;
  /** What the player does to the water, and how it looks from inside. */
  private readonly traces = new Traces();
  private readonly wake = new Wake();
  private readonly below = new Below();
  /** Whether the camera follows a diver, and the air they have left, from 0 to 1. */
  private diving = false;
  private breath = 1;
  private divesDown = false;
  private swims = false;
  private padUp = false;
  private padDown = false;
  private paused = false;
  /** Whoever the player talks to. */
  private partner: string | null = null;
  private nearby: string | null = null;
  private listener: PlayListener | null = null;
  private walkYaw = 0;
  private walkPitch = 0.22;
  private playTime = 0.5;
  private firstPerson = false;
  private cycleTime = true;
  private lastPlayLight = 0;
  private groundCover: GroundCover | null = null;
  private forest: Forest;
  /** Fallen trunks, bushes and other wild things. */
  private wild: Wild;
  private rocks: Rocks | null = null;
  private buildings: Buildings;
  private lampLight: LampLight;
  private haloPoints: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial> | null = null;
  private roadHeights: RoadHeights | null = null;
  private lanes: Lane[] = [];
  private roadMaterial: THREE.Material | null = null;
  private stoneMaterial: THREE.Material | null = null;
  /** The stones of each footpath. */
  private stones: THREE.Mesh[] = [];
  /** 0 when roads are dry, 1 in heavy rain. */
  private wetness = { value: 0 };
  /** Whether the player stands where the land around the world ends. */
  private ended = false;
  /** How long the player has been walking at a slope that is too steep. Below 0 it was said already, and isn't said again yet. */
  private climbs = 0;
  private outsideHeight: ((x: number, z: number) => number) | null = null;
  private outsideGround: ((x: number, z: number) => number) | null = null;
  /** The rivers that go on past the edge of the world, and the land beside them. */
  private streams: Stream[] = [];
  private outsideBanks: Banks | null = null;
  private dragPointer: { id: number; x: number; y: number } | null = null;
  private editorCamera: {
    position: THREE.Vector3; target: THREE.Vector3; near: number; far: number; fov: number; autoRotate: boolean;
  } | null = null;

  /** What someone chose in photo mode, or null outside it. The world stands still meanwhile. */
  private photo: PhotoSettings | null = null;
  private photoChanged: (settings: PhotoSettings) => void = () => {};
  private flight = { yaw: 0, pitch: 0 };
  /** While another view borrows the people to draw a photo of them. */
  private lending = false;
  /** What is held under the pointer. */
  private carried: THREE.Group | null = null;
  /** The world waits for an AI, and whether its last picture is gone. */
  private held = false;
  private wiped = false;

  /** With `still`, a view of that many pixels for a single picture, at the highest quality: nothing moves in it by itself. */
  constructor(container: HTMLElement, callbacks: Partial<Callbacks>, private still: [number, number] | null = null) {
    this.container = container;
    this.callbacks = { ...UNHEARD, ...callbacks };
    this.arrival = new Arrival((part) => this.callbacks.onArriving?.(part));

    this.quality = still ? quality("ultra") : chooseQuality();
    this.renderer = new THREE.WebGLRenderer({ antialias: this.quality.antialias, powerPreference: "high-performance" });
    this.wings = new Wings(this.renderer);
    this.card = rendererName(this.renderer.getContext());
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.info.autoReset = false;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.domElement.className = "viewport-canvas";
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.addEventListener("webglcontextlost", this.onStopped);
    this.renderer.domElement.addEventListener("webglcontextrestored", this.onBack);

    this.camera = new THREE.PerspectiveCamera(52, 1, 0.5, 20000);
    this.camera.position.set(420, 380, 520);
    this.rig = new LightRig(this.scene, this.renderer, this.quality);
    this.tailor = new Tailor(undefined, Math.min(8, this.renderer.capabilities.getMaxAnisotropy()));
    this.cast = new Cast(this.tailor, this.quality.figureDetail);
    this.crowd = new Crowd(this.tailor, this.quality.figureDetail, this.quality.figureReach);
    this.buildings = new Buildings(this.renderer, this.quality, (missing) => {
      if (missing && this.preview) { this.mended = !this.wings.opening; this.clearObjects(); this.buildObjects(this.preview.objects, this.preview); }
      this.rig.invalidate();
    }, this.foliageWind);
    this.reflections = new Reflections(this.renderer, this.quality.mirror);
    this.lampLight = new LampLight(this.quality.level === "low");
    this.weather = new Weather(this.renderer, this.quality.level, this.lampLight.light);
    this.weather.onStrike = (storm) => this.sound.thunder(storm);
    this.life = new Life(this.quality.level, this.rig.suns, this.foliageWind);
    if (this.quality.bounce) this.bounce = new Bounce(this.renderer, this.quality.bounce, this.lampLight.light, this.rig.suns[this.rig.suns.length - 1]);
    this.waters = new Waters(this.renderer, this.quality, this.reflections.uniforms, this.weather.uniforms);
    this.wild = new Wild(this.quality, () => this.rig.stale());
    this.trodden = new Trodden(this.quality.coverDensity >= 0.5);
    this.forest = new Forest(this.quality, this.foliageWind, Math.min(8, this.renderer.capabilities.getMaxAnisotropy()), this.renderer, this.trodden.uniforms);
    if (this.quality.contactSamples) {
      if (this.quality.airSteps) this.air = new Air(this.camera, { sun: this.rig.suns, lamps: this.lampLight.light }, this.quality.airSteps);
      this.finish = new Finish(this.renderer, this.scene, this.camera, this.quality.contactSamples, this.air);
      this.finish.prepare((part, target) => this.wings.prepare(part, this.camera, target));
    }

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.autoRotateSpeed = 0.7;
    this.controls.target.set(0, 40, 0);

    this.scene.add(
      this.terrainGroup,
      this.waters,
      this.roadGroup,
      this.lampLight.light,
      this.weather.group,
      this.life.group,
      ...(this.bounce ? [this.bounce.light] : []),
      this.objectGroup,
    );

    this.mover = new Mover(this.pickRanges, this.objectsById);
    this.buildings.furnished = (mesh, ranges) => this.pickRanges.set(mesh, ranges);
    this.steering = new Steering(this.camera, this.controls, this.renderer.domElement, {
      ready: () => Boolean(this.preview) && !this.walker && !this.handles.holding,
      size: () => this.bounds.size,
      lowest: (x, z) => this.lowest(x, z),
      ahead: () => this.ahead(),
      onNote: (note) => this.callbacks.onNote(note),
      onClick: (x, y) => this.openMenu(x, y),
    });
    this.handles = new Handles(this.camera, this.renderer.domElement, this.controls, {
      onChange: (poses) => this.showPoses(poses),
      onDone: (from, to) => this.callbacks.onPosed(from, to),
      onCancel: () => this.resetPoses(),
      onNote: (note) => this.callbacks.onNote(note),
    });
    this.brush = new Brush(container, (x, y) => this.groundAt(x, y, false), this.ground,
      (path) => this.callbacks.onStroke(path), (held) => this.steering.setBrushing(held), (at) => this.moveCarried(at));
    this.fieldPull = new FieldPull(this.renderer.domElement, this.camera, {
      field: () => (this.field?.pulled && !this.walker ? this.field : null),
      pull: (side, size, done) => this.field?.pulled?.({ [side]: size }, done),
      hold: (on) => { this.controls.enabled = !on; },
      note: (note) => this.callbacks.onNote(note),
    });
    this.renderer.domElement.addEventListener("pointerdown", this.onPointerDown);
    this.renderer.domElement.addEventListener("pointerup", this.onPointerUp);

    this.marquee = new Marquee(container, {
      ready: () => Boolean(this.preview) && !this.walker && !this.handles.holding && !this.steering.flying,
      hold: (on) => { this.controls.enabled = !on; },
      within: (frame) => this.within(frame),
      onPick: (ids, add) => this.callbacks.onFrame(ids, add),
    });

    this.resizeObserver = new ResizeObserver(() => this.resize());
    if (!still) this.resizeObserver.observe(container);
    this.resize();
    if (!still) this.renderer.setAnimationLoop(this.animate);
  }

  // ------------------------------------------------------------------ public
  load(preview: Preview) {
    preview = onSolidGround(preview);
    if (this.walker && this.redirect(preview)) return;
    this.arrival.stop();
    this.open(preview);
  }

  /** Shows what people agreed to do while Play goes on. False when more than people changed. */
  private redirect(preview: Preview): boolean {
    const before = this.preview, rest = (world: Preview) => ({ ...world, objects: world.objects.filter(({ kind }) => kind !== "person") });
    if (!before || changedParts(rest(before), rest(preview)).size) return false;
    this.preview = this.saved = preview;
    for (const object of preview.objects) this.objectsById.set(object.id, object);
    this.crowd.show(preview.objects, (x, z) => this.walkSurface(x, z));
    return true;
  }

  /** Shows a new world one part at a time: its land, then its water, its plants and its buildings. */
  arrive(preview: Preview) {
    preview = onSolidGround(preview);
    const [land, ...parts] = arrivalParts(preview);
    this.arrival.stop();
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      this.open(preview);
      this.callbacks.onArriving?.(null);
      return;
    }
    const bare = { ...preview, objects: [] };
    this.open(bare);
    this.rocks?.place(preview);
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
        const all = this.objectGroup.children;
        const tallest = preview.objects.reduce((most, object) =>
          ((object.kind === "tree") === plants ? Math.max(most, object.size[1]) : most), 1);
        return { rise: all.filter((item) => isPlant(item) === plants), depth: tallest,
          later: plants ? all.filter((item) => !isPlant(item)) : [] };
      },
    });
    this.waters.visible = !parts.includes("Water");
    this.arrival.start([
      { part: land, seconds: 0.4, begin: () => ({ rise: [], depth: 0 }) },
      ...parts.map((part): ArrivalStep => (part === "Water" ? {
        part, seconds: 0.9, begin: () => {
          this.waters.visible = true;
          return { rise: [this.waters], depth: Math.max(1, level - lowest) + 0.5 };
        },
      } : objects(part, part === "Plants"))),
    ]);
  }

  isArriving(): boolean {
    return this.arrival.active || this.wings.opening || this.loadsModels();
  }

  /** Models of rocks, animals and things are still being read, or trees still get their pictures. */
  private loadsModels = () => Boolean(this.rocks?.waiting || this.wild.waiting || this.buildings.props.waiting || this.forest.waiting);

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
    preview = onSolidGround(preview);
    this.stopPlay();
    this.test?.cancel();
    this.probe?.cancel();
    this.atmosphereElapsed = 0;
    this.atmosphereUpdate = 0;
    this.liveAtmosphere = null;
    if (this.preview?.wind?.time !== preview.wind?.time) this.foliageWind.time.value = preview.wind?.time ?? 0;
    this.saved = preview;
    this.waters.visible = true;
    this.show(preview, this.resolved(preview));
  }

  /** Shows changes that aren't saved yet. Null goes back to what is saved. */
  tryOut(change: Partial<Preview> | null) {
    if (!this.saved || this.walker) return;
    this.settle();
    this.show(onSolidGround(change ? { ...this.saved, ...change } : this.saved));
  }

  /** Shows one object with another look before it is saved. Null goes back. */
  tryObject(object: SceneObject | null) {
    const id = object?.id ?? this.trial?.id;
    if (!id) return;
    const saved = this.objectsById.get(id), stands = object ?? saved;
    // The handles and the outline come along.
    if (stands && this.selected.length === 1 && this.selected[0] === id) this.handles.select([poseOf(stands)], { ground: this.ground, half: this.bounds.size / 2 });
    if (object && saved && this.forest.has(id)) {
      this.forest.show(object);
      this.trial ??= { id, meshes: [], own: {}, pose: "" };
      return;
    }
    if (saved && this.crowd.preview(object ?? saved)) {
      this.trail.show(object ?? saved, this.streets);
      return;
    }
    const { props, old } = this.buildings;
    this.awaits = object && saved && props.modelOf(object, old)?.startsWith("creature/") ? object : null;
    if (this.awaits) {
      const meshes = props.dressed(this.awaits, old);
      // Modelling another one takes a moment. Until then it stays as it is.
      if (!meshes) return void props.bring(this.awaits, old).then((here) => { if (here && this.awaits === object) this.tryObject(object); });
      this.dropTrial();
      props.reset();
      props.hide(id);
      this.trial = { id, meshes, own: {}, pose: "" };
      this.scene.add(...meshes);
      this.rig.invalidate();
      return;
    }
    const pose = object ? JSON.stringify(poseOf(object)) : "";
    const looks = object ? chosen(object) : {}, sides = Object.keys(looks) as Clad[], trial = this.trial;
    if (object && sides.length && trial?.id === id && trial.meshes.length && trial.pose === pose && String(sides) === String(Object.keys(trial.own))) {
      for (const mesh of trial.meshes) {
        const side = mesh.userData.own as Clad | undefined;
        if (!side) continue;
        lay(mesh.geometry, object, side, looks[side]!);
        mesh.material = trial.own[side]!.set(looks[side]!);
      }
      return;
    }
    this.dropTrial();
    if (!object || !saved) {
      if (saved) this.forest.show(saved);
      this.mover.reset();
      this.buildings.props.reset();
      this.rig.invalidate();
      return;
    }
    this.mover.hide(id);
    this.buildings.props.hide(id);
    const live: Own<LiveMaterial> = {}, own: Own = {};
    for (const side of sides) own[side] = (live[side] = new LiveMaterial()).set(looks[side]!);
    this.trial = { id, meshes: this.buildings.draws(object) ? this.buildings.alone(object, own) : this.drawProp(object, own.walls), own: live, pose };
    if (this.trial.meshes.length) this.scene.add(...this.trial.meshes);
    this.rig.invalidate();
  }

  private drawProp(object: SceneObject, own?: THREE.Material): THREE.Mesh[] {
    const built = buildAssetGeometry(object);
    if (!built.solid) return [];
    if (object.material) projectGeometry(built.solid, object.size, object.material);
    const mesh = new THREE.Mesh(built.solid, own ?? this.materialCache.get(built.bucket) ?? this.materialCache.get("structure"));
    mesh.castShadow = mesh.receiveShadow = true;
    if (own) mesh.userData.own = "walls";
    const meshes = [mesh];
    if (built.glow && this.lampGlow) {
      meshes.push(new THREE.Mesh(built.glow, this.lampGlow));
      meshes[1].userData.part = "lights";
    }
    for (const item of meshes) {
      item.position.set(...object.position);
      item.rotation.y = object.rotation_y;
    }
    return meshes;
  }

  /** One object by itself, as it looks in the world. */
  private drawAlone(object: SceneObject): Drawn {
    const own = this.ownSurfaces().get(object.id), { glows } = this.buildings, before = glows.length;
    const draw = (item: SceneObject) => (this.buildings.draws(item) ? this.buildings.alone(item, own) : this.drawProp(item, own?.walls));
    if (object.asset?.archetype !== "door") return { meshes: draw(object), glows: glows.splice(before) };
    // A door's frame stays where it is.
    const part = (only: string) => draw({ ...object, asset: { ...object.asset!, params: { ...object.asset!.params, only } } }), frame = part("frame");
    for (const mesh of frame) mesh.userData.still = true;
    return { meshes: [...part("leaf"), ...frame], glows: glows.splice(before) };
  }

  private dropTrial() {
    if (!this.trial) return;
    for (const mesh of this.trial.meshes) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
    }
    for (const surface of Object.values(this.trial.own)) surface.dispose();
    this.trial = null;
  }

  /** Holds something under the pointer that isn't in the world yet. It comes with a brush that takes spots. */
  carry(thing: SceneObject | null) {
    if (this.carried) {
      this.carried.removeFromParent();
      this.carried.traverse((part) => { if (part instanceof THREE.Mesh) part.geometry.dispose(); });
      this.carried = null;
      this.rig.invalidate();
    }
    if (!thing) return;
    this.carried = new THREE.Group();
    this.carried.add(...this.drawAlone({ ...thing, position: [0, 0, 0], rotation_y: 0 }).meshes);
    this.scene.add(this.carried);
    const [x, z] = this.lookedAt();
    this.moveCarried([x, this.ground(x, z), z]);
  }

  /** The way that what is carried faces: to whoever looks. */
  carriedTurn(): number { return this.carried?.rotation.y ?? 0; }

  private moveCarried(at: [number, number, number] | null) {
    if (!this.carried || !at) return;
    this.carried.position.set(...at);
    this.carried.rotation.y = Math.atan2(this.camera.position.x - at[0], this.camera.position.z - at[2]);
    this.rig.stale();
  }

  /** Takes the brush out, or puts it away with null. */
  setBrush(tool: BrushTool | null) {
    this.brush.use(tool);
  }

  private show(preview: Preview, display = preview) {
    const before = this.preview, changed = before ? changedParts(before, preview) : new Set(["world"]);
    if (changed.size) this.changedAt = performance.now();
    this.preview = preview;
    this.mended = true;
    const moved = shapeGround(preview).moved.splice(0);
    if (changed.has("world")) {
      this.wings.opening = true;
      this.mended = false;
      this.openedAt = performance.now();
      this.build(preview, display, before);
      return;
    }
    if (moved.length) {
      this.land?.refresh(moved);
      this.groundCover?.refresh();
      this.waters.refresh();
    }
    if (changed.has("ground")) this.dressGround(preview.terrain_material ?? null);
    if (changed.has("grass")) this.regrow(preview);
    if (changed.has("water") || moved.length) this.waters.fill(preview, this.outsideHeight, this.streams);
    // What people do to the ground, water that they draw included, is painted on it.
    if (changed.has("objects") || changed.has("water")) this.terrainSurface?.update(preview);
    if (changed.has("water") && !changed.has("objects")) this.rocks?.place(preview);
    if (changed.has("objects")) {
      this.clearObjects();
      this.buildObjects(preview.objects, preview);
      this.rocks?.place(preview);
    }
    this.applyAtmosphere();
    if (changed.has("objects") || changed.has("ground")) { this.rig.invalidate(); this.weather.stale(); this.settleLife(preview); }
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
    this.weather.reset(isWinter(terrain));
    this.rig.setWorld(terrain.size_m, highest - Math.min(0, terrain.min_height_m ?? 0));
    this.applyAtmosphere();
    this.buildTerrain(preview);
    this.buildRoads(preview.roads, preview);
    this.buildPaths(preview);
    this.waters.fill(preview, this.outsideHeight, this.streams);
    this.air?.fill(preview, (x, z) => Math.max(Math.abs(x), Math.abs(z)) < preview.terrain.size_m / 2 ? this.ground(x, z) : this.outsideHeight?.(x, z) ?? 0);
    this.buildObjects(preview.objects, preview);
    this.settleLife(preview);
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
    this.test?.cancel();
    this.probe?.cancel();
    this.preview = this.saved = null;
    this.life.leave();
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
    this.trail.show(objects.length === 1 ? objects[0] : null, this.streets);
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

  /** How the editor works on this PC. */
  setWays({ field, mouse, look, sound, music, moveStep, turnStep }: Settings) {
    this.setVolume(sound / 100, music / 100);
    this.steering.mouse = mouse;
    this.setLook(look, false);
    this.controls.rotateSpeed = mouse;
    this.handles.setSteps(moveStep, THREE.MathUtils.degToRad(turnStep));
    const camera = this.walker ? this.editorCamera : this.camera;
    if (camera) camera.fov = field;
    if (!this.walker) this.camera.updateProjectionMatrix();
  }

  private streets = (): Ground => {
    const world = this.preview!;
    if (this.walkable?.world !== world) this.walkable = { world, ground: new Ground(world, this.wild.blocks.posts()) };
    return this.walkable.ground;
  };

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
    this.buildings.props.reset();
    for (const id of this.selected) {
      const object = this.objectsById.get(id);
      if (object && !this.crowd.move(poseOf(object))) this.forest.show(object);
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

  /** Whether a trunk or a cactus stands at a spot. */
  private inTheWay: Blocked = Object.assign((point: { x: number; z: number }, over?: number) => this.wild.blocks.at(point, undefined, over) || this.inTheWoods(point),
    { top: (point: { x: number; z: number }) => this.wild.blocks.top(point) });
  /** The trunks in the woods around the land, looked up once somebody walks out there. */
  private woods: WildBlocks | null = null;
  private inTheWoods(point: { x: number; z: number }) {
    if (Math.max(Math.abs(point.x), Math.abs(point.z)) < this.bounds.size / 2) return false;
    return (this.woods ??= new WildBlocks([], this.forest.posts(this.worldEnd))).at(point);
  }

  /** How many metres from the middle the world ends for somebody on their feet. */
  private get worldEnd() { return this.bounds.size / 2 + (this.land?.shape.beyond?.reach ?? Infinity) - 1; }

  /** Mist stands where the world ends, and is seen by whoever comes near it in Play. */
  private endOfWorld(at: { x: number; z: number } | null) {
    const end = this.worldEnd, out = at && Number.isFinite(end) ? THREE.MathUtils.smoothstep(Math.max(Math.abs(at.x), Math.abs(at.z)), end - 170, end - 60) : 0;
    this.air?.end(end, out);
    if (!this.air) this.rig.closeIn(out);
    return end;
  }

  /** What the weather has to know about the world. */
  private outdoors = {
    scene: this.scene,
    open: () => [this.rig.group, this.waters, this.selectionHelper, this.walker, this.guide, this.groundCover?.group, this.life.group].filter((item) => item !== null && item !== undefined) as THREE.Object3D[],
    waterLevel: (x: number, z: number) => (this.preview && waterLevelAt(this.preview, x, z)) ?? -1e4,
  };
  private ground = (x: number, z: number) => (this.preview ? groundHeight(this.preview.terrain, x, z) : 0);

  private showPoses(poses: Pose[]) {
    const solid = poses.filter((pose) => {
      const object = this.objectsById.get(pose.id);
      return !object || (!this.crowd.move(pose) && !this.forest.show({ ...object, ...pose }));
    });
    this.mover.show(solid);
    for (const pose of solid) this.buildings.props.move(pose.id, pose);
    if (performance.now() < this.shadowsDue) return;
    this.rig.invalidate();
    this.shadowsDue = performance.now() + 90;
  }

  /** Goes to a thing, or to where all of several are in sight. Those far from the first one are left out. */
  focus(ids: string | string[]) {
    const [id, ...more] = [ids].flat(), object = this.objectsById.get(id);
    const box = id ? this.selectionBox(id) : null;
    if (!box) return;
    const boxes = [box.clone()], size = box.getSize(new THREE.Vector3()), all = new Set([id]);
    for (const other of more) {
      const next = this.selectionBox(other), wide = next?.clone().union(box).getSize(size);
      if (!next || !wide || Math.max(wide.x, wide.z) > MOST_IN_SIGHT) continue;
      box.union(next);
      boxes.push(next);
      all.add(other);
    }
    box.getSize(size);
    let direction = new THREE.Vector3().subVectors(this.camera.position, this.controls.target).normalize();
    if (boxes.length > 1) {
      direction.y = Math.max(0.5, direction.y);
      direction.normalize();
    } else if (object?.kind === "building" && object.size[1] < 30) {
      // Low-rise facades have their balconies and doors on the local +Z side.
      // Look at that face from a near-street three-quarter angle.
      const yaw = object.rotation_y + 0.55;
      direction = new THREE.Vector3(Math.sin(yaw), 0.24, Math.cos(yaw)).normalize();
    } else if (object?.kind === "person") {
      direction = new THREE.Vector3(Math.sin(object.rotation_y + 0.4), 0.12, Math.cos(object.rotation_y + 0.4)).normalize();
    } else {
      direction.y = Math.max(0.28, direction.y);
      direction.normalize();
    }
    const longest = Math.max(size.x, size.y, size.z);
    const others = object ? this.preview!.objects.filter((other) => !all.has(other.id)).map((other) => obstacle(other) ?? plain(this.objectBox(other))) : [];
    const several = boxes.length > 1 ? boxes.map((one) => [(one.min.x + one.max.x) / 2, one.max.y - (one.max.y - one.min.y) * 0.1, (one.min.z + one.max.z) / 2] as [number, number, number]) : undefined;
    const far = several ? longest * 1.25 + 8 : longest * 2.3 + Math.max(2, Math.min(40, longest * 0.5));
    this.steering.go(clearView(plain(box), direction.toArray(), far, others, this.ground, several));
  }

  /** Stands in front of somebody, close to the face or far enough to see all of them. */
  regard(id: string, part: "face" | "body") {
    const object = this.preview?.objects.find((one) => one.id === id);
    if (object?.kind !== "person") return;
    const [x, , z] = object.position, height = object.size[1], y = Math.max(object.position[1], this.ground(x, z)), turn = object.rotation_y + 0.32;
    const [aim, far] = part === "face" ? [y + height * 0.915, height * 0.62] : [y + height * 0.52, height * 1.75];
    this.controls.minDistance = 0.3;
    this.steering.go([[x + Math.sin(turn) * far, aim + far * 0.05, z + Math.cos(turn) * far], [x, aim, z]]);
  }

  /** Looks at what is selected, or at the whole world, from one side. */
  viewFrom(side: Side) {
    if (!this.preview) return;
    const box = this.selected.reduce<THREE.Box3 | null>((all, id) => {
      const one = this.selectionBox(id);
      return one && (all ? all.union(one) : one);
    }, null);
    const size = box?.getSize(new THREE.Vector3()), { size: across } = this.bounds;
    const far = size ? Math.max(size.x, size.y, size.z) * 2.3 + 4 : across * (side === "above" ? 1.35 : 0.8);
    const target = box?.getCenter(new THREE.Vector3()) ?? new THREE.Vector3(0, side === "above" ? 0 : this.ground(0, 0), 0);
    const way = { above: [0, 1, 0.001], front: [0, 0.2, 1], back: [0, 0.2, -1], right: [1, 0.2, 0], left: [-1, 0.2, 0] }[side];
    const camera = new THREE.Vector3(...way).setLength(far).add(target);
    camera.y = Math.max(camera.y, this.lowest(camera.x, camera.z));
    this.steering.go([camera.toArray(), target.toArray()]);
  }

  /** Where the camera is and what it looks at, to keep it as a view of this world. */
  hereNow(): Omit<SavedView, "name"> {
    const near = (at: THREE.Vector3) => at.toArray().map((value) => Math.round(value * 100) / 100) as [number, number, number];
    return { position: near(this.camera.position), target: near(this.controls.target) };
  }

  /** Goes over to a view that was kept. */
  showView({ position, target }: Omit<SavedView, "name">) {
    this.controls.minDistance = Math.min(1, Math.hypot(...position.map((value, i) => value - target[i])));
    this.steering.go([position, target]);
  }

  /** Asks for the menu of what is at a point of the window. */
  openMenu(x: number, y: number) {
    this.callbacks.onMenu({ x, y, id: this.pick({ clientX: x, clientY: y })?.id ?? null, ground: this.groundAt(x, y, false) });
  }

  /** The objects whose middle shows inside a frame of the window. */
  private within({ left, top, right, bottom }: Frame): string[] {
    const rect = this.renderer.domElement.getBoundingClientRect(), at = new THREE.Vector3();
    return (this.preview?.objects ?? []).filter(({ position: [x, y, z], size }) => {
      at.set(x, y + size[1] / 2, z).project(this.camera);
      const across = rect.left + (at.x + 1) / 2 * rect.width, down = rect.top + (1 - at.y) / 2 * rect.height;
      return at.z < 1 && across >= left && across <= right && down >= top && down <= bottom;
    }).map(({ id }) => id);
  }

  /** Goes over to a spot on the ground, looking the way it does now. */
  goTo(spot: [number, number, number], far = 40) {
    const way = this.camera.position.clone().sub(this.controls.target).setLength(far);
    way.y = Math.max(way.y, far * 0.35);
    const camera = way.add(new THREE.Vector3(...spot));
    camera.y = Math.max(camera.y, this.lowest(camera.x, camera.z));
    this.steering.go([camera.toArray(), spot]);
  }

  /** Whether the whole world is looked at from outside, like a model on a table. */
  get outside(): boolean { return this.before !== null; }

  /** Flies out until the whole land fits, without haze and with what lies around it in grey. A place to go to, or nothing, brings the view back. */
  lookFromOutside(on: boolean, to?: [number, number, number]) {
    const { preview } = this;
    if (!preview || on === this.outside || this.walker) return;
    if (on) {
      this.before = [this.camera.position.toArray(), this.controls.target.toArray()];
      this.steering.go(overlook(preview.terrain, this.camera.position, this.camera.fov, this.camera.aspect));
    } else {
      const { before } = this;
      this.before = null;
      this.tinted = false;
      if (to) this.goTo(to, Math.max(30, preview.terrain.size_m * 0.08));
      else if (before) this.steering.go(before);
    }
    this.showOutside();
  }

  /** Colours by height with lines, while the world is looked at from outside. */
  tintByHeight(on: boolean) {
    this.tinted = on && this.outside;
    this.showOutside();
  }

  /** Shows or hides what differs from outside: after a change to it, and after the land was built anew. */
  private showOutside() {
    const { preview, outside } = this;
    if (!preview) return;
    if (this.skyline) this.skyline.mesh.visible = !outside;
    if (this.terrainSurface) {
      this.terrainSurface.uniforms.groundAsMap.value = this.tinted ? 1 : 0;
      this.terrainSurface.uniforms.groundFaint.value = outside ? 1 : 0;
    }
    this.dressGround(this.tinted ? null : preview.terrain_material ?? null);
    if (this.groundCover && this.tinted) this.groundCover.group.visible = false;
    this.rig.clear = outside;
    this.finish?.plain(outside);
    this.applyAtmosphere();
  }

  /** Where places stand on the screen, in pixels from its upper left corner. Null for what lies behind the camera. */
  onScreen(places: readonly [number, number, number][]): ({ x: number; y: number } | null)[] {
    const { clientWidth, clientHeight } = this.container, at = new THREE.Vector3();
    return places.map((place) => {
      at.set(...place).project(this.camera);
      return at.z < 1 && Math.abs(at.x) < 1 && Math.abs(at.y) < 1 ? { x: (at.x + 1) / 2 * clientWidth, y: (1 - at.y) / 2 * clientHeight } : null;
    });
  }

  /** The first view of the world, gliding there. */
  frameWorld() {
    const before = [this.camera.position.clone(), this.controls.target.clone()] as const;
    this.resetView();
    const view = [this.camera.position.toArray(), this.controls.target.toArray()] as View;
    this.camera.position.copy(before[0]);
    this.controls.target.copy(before[1]);
    this.steering.go(view);
  }

  /** How far away the thing in the middle of the view is. */
  private ahead(): number | null {
    const { left, top, width, height } = this.container.getBoundingClientRect(), middle = { clientX: left + width / 2, clientY: top + height / 2 };
    const thing = this.pick(middle)?.point;
    if (thing) return this.camera.position.distanceTo(thing);
    const point = this.groundAt(middle.clientX, middle.clientY, false);
    return point && this.camera.position.distanceTo(new THREE.Vector3(...point));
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

  /** The lowest the camera may be, inside the world and in the land around it. */
  private lowest(x: number, z: number): number {
    if (!this.preview || !this.outsideHeight) return -Infinity;
    const half = this.bounds.size / 2, inside = Math.abs(x) < half && Math.abs(z) < half;
    const ground = inside ? groundHeight(this.preview.terrain, x, z) : this.outsideHeight(x, z);
    return ground + this.camera.near + (inside ? 0.7 : 6);
  }

  /** Orbiting or zooming out must not end inside a hill. */
  private keepCameraAboveGround() {
    const lowest = this.lowest(this.camera.position.x, this.camera.position.z);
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
    this.steering.settle();
    const view = keyView(this.camera.position.toArray(), this.controls.target.toArray(), key, move);
    if (!view) return false;
    const [position, target] = view;
    if (Math.hypot(...position.map((value, i) => value - target[i])) > this.controls.maxDistance) return true;
    this.camera.position.set(...position);
    this.controls.target.set(...target);
    this.controls.update();
    return true;
  }

  /** Turns the view as far as the mouse was dragged, in pixels. */
  turnBy(across: number, down: number) {
    if (!this.preview || this.walker) return;
    this.steering.settle();
    this.camera.position.set(...orbited(this.camera.position.toArray(), this.controls.target.toArray(), -across * DRAG_TURN, -down * DRAG_TURN));
    this.controls.update();
  }

  /** What is right, up and towards the viewer now. */
  facing(): Facing {
    const [right, up, back] = [0, 1, 2].map((column) => new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, column).toArray());
    return { right, up, back };
  }

  toggleAutoRotate(): boolean {
    this.controls.autoRotate = !this.controls.autoRotate;
    return this.controls.autoRotate;
  }

  /** Draws the world as it is, or in a way that shows its shapes, colours or edges. */
  setWorldLook(look: WorldLook) {
    if (look === this.worldLook) return;
    this.worldLook = look;
    applyLook(this.scene, look);
    this.rig.invalidate();
  }

  isPlaying(): boolean { return this.walker !== null; }

  getPlayPosition(): PlayPosition | null {
    if (!this.walker) return null;
    return { x: this.walk.x, z: this.walk.z, ...(this.walk.on ? { y: this.walk.floor } : {}), yaw: this.walkYaw, pitch: this.walkPitch, time: this.playTime,
      firstPerson: this.firstPerson, cycle: this.cycleTime };
  }

  /** What happened in the world since Play began, for a saved game. Null when nothing can. */
  getPlayState(): GameState | null { return this.stage?.save() ?? null; }

  restorePlayPosition(position: PlayPosition, state?: GameState | null): boolean {
    if (!this.walker || !this.preview) return false;
    if (state) this.stage?.load(state);
    if (!this.stand(position.x, position.z, position.y) && !this.float(position.x, position.z)) return false;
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

  /** The world to walk through: everything where it is now. */
  private get around(): Preview { return this.stage?.world ?? this.preview!; }

  /** Put the player down at a place, on the ground or on what is under a height. */
  private stand(x: number, z: number, y?: number): boolean {
    // Somebody who saved far out in the hills comes back there.
    const { height, object } = floorAt(this.around, x, z, y ?? -Infinity), out = Math.max(Math.abs(x), Math.abs(z)) > this.bounds.size / 2 - 1;
    if (!canWalk({ x, z }, this.around, this.inTheWay, object || out ? height : undefined)) return false;
    this.walk = { ...standing(x, z), ...(object ? { floor: height, on: object.id } : {}) };
    return true;
  }

  /** Put the player in water that they can't stand in, for a game that was saved while they swam. */
  private float(x: number, z: number): boolean {
    const level = waterOver(this.around, x, z);
    if (level === null || level - landAt(this.around, x, z) <= WADE || !canWalk({ x, z }, this.around, this.inTheWay, level - WADE, true)) return false;
    this.walk = { ...standing(x, z), floor: level - WADE, level, swim: { dive: 0, sink: 0 } };
    return true;
  }

  /** What the rules of a world ask for while it's played. */
  private host: Host = {
    people: () => this.crowd.bodies(),
    say: (text, from) => this.listener?.say?.(text, from?.label ?? null),
    sound: (name, from) => this.sound.noise(name, from),
    items: (taken, total) => { this.sound.play("coin"); this.listener?.items?.(taken, total); },
    win: (text) => { this.cheer(); this.listener?.win?.(text); },
    trouble: (text) => this.listener?.trouble?.(text),
    sendPlayer: (to) => {
      if (to ? !this.stand(to[0], to[2], to[1] + 0.3) : !this.stand(this.spawn.x, this.spawn.z)) return;
      if (!to) this.walkYaw = this.spawn.yaw;
      else if (to[3] !== undefined) this.walkYaw = to[3];
      this.follow.jump();
    },
  };

  /** The world on screen as a binary glTF file, made from the same shapes and surfaces. */
  async exportModel(walls: number = PICTURE_SIDE, side = 2048): Promise<Blob> {
    this.settle();
    const [people] = await Promise.all([this.crowd.outfits("middle"), this.rocks?.ready, this.wild.ready, this.buildings.props.ready]), looks = this.treeLooks(walls);
    const { preview } = this;
    if (!preview) throw new Error("Open a world before you export it.");
    // Many of them would make a file that few programs open, so then each has less to do and a lighter body.
    const beasts = preview.objects.filter(isBeast), few = beasts.length <= 6, leavers = new Leavers(this.renderer, few ? 2048 : 1024, few ? 0 : 1), creatures = new Map<string, Leaver>();
    for (const beast of beasts) creatures.set(beast.id, await leavers.bring(beast, { title: (name) => `${beast.label} ${name}`, only: few ? undefined : ["Stand", "Walk"] }));
    const ground = this.groundParts(side);
    return toGlb(worldScene({
      ...ground.parts, roads: this.lanes, old: this.buildings.old, body: (object) => this.buildings.props.alone(object, this.buildings.old, object.kind === "vehicle" ? 1 : 0), water: this.waters, dressing: [...this.dressing, ...this.stones], scattered: [...(this.rocks?.copies() ?? []), ...this.wild.nodes(looks, this.woodLooks(walls)), ...this.buildings.props.scattered()], objects: preview.objects.map((object) => treeKind(object) ? seated(object, preview.terrain) : object), people, creatures,
      surfaces: this.ownSurfaces(), walls: this.buildings.pictures(walls), bark: looks, sky: this.rig.state,
    })).finally(() => {
      ground.done();
      for (const outfit of people.values()) free(outfit);
      leavers.dispose();
    });
  }

  /** The land and the hills around it with pictures of their surfaces, for a file. */
  private groundParts(side: number): { parts: Pick<WorldParts, "terrain" | "around" | "ground" | "aroundGround">; done: () => void } {
    const { preview, land, aroundMesh: around, terrainSurface: surface } = this;
    if (!preview || !land || !around || !surface) throw new Error("Open a world before you export it.");
    this.scene.updateMatrixWorld(true);
    // A material moves the ground's places on its pictures; the natural ground needs its own.
    const natural = !preview.terrain_material, terrain = new THREE.Mesh(land.whole(), preview.terrain_material ? this.groundMaterial.set(preview.terrain_material) : surface.material);
    const reach = new THREE.Box3().setFromBufferAttribute(around.geometry.attributes.position as THREE.BufferAttribute).max.x * 2;
    around.geometry.setAttribute("uv", planarUV(around.geometry, reach));
    return {
      parts: {
        terrain, around, ground: natural ? surface.picture(this.renderer, [terrain.geometry], side) : null,
        aroundGround: surface.picture(this.renderer, [around.geometry, terrain.geometry], this.quality.level === "low" ? side : side * 2, reach),
      },
      done: () => terrain.geometry.dispose(),
    };
  }

  /** This world as a project for Unreal, which builds its own level from it the first time it opens. */
  async exportUnreal(title: string, side: number = PICTURE_SIDE): Promise<Blob> {
    this.settle();
    await Promise.all([this.rocks?.ready, this.wild.ready, this.buildings.props.ready]);
    await this.buildings.props.lighter;
    const { preview } = this;
    if (!preview) throw new Error("Open a world before you export it.");
    const objects = preview.objects.filter((object) => !isBeast(object)).map((object) => treeKind(object) ? seated(object, preview.terrain) : object);
    const { files, placements } = await collectPack(this.packSource(objects, false, side));
    const ground = this.groundParts(4096), none = { terrain: null, ground: null, around: null, aroundGround: null }, bytes = async (scene: THREE.Scene) => new Uint8Array(await (await toGlb(scene)).arrayBuffer());
    const shared = { old: this.buildings.old, objects: [], surfaces: new Map<string, Own>(), walls: this.buildings.pictures(side), bark: this.treeLooks(side), sky: null };
    const land = await bytes(worldScene({ ...shared, ...ground.parts, roads: this.lanes, water: new THREE.Group(), dressing: this.dressing })).finally(ground.done);
    const wet = worldScene({ ...shared, ...none, roads: [], water: this.waters, dressing: [] }), water = wet.children.length ? await bytes(wet) : null;
    const begin = this.opening(preview), spot = begin ?? { x: 0, z: 0, yaw: 0 }, walkable = this.streets(), { terrain } = preview, mask = decodeMask(terrain.masks?.grass);
    const green = (x: number, z: number) => {
      if (!walkable.open(x, z) || walkable.paved(x, z) || this.roadHeights?.at(x, z)) return 0;
      const at = (value: number) => Math.round((value / terrain.size_m + 0.5) * (terrain.resolution - 1));
      return mask ? mask[at(z) * terrain.resolution + at(x)] / 255 : 1;
    };
    const names = files.filter(({ kind }) => kind === "Meadow").map(({ name }) => name), sky = this.rig.state;
    return unrealProject({
      title, files, placements, land, water, meadow: scatterMeadow(names, [spot.x, spot.z], green, (x, z) => this.ground(x, z)),
      sun: { way: [...sky?.lightDirection ?? [0.4, 0.8, 0.3]], night: sky?.night ?? 0 }, haze: sky?.hazeDensity ?? 0.001, clouds: sky?.cloud ?? 0.3, start: [spot.x, this.walkSurface(spot.x, spot.z), spot.z, spot.yaw + Math.PI / 2],
    });
  }

  /** Surfaces that were made for a single object, by its id. */
  private ownSurfaces(): Map<string, Own> {
    const surfaces = new Map<string, Own>();
    for (const [mesh, [{ id }]] of this.pickRanges) {
      const side = mesh.userData.own as Clad | undefined;
      if (side) surfaces.set(id, { ...surfaces.get(id), [side]: mesh.material as THREE.Material });
    }
    return surfaces;
  }

  private woodLooks(side: number) { return (kind: BarkKind) => woodPictures(this.renderer, kind, side); }
  private treeLooks(side: number) { return new TreeLooks((kind) => barkPictures(this.renderer, kind, side), this.renderer); }

  /** One object as a binary glTF file, standing at the origin. */
  async exportObject(id: string, side: number = PICTURE_SIDE): Promise<Blob> {
    this.settle();
    const object = this.objectsById.get(id);
    if (!object) throw new Error("This object is no longer in the world.");
    return this.modelFile(object, side);
  }

  /** The model of something that needn't be in the world, at its real size with its foot at the origin. */
  async modelFile(object: SceneObject, side: number = PICTURE_SIDE): Promise<Blob> {
    await this.buildings.props.ready;
    const { id } = object;
    const placed = { ...object, position: [0, 0, 0] as [number, number, number], rotation_y: 0 };
    // What isn't in the world may have a model that nobody has asked for yet.
    await this.buildings.props.bring(placed, this.buildings.old);
    const body = object.kind === "person" && (await this.crowd.outfits("near", id)).get(id);
    if (body) {
      const { group, clips } = personModel(placed, body);
      group.animations = clips;
      return toGlb(group).finally(() => free(body));
    }
    if (isBeast(object)) {
      const leavers = new Leavers(this.renderer, Math.max(2048, side)), { group, clips } = await leavers.bring(placed);
      group.animations = clips;
      return toGlb(group).finally(() => leavers.dispose());
    }
    // Finished models have parts and names of their own, which are what somebody needs who wants to change them.
    const { props, old } = this.buildings, car = props.carOf(object, old), brought = props.broughtFor(object, old);
    if (car) return inWorldSize(openGlb(toWorkOn(dressed(await readModel(`cars/${car.name}.glb`), `SM_${car.name}`, plainName(object.label), car.paint).buffer).buffer), object.label, car.scale, new THREE.Vector3());
    if (brought?.made) return inWorldSize(openGlb(toWorkOn(await readModel(propFile(`own/${brought.name}`))).buffer), object.label, new THREE.Vector3(...object.size).divide(brought.made.size), brought.made.foot);
    return toGlb(treeKind(placed) ? exportTrees([placed], this.treeLooks(side), 0)[0] : new ObjectModels(new PlainWalls(this.buildings.pictures(side)), undefined, undefined, this.buildings.old, (thing) => this.buildings.props.alone(thing, this.buildings.old)).model(placed, this.ownSurfaces().get(id)));
  }

  /** The models of this world, or of one object in it, as a ZIP for game engines: levels of detail, collision shapes and where each copy stands. */
  async exportPack(title: string, only?: string, side: number = PICTURE_SIDE): Promise<Blob> {
    this.settle();
    await Promise.all([this.rocks?.ready, this.wild.ready, this.buildings.props.ready]);
    await this.buildings.props.lighter;
    if (!this.preview) throw new Error("Open a world before you export it.");
    const { terrain } = this.preview, objects = this.preview.objects.map((object) => treeKind(object) ? seated(object, terrain) : object);
    return this.pack(title, only ? objects.filter(({ id }) => id === only) : objects, Boolean(only), side);
  }

  /** The same for one thing that needn't be in the world. */
  async packThing(object: SceneObject): Promise<Blob> {
    await this.buildings.props.ready;
    await this.buildings.props.lighter;
    return this.pack(object.label, [object], true, PICTURE_SIDE);
  }

  /** One thing on a stand, to turn around. Dispose of it afterwards. */
  async inspect(object: SceneObject): Promise<Turntable | null> {
    await this.buildings.props.ready;
    if (this.disposed) return null;
    if (isBeast(object)) {
      const leavers = new Leavers(this.renderer), { group, clips } = await leavers.bring({ ...object, position: [0, 0, 0], rotation_y: 0 }), done = () => leavers.dispose();
      if (this.disposed) { done(); return null; }
      return new Turntable(this.renderer, group, object.size, clips, done);
    }
    return new Turntable(this.renderer, packScene({ name: object.label, levels: new PackMaker(this.buildings, PICTURE_SIDE, this.treeLooks(PICTURE_SIDE)).levels(object), solids: solidsOf(object) }), object.size);
  }

  /** A table to change a model on. Dispose of it afterwards. */
  workbench(canvas: HTMLElement, hooks: ConstructorParameters<typeof Workbench>[2]): Workbench {
    return new Workbench(this.renderer, canvas, hooks);
  }

  /** Somebody or something that isn't in the world, to look at before it is picked. */
  async meet(object: SceneObject): Promise<Stand | null> {
    // Another car than the ones of this world has its model still to come.
    if (object.kind === "vehicle") await this.buildings.props.bring(object, this.buildings.old);
    if (object.kind !== "person") return this.disposed ? null : new ThingStand(this.renderer, this.modelAlone({ ...object, position: [0, 0, 0], rotation_y: 0 }));
    const model = await this.crowd.alone(object);
    if (!this.disposed) return new PersonStand(this.renderer, model, object.size[1]);
    // What they wear goes, and the surfaces painted for them with it.
    model.traverse((part) => { if (part instanceof THREE.Mesh) part.geometry.dispose(); });
    return null;
  }

  private pack(title: string, objects: SceneObject[], only: boolean, side: number): Promise<Blob> {
    const leavers = new Leavers(this.renderer, Math.max(2048, side));
    return worldPack(title, this.packSource(objects, only, side, leavers)).finally(() => leavers.dispose());
  }

  private packSource(objects: SceneObject[], only: boolean, side: number, leavers?: Leavers): PackSource {
    const { buildings } = this, bark = this.treeLooks(side);
    return {
      objects, creature: leavers && ((object) => leavers.bring(object)), buildings, side, bark, surfaces: this.ownSurfaces(),
      small: only ? [] : [0, 1, 2].map((level) => buildings.props.scattered(level)), rocks: only ? [] : [...(this.rocks?.copies() ?? []), ...this.wild.sculpted()], wild: only ? [] : this.wild.models(bark, this.woodLooks(side)), meadow: only || !this.preview ? [] : meadowModels(this.preview),
      height: (x, z) => this.roadHeights?.at(x, z)?.y ?? null,
      picture: async (model) => new Uint8Array(await (await new Promise<Blob>((resolve, reject) =>
        portrait(this.renderer, model).toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The picture could not be made."))), "image/png"))).arrayBuffer()),
    };
  }

  /** A model that came back from another program, next to the one that went out: what got lost on the way, and a look at it. */
  async cameBack(first: Blob, back: ArrayBuffer): Promise<CameBack> {
    const { file, mended, lost } = checkRoundTrip(openGlb(await first.arrayBuffer()), openGlb(back)), raw = closeGlb(file);
    return {
      file: new Blob([raw], { type: "model/gltf-binary" }), mended, lost,
      open: async () => {
        // Lighter copies and shapes to bump into would stand in the same place.
        const { scene } = await new GLTFLoader().parseAsync(closeGlb(without(file, isHelper)).buffer, "");
        return this.disposed ? null : new FileStand(this.renderer, scene);
      },
    };
  }

  /** A surface on a ball and a wall. */
  async surfaceLook(settings: MaterialSettings, wide: number, tall: number): Promise<HTMLCanvasElement | null> {
    return this.disposed ? null : surfaceLook(this.renderer, settings, wide, tall);
  }

  /** A picture of something that needn't be in the world, as it would stand there. */
  portrait(object: SceneObject): Portrait {
    // Whoever asks comes back for it later. The world comes first: on a PC without a strong graphics card these take seconds each.
    if (this.disposed || this.walker || this.isArriving()) return null;
    if (!this.buildings.props.has(object, this.buildings.old)) return null;
    if (this.sitting?.id !== object.id) {
      this.sitting?.sitter.dispose();
      this.sitting = { id: object.id, sitter: new Sitter(this.renderer, this.modelAlone(object)) };
    }
    const { sitter } = this.sitting;
    if (!sitter.isReady()) return "soon";
    const picture = sitter.take().toDataURL("image/png");
    sitter.dispose();
    this.sitting = null;
    return picture;
  }

  /** A model of something that needn't be in the world, kept for the next picture of it. */
  private modelAlone(object: SceneObject): THREE.Object3D {
    const { props, old } = this.buildings;
    this.pictured ??= {
      models: new ObjectModels(new PlainWalls(this.buildings.pictures(256)), undefined, 2, old, (thing) => props.alone(thing, this.buildings.old)), trees: this.treeLooks(256),
    };
    const creature = props.dressed({ ...object, position: [0, 0, 0], rotation_y: 0 }, old);
    if (creature) return new THREE.Group().add(...creature);
    return treeKind(object) ? exportTrees([object], this.pictured.trees)[0] : this.pictured.models.model(object);
  }

  /** Shows how large a field spell is and what it looks like, where Play begins. Null takes it away. With `pulled` it can be pulled longer, wider and higher, which says how large it is then. */
  showField(shown: FieldShown | null, pulled: FieldPulled | null = null) {
    if (this.disposed) return;
    if (!shown || this.walker || !this.preview) {
      if (this.field) { if (this.field.pass) this.finish?.show(null); this.field.dispose(); this.field = null; }
      return;
    }
    const before = this.field;
    if (before) {
      const was = before.shape.outline;
      before.show(shown);
      before.pulled = pulled;
      // Another outline stands in another place. One that is pulled leaves the view where it is.
      if (was === shown.shape.outline) return;
    }
    const start = before ? null : this.opening(this.preview), { target } = this.controls, yaw = start?.yaw ?? 0, ahead = { x: -Math.sin(yaw), z: -Math.cos(yaw) };
    const field = this.field ??= new FieldPreview(this.quality, this.camera, shown, { x: start?.x ?? target.x, z: start?.z ?? target.z, ahead }, (x, z) => this.walkSurface(x, z));
    field.pulled = pulled;
    if (!before) { if (field.pass) this.finish?.show(field.pass); else this.scene.add(field.scene); }
    const { from, to } = field.view(this.camera.aspect);
    from.y = Math.max(from.y, this.lowest(from.x, from.z));
    this.steering.go([from.toArray(), to.toArray()]);
  }

  /** Draws what an enemy and what a friend sees who stands in the field that is shown. */
  fieldViews(enemy: HTMLCanvasElement, friend: HTMLCanvasElement) {
    const { field, camera, rig } = this, sky = rig.state;
    if (!field || !sky || this.walker) return;
    const at = camera.position.clone(), turn = camera.quaternion.clone(), picture = this.renderer.domElement;
    for (const [canvas, whose, tall] of [[enemy, "enemy", 2.6], [friend, "friend", 1.65]] as const) {
      const { from, to } = field.inside(tall), wide = canvas.width / canvas.height, width = Math.min(picture.width, picture.height * wide), height = width / wide;
      camera.position.copy(from);
      camera.lookAt(to);
      camera.updateMatrixWorld();
      rig.around(camera);
      field.update(9, sky, this.scene.environment, whose);
      this.draw();
      canvas.getContext("2d")?.drawImage(picture, (picture.width - width) / 2, (picture.height - height) / 2, width, height, 0, 0, canvas.width, canvas.height);
    }
    camera.position.copy(at);
    camera.quaternion.copy(turn);
    camera.updateMatrixWorld();
    rig.around(camera);
    field.update(9, sky, this.scene.environment);
    this.draw();
  }

  /** A small JPEG of the world as it looks now. */
  async picture(): Promise<Blob | null> {
    await Promise.all([this.arrival.settled(), this.rocks?.ready, this.wild.ready, this.buildings.props.ready]);
    if (!this.preview || this.disposed) return null;
    if (this.finish) this.finish.render(this.rig.state?.night ?? 0);
    else this.renderer.render(this.scene, this.camera);
    return pictureOf(this.renderer.domElement);
  }

  /** Stop the world and free the camera. `changed` hears what a click on the picture sets. */
  startPhoto(changed: (settings: PhotoSettings) => void): PhotoSettings | null {
    if (!this.walker || !this.preview || this.photo) return null;
    this.playKeys.clear();
    const look = new THREE.Euler().setFromQuaternion(this.camera.quaternion, "YXZ");
    this.flight = { yaw: look.y, pitch: look.x };
    this.photoChanged = changed;
    this.renderer.domElement.addEventListener("dblclick", this.onFocusHere);
    const away = this.camera.position.distanceTo(this.walker.position.clone().setY(this.walker.position.y + 1.4));
    this.photo = {
      lens: Math.round(THREE.MathUtils.clamp(lensOf(this.camera.fov), LENSES.min, LENSES.max)), focus: Math.max(0.5, Math.round(away * 10) / 10),
      blur: 0, hour: this.playTime * 24, exposure: 0, people: true,
    };
    this.setPhoto(this.photo);
    return this.photo;
  }

  setPhoto(settings: PhotoSettings) {
    if (!this.photo) return;
    this.photo = settings;
    for (const body of [this.walker, this.guide]) if (body) body.visible = settings.people;
    this.applyAtmosphere();
    this.hover(0);
  }

  stopPhoto() {
    if (!this.photo) return;
    this.photo = null;
    this.playKeys.clear();
    this.dragPointer = null;
    this.renderer.domElement.removeEventListener("dblclick", this.onFocusHere);
    this.finish?.lens.set(1, 0);
    if (this.guide) this.guide.visible = true;
    this.applyAtmosphere();
    this.updateWalker(0);
  }

  /** Fly the camera of photo mode, and give it its lens. */
  private hover(delta: number) {
    const { photo, camera, preview, flight } = this;
    if (!photo || !preview) return;
    const reach = preview.terrain.size_m * 0.75;
    fly(camera, this.playKeys, delta, (x, z) => this.walkSurface(x, z), reach, this.bounds.relief + reach);
    if (!this.still) camera.quaternion.setFromEuler(new THREE.Euler(flight.pitch, flight.yaw, 0, "YXZ"));
    camera.fov = fieldOfView(photo.lens);
    camera.updateProjectionMatrix();
    this.finish?.lens.set(photo.focus, blurSize(photo));
  }

  /** A double click makes that place sharp. */
  private onFocusHere = (event: MouseEvent) => {
    if (!this.photo) return;
    const { left, top, width, height } = this.renderer.domElement.getBoundingClientRect(), caster = new THREE.Raycaster();
    caster.setFromCamera(new THREE.Vector2((event.clientX - left) / width * 2 - 1, 1 - (event.clientY - top) / height * 2), this.camera);
    const seen = [this.terrainGroup, this.objectGroup, this.roadGroup, ...[this.walker, this.guide].filter((body) => body?.visible)] as THREE.Object3D[];
    const hit = caster.intersectObjects(seen, true)[0];
    if (!hit) return;
    // Lenses focus on a plane, not on a sphere.
    const ahead = this.camera.getWorldDirection(new THREE.Vector3()), away = hit.point.sub(this.camera.position).dot(ahead);
    const settings = { ...this.photo, focus: Math.round(Math.max(0.3, away) * 10) / 10, blur: this.photo.blur || 0.5 };
    this.setPhoto(settings);
    this.photoChanged(settings);
  };

  /** The photo as it is framed now, up to 4K, drawn by a second view at the highest quality. `cover` is a small copy. */
  async takePhoto(): Promise<{ photo: Blob; cover: Blob | null }> {
    if (!this.photo || !this.preview) throw new Error("Photo mode isn't on.");
    // A graphics card with little memory gets a smaller picture rather than none.
    for (const across of [3840, 2560, 1920]) {
      const still = new SceneView(document.createElement("div"), {}, photoSize(this.camera.aspect, across, across * 9 / 16));
      this.lending = true;
      try {
        const taken = await still.develop(this);
        if (taken) return taken;
      } finally {
        this.lending = false;
        for (const body of [this.walker, this.guide]) if (body) this.scene.add(body);
        this.objectGroup.add(this.crowd.group);
        still.dispose();
      }
    }
    throw new Error("The graphics card could not draw this photo. Close other programs that use it and try again.");
  }

  /** Draw the very moment another view shows, with its people in it. Null when the graphics card gave up. */
  private async develop(from: SceneView): Promise<{ photo: Blob; cover: Blob | null } | null> {
    const world = from.preview!, { camera, foliageWind: wind } = this;
    this.photo = { ...from.photo! };
    this.atmosphereElapsed = from.atmosphereElapsed;
    // Doors, lifts and coins as the game has them now.
    const now = (object: SceneObject) => { const live = from.stage?.game.live.get(object.id); return !live ? [object] : live.shown ? [live.object] : []; };
    this.open({ ...world, objects: world.objects.filter((object) => object.kind !== "person").flatMap(now) });
    this.weather.follow(from.weather);
    if (this.rig.clouds && from.rig.clouds) this.rig.clouds.follow(from.rig.clouds);
    wind.time.value = from.foliageWind.time.value;
    camera.position.copy(from.camera.position);
    camera.quaternion.copy(from.camera.quaternion);
    camera.near = from.camera.near;
    for (const body of [from.walker, from.guide]) if (body) this.scene.add(body);
    this.objectGroup.add(from.crowd.group);
    await this.rocks?.ready;
    // Pictures that people put on their own objects load by themselves.
    for (let i = 0; i < 3; i++) {
      this.hover(0);
      this.frame(0);
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
    this.rig.clouds?.finish();
    this.bounce?.finish();
    this.rig.invalidate();
    this.frame(0);
    const canvas = this.renderer.domElement;
    if (this.renderer.getContext().isContextLost()) return null;
    const cover = pictureOf(canvas), photo = new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    const taken = await photo;
    return taken && { photo: taken, cover: await cover };
  }

  /** Where the camera is and what it looks at, for a view that takes over from this one. */
  viewpoint(): Look { return { position: this.camera.position.clone(), target: this.controls.target.clone() }; }

  lookFrom({ position, target }: Look) {
    this.camera.position.copy(position);
    this.controls.target.copy(target);
    this.controls.update();
  }

  /** Draws fewer pixels, from 1 for all of them down. */
  setSharpness(share: number) {
    this.sharpness = share;
    this.resize();
  }

  /** Fly once through the world and say how fast it draws. Null when something gets in the way. */
  measure(): Promise<SpeedResult | null> {
    if (!this.preview || this.walker || this.test || this.probe || this.arrival.active) return Promise.resolve(null);
    this.setSelection([]);
    const back = this.viewpoint();
    this.resetView();
    const from = this.camera.position.clone(), target = this.controls.target.clone();
    const spot = openingView(this.preview, this.outsideHeight, this.rig.lightAt(12), this.inTheWay) ?? { x: target.x, z: target.z, yaw: 0 };
    this.route = { from, target, spot: { ...spot, y: this.walkSurface(spot.x, spot.z) } };
    this.controls.enabled = false;
    return new Promise((resolve) => {
      this.test = new SpeedTest(this.renderer.getContext() as WebGL2RenderingContext, (result) => {
        const { triangles, calls } = this.renderer.info.render, { width, height } = this.renderer.domElement;
        this.test = this.route = null;
        this.controls.enabled = true;
        this.lookFrom(back);
        resolve(result && { ...result, level: this.quality.level, width, height, triangles, calls });
      });
    });
  }

  /** Say what each part of the picture on screen costs, and which objects are the heaviest. Null when something gets in the way. */
  findCosts(): Promise<Costs | null> {
    if (!this.preview || this.walker || this.test || this.probe || this.arrival.active) return Promise.resolve(null);
    const gl = this.renderer.getContext() as WebGL2RenderingContext, pixel = new Uint8Array(4), { shadowMap, info } = this.renderer;
    // Reading a pixel waits until the graphics card has finished what it was told to draw.
    const finished = () => { gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); };
    let first: (() => void) | null = null;
    const draw = (): DrawCost => {
      finished();
      const began = performance.now();
      info.reset();
      first?.();
      this.draw();
      finished();
      return { ms: performance.now() - began, triangles: info.render.triangles, calls: info.render.calls };
    };
    const without = (find: () => THREE.Object3D[]) => () => {
      const shown = find().filter(({ visible }) => visible);
      for (const object of shown) object.visible = false;
      return () => { for (const object of shown) object.visible = true; };
    };
    const own: THREE.Object3D[] = [this.forest, this.buildings, this.crowd.group, this.wild];
    const parts: Array<Part & { here?: boolean }> = [
      { name: "ground", change: without(() => this.terrainGroup.children.filter((child) => child !== this.rocks)) },
      { name: "rocks", here: this.rocks !== null && this.rocks.children.length > 0, change: without(() => this.rocks ? [this.rocks] : []) },
      { name: "grass", here: this.groundCover !== null, change: without(() => this.groundCover ? [this.groundCover.group] : []) },
      { name: "wild", here: this.wild.children.length > 0, change: without(() => [this.wild]) },
      { name: "trees", here: this.forest.parent !== null, change: without(() => [this.forest]) },
      { name: "buildings", here: this.buildings.parent !== null, change: without(() => [this.buildings]) },
      { name: "streets", here: this.roadGroup.children.length > 0, change: without(() => [this.roadGroup]) },
      { name: "things", change: without(() => this.objectGroup.children.filter((child) => !own.includes(child))) },
      { name: "life", change: without(() => [this.life.group]) },
      { name: "people", here: this.crowd.weights().length > 0, change: without(() => [this.crowd.group]) },
      { name: "water", here: this.waters.children.length > 0, change: without(() => [this.waters]) },
      { name: "mirror", here: this.reflections.on, change: () => { this.mirrored = false; return () => { this.mirrored = true; }; } },
      { name: "finish", here: this.finish !== null, change: () => { this.finish?.plain(true); return () => this.finish?.plain(false); } },
      // As in play, where the sun moves: a part of its bounced light, and the sharpest shadows, are drawn anew in every picture.
      { name: "bounce", adds: true, here: this.bounce !== null, change: () => { first = () => this.bounce?.again(); return () => { first = null; }; } },
      { name: "shadows", adds: true, change: () => { this.rig.refresh(); return () => { shadowMap.needsUpdate = false; }; } },
    ];
    return new Promise((resolve) => {
      const probe = new CostProbe(parts.filter(({ here }) => here !== false), draw, (found) => {
        this.probe = null;
        const { level } = this.quality;
        resolve(found && { ...found, level, parts: withTips(found.parts, found.frame, level), things: heaviest(this.weights(), this.objectsById, found.parts, found.frame) });
      });
      this.probe = probe;
    });
  }

  /** Tries one part of the picture. What the screen shows is drawn afterwards, as always. */
  private tryPart(work: number) {
    const { shadowMap } = this.renderer, waiting = shadowMap.needsUpdate;
    shadowMap.needsUpdate = false;
    this.probe?.step(work);
    shadowMap.needsUpdate = waiting;
  }

  /** How many triangles each object brings to the picture. */
  private weights(): Weight[] {
    const made: Weight[] = [...this.pickRanges].flatMap(([mesh, ranges]) => {
      const part = mesh.parent === this.buildings ? "buildings" as const : "things" as const;
      return ranges.map(({ id, count }) => ({ id, part, triangles: count }));
    });
    return [...made, ...this.forest.weights().map((tree) => ({ ...tree, part: "trees" as const })), ...this.crowd.weights().map((person) => ({ ...person, part: "people" as const }))];
  }

  /** Gets what is new ready to be drawn. True while a world that was just opened isn't complete, so there is nothing to see yet. */
  private waits(): boolean {
    const { wings, arrival } = this;
    wings.usher(this.scene, this.camera, this.finish?.target ?? null, this.mended);
    this.mended = false;
    const late = performance.now() - this.openedAt > LONGEST_OPENING, models = !arrival.active && this.loadsModels();
    if (wings.opening && (late || !wings.waiting && !models)) wings.open();
    const { waiting, opening } = wings, loading: Loading | null = opening || arrival.active ? waiting ?? (models ? { done: 0, total: 0 } : null) : null;
    if (loading?.done !== this.loading?.done || loading?.total !== this.loading?.total) this.callbacks.onLoading?.(loading);
    this.loading = loading;
    return opening;
  }

  /** One picture of the world. */
  private draw() {
    // What was made since the last frame gets the same look.
    if (this.worldLook !== "finished") applyLook(this.scene, this.worldLook);
    if (this.mirrored) this.drawReflections();
    // Film and glow belong to the finished world, and would change the colours that somebody wants to see.
    if (this.finish && (this.worldLook === "finished" || this.worldLook === "clay")) this.finish.render(this.rig.state?.night ?? 0);
    else this.renderer.render(this.scene, this.camera);
  }

  private fly(share: number) {
    if (!this.route) return;
    const { position, target } = flight(share, this.route.from, this.route.target, this.route.spot);
    this.camera.position.copy(position);
    this.camera.lookAt(target);
    // Shadows and detail follow this point, as they do when a person flies.
    this.controls.target.copy(target);
  }

  /** The ground point at the middle of the view, as x and z. */
  lookedAt(): [number, number] {
    const half = (this.preview?.terrain.size_m ?? 0) / 2;
    return [this.controls.target.x, this.controls.target.z].map(
      (value) => Math.min(half, Math.max(-half, value))) as [number, number];
  }

  /** Where the person looks from, as x and z. */
  lookedFrom(): [number, number] {
    return [this.camera.position.x, this.camera.position.z];
  }

  getPlayTarget(): SceneObject | null {
    return this.preview && this.walker ? nearbyObject(this.crowd.now(this.around.objects), this.walk.x, this.walk.z, this.walk.on) : null;
  }

  /** Hear what happens in Play. Returns how to stop listening. */
  listen(listener: PlayListener): () => void {
    this.listener = listener;
    listener.nearby(this.nearby);
    if (this.stage) listener.items?.(this.stage.game.taken, this.stage.game.total);
    return () => { if (this.listener === listener) this.listener = null; };
  }

  /** Let the mouse look around without holding a button. The browser asks for a click or a key first. */
  capturePointer() {
    if (!this.walker) return;
    const canvas = this.renderer.domElement;
    if (document.pointerLockElement === canvas) return;
    void holdPointer(canvas, () => Boolean(this.walker) && !this.paused);
  }

  /** How loud a world is while it's played, from 0 to 1. */
  setVolume(volume: number, music = volume) { this.sound.setVolume(volume, music); }

  /** The sound of having won. */
  cheer() { this.sound.play("win"); }

  holdsPointer(): boolean { return document.pointerLockElement === this.renderer.domElement; }

  /** Stop the player while a menu is open. The world goes on around them. */
  setPaused(on: boolean) {
    this.paused = on;
    this.sound.pause(on);
    this.playKeys.clear();
    this.dragPointer = null;
    if (on && this.holdsPointer()) document.exitPointerLock();
  }

  /** Somebody turns to the player to talk, until this is called with null. Their mouth moves while they say something. */
  talkTo(id: string | null) {
    this.partner = id;
    this.setPaused(id !== null);
    // The world goes on around them, only softer.
    this.sound.pause(false);
    this.sound.hush(id !== null);
    this.crowd.talk(id);
  }

  saySomething(on: boolean) { this.crowd.speak(on); }

  /** Where somebody is now, or null when they aren't in this world. */
  whereIs(id: string): [number, number] | null {
    const at = this.crowd.now(this.preview?.objects ?? []).find((object) => object.id === id)?.position;
    return at ? [at[0], at[2]] : null;
  }

  /** Where Play begins. */
  private opening(preview: Preview) {
    return openingView(preview, this.outsideHeight, this.rig.lightAt(initialTime(preview.lighting.time_of_day) * 24), this.inTheWay);
  }

  /** Where Play begins, as x and z, and the way the player looks then. */
  playStart(): [number, number, number] | null {
    this.settle();
    const spawn = this.preview && !this.walker && this.opening(this.preview);
    return spawn ? [spawn.x, spawn.z, spawn.yaw] : null;
  }

  /** Whether a player can walk from where Play begins to an object. */
  canReach(id: string): boolean {
    this.settle();
    const goal = this.objectsById.get(id), spawn = this.preview && this.opening(this.preview);
    // A door opens and a coin is picked up, so neither closes the way.
    const still = this.preview && { ...this.preview, drawn: this.preview, objects: this.preview.objects.filter(({ parts }) => !parts?.motion && !parts?.item) };
    return Boolean(still && goal && spawn && canReach(still, spawn, goal, FOUND_AT, this.inTheWay));
  }

  /** Begins to play, or to play in front of an enemy that somebody wants to meet. */
  startPlay(meet?: string): boolean {
    this.settle();
    this.test?.cancel();
    this.probe?.cancel();
    if (!this.preview || this.walker) return false;
    this.lookFromOutside(false);
    this.showField(null);
    this.steering.settle();
    const enemy = meet ? this.objectsById.get(meet) : undefined;
    const spawn = enemy && meetingView(this.preview, enemy, this.outsideHeight, this.inTheWay) || this.opening(this.preview);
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
    this.spawn = spawn;
    this.walkYaw = spawn.yaw;
    this.walkPitch = 0.13;
    this.beginStage(this.preview);
    const { grass, sand, rock, snow } = this.preview.terrain.masks ?? {};
    this.cover = { grass: decodeMask(grass), sand: decodeMask(sand), rock: decodeMask(rock), snow: decodeMask(snow) };
    this.sound.start(this.preview, () => this.stage?.sounding() ?? []);
    this.follow.setWalls(this.preview.objects.filter(({ id }) => !this.stage?.apart.has(id)));
    this.follow.setDoors(this.stage?.closed ?? []);
    this.paused = this.jumpAsked = false;
    this.nearby = null;
    this.firstPerson = false;
    this.cycleTime = true;
    this.applyAtmosphere();
    this.breath = 1;
    this.diving = this.divesDown = this.swims = false;
    this.scene.add(this.wake.group, this.below.mesh);
    const walker = this.walker = new THREE.Group();
    walker.rotation.y = this.walkYaw;
    this.scene.add(walker);
    void this.cast.invite("explorer").then((person) => {
      if (!person || this.walker !== walker) return person?.dispose();
      this.player = person;
      walker.add(person.group);
    });
    this.greet(spawn);
    this.crowd.play(this.streets);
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

  /** Take the objects that can move out of the world's own meshes, and set the rules going. */
  private beginStage(preview: Preview) {
    if (!PlayStage.needed(preview)) return;
    const stage = this.stage = new PlayStage(preview, this.host, { at: (x, z) => this.roadHeights?.at(x, z) ?? null, shape: () => (this.roadGroup.children[0] as THREE.Mesh | undefined)?.geometry ?? null }, ({ kind }) => kind !== "tree" && kind !== "person",
      (object) => this.drawAlone(object), () => this.glowTexture(), {
        draw: (id) => { const { building, leaf } = doorOf(id)!, object = this.objectsById.get(building); return object ? this.buildings.leaf(object, leaf) : []; },
        hide: (id, hidden) => { if (hidden) this.mover.hide(id); else this.mover.bring(id); },
      }, () => {
        const land = this.streets();
        return { height: (x, z) => this.walkSurface(x, z), open: (x, z) => land.open(x, z), way: (from, to) => land.way(from, to) };
      });
    for (const id of stage.apart) { this.mover.hide(id); this.buildings.props.hide(id); }
    this.lightLamps(({ parts }) => !parts?.light);
    stage.knock = (object, force) => this.sound.knock(object, force);
    stage.swung = (door, open) => { this.sound.door(door, open); this.follow.setDoors(stage.closed); };
    this.scene.add(stage.objects, stage.doors);
    if (stage.fight) this.beginFight(stage.fight);
  }

  private beginFight(fight: Fight) {
    const ground = (x: number, z: number) => this.walkSurface(x, z);
    this.crowd.side([...fight.allies, ...fight.foes.flatMap(({ foe }) => (foe.home.kind === "person" ? [foe] : []))]);
    this.foes = new Foes(fight, this.quality.level === "low", ground, (text) => this.host.trouble(text));
    this.sent = new Models((object) => this.modelFile(object, 512));
    this.magic = new Magic(this.quality, this.camera, this.foes, ground, this.sent);
    void this.magic.expect(fight.spells);
    this.scene.add(this.foes, this.magic.solid);
    const { pass, scene } = this.magic, { finish, wings } = this;
    if (!pass || !finish) { this.scene.add(scene); return; }
    finish.show(pass);
    for (const part of [scene, pass.sheet]) wings.prepare(part, this.camera, finish.target);
  }

  /** What fights in the world while it's played: health, spells and who is aimed at. Null in a world without any. */
  get fight(): Fight | null { return this.stage?.fight ?? null; }

  /** Where the player looks, from their eyes. */
  private gaze(): Gaze {
    const flat = Math.cos(this.walkPitch), { x, y, z } = this.walker!.position;
    return { from: [x, y + 1.6, z], way: [-Math.sin(this.walkYaw) * flat, -Math.sin(this.walkPitch), -Math.cos(this.walkYaw) * flat] };
  }

  /** Cast the spell on a key. Says whether there was one that was ready. */
  castSpell(key: string): boolean {
    return Boolean(this.walker && !this.paused && this.fight?.cast(key, this.gaze()));
  }

  /** Aim at the next enemy in view. */
  aimNext() { if (this.walker && !this.paused) this.fight?.next(this.gaze()); }

  /** The enemy that is aimed at, in the picture: the middle of its body, the top of its head and how tall it is, in pixels. Null when it's out of sight. */
  aimedAt(): { foe: Foe; x: number; y: number; top: number; high: number } | null {
    const foe = this.walker && this.fight?.target;
    if (!foe) return null;
    const { clientWidth: width, clientHeight: height } = this.renderer.domElement;
    const show = (up: number) => {
      const spot = new THREE.Vector3(foe.x, foe.y + foe.tall * up, foe.z).project(this.camera);
      return { x: (spot.x + 1) / 2 * width, y: (1 - spot.y) / 2 * height, z: spot.z };
    };
    const body = show(0.56), head = show(1.1), foot = show(0);
    if (body.z > 1 || body.x < -width * 0.05 || body.x > width * 1.05) return null;
    return { foe, x: body.x, y: body.y, top: Math.max(56, head.y), high: Math.max(1, foot.y - head.y) };
  }

  private endStage() {
    if (!this.stage) return;
    this.finish?.show(null);
    this.magic?.dispose();
    this.sent?.dispose();
    this.sent = null;
    this.foes?.dispose();
    this.magic = this.foes = null;
    this.crowd.side(null);
    this.follow.focus = 0;
    this.stage.dispose();
    this.stage = null;
    this.mover.reset();
    this.buildings.props.reset();
    this.lightLamps();
  }

  /** The light of the world's lamps on the ground, without those that a rule can switch. */
  private lightLamps(which: (object: SceneObject) => boolean = () => true) {
    if (!this.preview) return;
    const glows = this.buildings.glows.filter(({ id }) => { const object = id && this.objectsById.get(id); return !object || which(object); });
    this.lampLight.set(glows, this.preview.terrain.size_m, this.ground, this.quality.lampCells);
    this.showHalos(which);
  }

  /** The guide waits a few steps ahead and to the side, turned to the player. */
  private greet(spawn: { x: number; z: number }) {
    if (!this.preview) return;
    for (const side of [0.95, -0.95, 1.5, -1.5, 2.2, -2.2, Math.PI]) {
      const position = { x: spawn.x - Math.sin(this.walkYaw + side) * 3.2, z: spawn.z - Math.cos(this.walkYaw + side) * 3.2 };
      if (!canWalk(position, this.preview, this.inTheWay)) continue;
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
    this.trodden.clear();
    this.stopPhoto();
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
    this.scene.remove(this.wake.group, this.below.mesh);
    this.below.show(null, null);
    this.rig.dive(null, 0);
    this.endOfWorld(null);
    this.ended = false;
    this.sound.stop();
    this.endStage();
    this.crowd.play(null);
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
    if (this.nearby) this.sound.play("use");
    if (this.stage?.use()) return;
    if (this.guidePosition && Math.hypot(this.guidePosition.x - this.walk.x,
      this.guidePosition.z - this.walk.z) < 3.5) {
      this.listener?.use({ id: "play-guide", label: "World guide", kind: "prop",
        category: "guide", position: [this.guidePosition.x, 0, this.guidePosition.z], size: [1, 2, 1],
        rotation_y: 0, color: "#c08d50", accent: "#c08d50", emissive: 0 });
      return;
    }
    const object = nearbyObject(this.crowd.now(this.around.objects), this.walk.x, this.walk.z, this.walk.on);
    if (object) this.listener?.use(object);
  }

  jump() {
    if (this.walker && !this.paused) this.jumpAsked = true;
  }

  /** Dive without keys, while a button is held. */
  dive(on: boolean) { this.divesDown = on; }

  /** Whether the player swims now. */
  get swimming(): boolean { return Boolean(this.walk.swim); }

  /** Swim up or down with the buttons of a gamepad. */
  swimBy(up: boolean, down: boolean) {
    if (up !== this.padUp) { this.padUp = up; if (up) this.playKeys.add(" "); else this.playKeys.delete(" "); }
    if (down !== this.padDown) { this.padDown = down; this.divesDown = down; }
  }

  /** Walk without keys: how far a stick is pushed, from -1 to 1 each way. */
  steerBy(forward: number, right: number, run: boolean) {
    this.steer = { forward, right, run };
  }

  /** Turn the view by a distance on screen, in pixels. */
  lookBy(across: number, down: number) {
    if (!this.walker || this.paused) return;
    const { speed, inverted } = this.mouse;
    this.owed.yaw -= across * 0.005 * speed;
    this.owed.pitch += down * 0.004 * speed * (inverted ? -1 : 1);
  }

  /** Turns the view towards where the mouse wants it: more than half of the way in a frame. */
  private turnView(delta: number) {
    const share = 1 - Math.exp(-delta / LOOK_SOFT), yaw = this.owed.yaw * share, pitch = this.owed.pitch * share;
    this.owed = { yaw: this.owed.yaw - yaw, pitch: this.owed.pitch - pitch };
    this.walkYaw += yaw;
    if (pitch) this.walkPitch = THREE.MathUtils.clamp(this.walkPitch + pitch, this.firstPerson ? -1.2 : -0.35, this.firstPerson ? 1.3 : 1.1);
  }

  /** How fast the view turns, next to 1, and whether up and down are swapped. */
  setLook(speed: number, inverted: boolean) {
    this.mouse = { speed, inverted };
  }

  private onPlayKeyDown = (event: KeyboardEvent) => {
    if (this.photo) {
      const key = event.key.toLowerCase(), arrow = key.startsWith("arrow");
      // Arrows belong to the slider someone is moving.
      if (event.ctrlKey || event.metaKey || !["w", "a", "s", "d", "q", "e", "shift"].includes(key) && !(arrow && !(event.target instanceof HTMLInputElement))) return;
      event.preventDefault();
      this.playKeys.add(key);
      return;
    }
    if (this.paused) return;
    if (event.code === "KeyE" && !event.repeat) {
      // The letter would land in the box that opens to talk.
      event.preventDefault();
      return this.useNearby();
    }
    if (event.code === "Space") {
      event.preventDefault();
      if (!event.repeat) this.jump();
      // Held under water, it swims up.
      this.playKeys.add(" ");
      return;
    }
    // In the water this key dives, whatever it casts on land.
    if (event.code === "KeyC" && this.walk.swim && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      this.playKeys.add("c");
      return;
    }
    if (event.code === "Tab" && this.fight?.foes.length) {
      event.preventDefault();
      if (!event.repeat) this.aimNext();
      return;
    }
    const key = event.key.toLowerCase();
    if (!event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey && this.castSpell(key)) return;
    if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "shift"].includes(key)) {
      event.preventDefault();
      this.playKeys.add(key);
    }
  };
  private onPlayKeyUp = (event: KeyboardEvent) => { this.playKeys.delete(event.key.toLowerCase()); };
  private onPlayBlur = () => { this.playKeys.clear(); this.dragPointer = null; };
  private onPlayPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 || this.paused && !this.photo) return;
    if (this.holdsPointer()) return;
    if (!this.photo) this.capturePointer();
    this.dragPointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
    this.renderer.domElement.setPointerCapture(event.pointerId);
  };
  private onPlayPointerMove = (event: PointerEvent) => {
    if (this.paused && !this.photo) return;
    let across: number, down: number;
    if (this.holdsPointer()) {
      across = event.movementX * HELD_MOUSE;
      down = event.movementY * HELD_MOUSE;
    } else {
      if (!this.dragPointer || this.dragPointer.id !== event.pointerId) return;
      across = event.clientX - this.dragPointer.x;
      down = event.clientY - this.dragPointer.y;
      this.dragPointer.x = event.clientX;
      this.dragPointer.y = event.clientY;
    }
    if (!this.photo) return this.lookBy(across, down);
    // A long lens turns slowly, so the picture follows the hand.
    const turn = 0.0052 * this.camera.fov / 58;
    this.flight.yaw += across * turn;
    this.flight.pitch = THREE.MathUtils.clamp(this.flight.pitch + down * turn, -1.5, 1.5);
  };
  private onPlayPointerUp = () => { this.dragPointer = null; };

  /** The mirrored picture for the nearest water, or for the wet street the viewer looks at. */
  private drawReflections() {
    const { x, z } = this.walker?.position ?? this.controls.target, street = this.wetness.value > 0.05 && this.preview;
    this.reflections.render(this.scene, this.camera, [
      this.waters.shiny(this.camera.position), street ? { level: this.walkSurface(x, z), away: 0 } : null,
    ], [this.waters, this.roadGroup, ...(this.groundCover ? [this.groundCover.group] : [])]);
  }

  /** Rain, snow and what they leave on the land. */
  private drawWeather(delta: number) {
    const { preview, weather } = this;
    if (!preview) return;
    weather.update(delta, this.camera, this.foliageWind, this.walker === null, this.outdoors);
    const { lying, lightning } = weather;
    // A city of neon has always just had rain.
    this.wetness.value = Math.max(lying.wet, preview.lighting.neon ? 0.85 : 0) * (1 - lying.snow * 0.8);
    this.rig.weather(lying, lightning);
  }

  /** Everybody and everything that presses the grass where it is. */
  private *treads(): Generator<Tread> {
    const { walker, stage } = this;
    if (walker) { const { x, y, z } = walker.position; yield { key: walker, x, y, z, wide: 0.5 }; }
    for (const at of this.crowd.bodies()) yield { key: at, x: at.x, y: at.y, z: at.z, wide: 0.45 };
    for (const live of stage?.game.live.values() ?? []) {
      const { shown, foe, ally, object: { position: [x, y, z], size } } = live, body = foe ?? ally;
      // What floats or flies touches nothing.
      if (body && shown) { if (!(foe && ["float", "fly"].includes(foe.moves))) yield { key: live, x: body.x, y: body.y, z: body.z, wide: Math.max(0.4, body.wide * 0.55) }; }
      else if (shown && (live.home.parts?.body ?? live.home.parts?.motion)) yield { key: live, x, y, z, wide: Math.min(3, Math.max(0.3, Math.max(size[0], size[2]) * 0.55)) };
    }
  }

  /** Tells leaves, butterflies and birds what the world is like. */
  private settleLife(preview: Preview) {
    const ground = (x: number, z: number) => Math.max(Math.abs(x), Math.abs(z)) < preview.terrain.size_m / 2 ? this.ground(x, z) : this.outsideHeight?.(x, z) ?? 0;
    this.life.settle(preview, { ground, water: this.outdoors.waterLevel, meadow: (x, z) => this.grassAt(x, z) });
  }

  /** Leaves that fall, seeds in the light, butterflies and birds. */
  private drawLife(delta: number, indoors: boolean) {
    const { state } = this.rig;
    if (!this.preview || !state) return;
    this.life.update(delta, {
      camera: this.camera, you: this.walker?.position ?? null, focus: this.controls.target, wind: this.foliageWind, flowers: this.groundCover?.blossoms ?? [], state,
      snow: this.weather.falling.snow, white: this.weather.lying.snow, indoors, rows: this.renderer.domElement.height,
    });
  }

  private walkSurface(x: number, z: number): number {
    if (!this.preview) return 0;
    const terrain = groundHeight(this.preview.terrain, x, z);
    return Math.max(terrain, this.roadHeights?.at(x, z)?.y ?? terrain);
  }

  private updateWalker(delta: number) {
    if (!this.walker || !this.preview) return;
    const has = (...keys: string[]) => keys.some((key) => this.playKeys.has(key)) ? 1 : 0;
    const steer = this.paused ? { forward: 0, right: 0, run: false } : this.steer;
    const forward = has("w", "arrowup") - has("s", "arrowdown") + steer.forward;
    const right = has("d") - has("a") + steer.right;
    // Without a mouse, the left and right arrows turn.
    this.walkYaw += (has("arrowleft") - has("arrowright")) * delta * 1.8;
    this.turnView(delta);
    // A stick that is only half pushed walks slowly.
    // Water holds the legs back, the deeper the more. Nobody runs through it up to the waist, and from there on they swim.
    const { swim } = this.walk, deep = this.walk.jump.height > 0.3 ? 0 : Math.max(0, (waterOver(this.around, this.walk.x, this.walk.z) ?? -Infinity) - (this.walk.floor ?? groundHeight(this.preview.terrain, this.walk.x, this.walk.z)));
    // Under water they go where they look, and out of breath they go up.
    const tilt = swim && swim.dive > 0.35 ? this.walkPitch - (this.firstPerson ? 0 : 0.13) : 0, dips = Math.abs(tilt) > 0.12 ? Math.sin(tilt) * 1.5 * Math.max(0, Math.min(1, forward)) : 0;
    const down = !swim || this.paused ? 0 : this.breath <= 0 ? -1 : THREE.MathUtils.clamp((this.playKeys.has("c") || this.divesDown ? 1 : 0) - has(" ") + dips, -1, 1);
    const speed = paceOf(this.playKeys.has("shift") || steer.run, deep, Boolean(swim)) * (swim ? this.preview.swimming?.speed ?? 1 : 1) * Math.cos(dips ? tilt : 0) / Math.max(1, Math.hypot(forward, right));
    const sin = Math.sin(this.walkYaw), cos = Math.cos(this.walkYaw);
    const wish = { x: (-sin * forward + cos * right) * speed, z: (-cos * forward - sin * right) * speed };
    if (this.stage && !this.paused) {
      this.walk = this.stage.update(delta, this.walk, this.walker.position.y, wish, this.gaze());
      // A blow throws the player back.
      const thrown = this.fight?.thrown;
      if (thrown) { wish.x += thrown.x; wish.z += thrown.z; }
      if (this.stage.draw(this.camera.position)) this.rig.invalidate();
    }
    this.walk = advance(this.walk, wish.x, wish.z, this.jumpAsked, delta, this.around, this.inTheWay, (x, z, toX, toZ) => this.crowd.passes(x, z, toX, toZ) && (this.fight?.passes(x, z, toX, toZ) ?? true), down);
    this.jumpAsked = false;
    // Far out in the hills around it the world does end, in a bank of mist, and says so.
    const end = this.endOfWorld(this.walk), ended = Math.max(Math.abs(this.walk.x), Math.abs(this.walk.z)) > end;
    if (ended && !this.ended) this.listener?.say?.("The world ends here.", null);
    this.ended = ended;
    // Whoever keeps walking at a slope hears why it doesn't let them up, once in a while.
    this.climbs = this.climbs < 0 ? Math.min(0, this.climbs + delta) : tooSteep(this.walk, wish.x, wish.z, this.around) ? this.climbs + delta : 0;
    if (this.climbs > 0.6) { this.listener?.say?.("It's too steep to climb here.", null); this.climbs = -25; }
    const casts = this.casting();
    if (casts) {
      const turn = Math.atan2(-casts.ahead.x, -casts.ahead.z) - this.walker.rotation.y;
      this.walker.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-delta * 14));
    } else if (forward || right) {
      const turn = this.walkYaw + Math.atan2(-right, forward) - this.walker.rotation.y;
      this.walker.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-delta * 12));
    }
    const partner = this.partner && this.whereIs(this.partner);
    if (partner) {
      // They look at each other, and the view is the player's own.
      const toward = Math.atan2(this.walk.x - partner[0], this.walk.z - partner[1]), ease = 1 - Math.exp(-delta * 4), between = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
      this.walkYaw += between(this.walkYaw, toward) * ease;
      this.walkPitch -= this.walkPitch * ease;
      this.walker.rotation.y += between(this.walker.rotation.y, toward) * ease;
    }
    const { x, z, vx, vz } = this.walk, pace = Math.hypot(vx, vz);
    const floor = this.walk.on ? this.walk.floor! : Math.max(this.walk.floor ?? -Infinity, this.walkSurface(x, z));
    this.walker.position.set(x, feetOf({ ...this.walk, floor }) + 0.005, z);
    const inside = this.firstPerson || Boolean(partner);
    this.walker.visible = !inside;
    this.moveBodies(delta, pace);
    const wets = this.touchWater(delta, pace);
    this.hear(delta, pace, wets);
    const terrain = this.preview.terrain;
    this.follow.focus = this.fight?.casts.some(({ by }) => !by) ? 1 : this.fight?.target?.awake ? 0.6 : 0;
    this.follow.update(this.camera, delta, this.walker.position, this.walkYaw, this.walkPitch, pace, inside,
      (px, pz) => groundHeight(terrain, px, pz), (px, pz) => this.walkSurface(px, pz), { at: (px, pz) => waterOver(this.around, px, pz), under: this.diving });
    if (this.magic) this.camera.position.add(this.magic.jolt);
    const guide = this.guidePosition && Math.hypot(this.guidePosition.x - x, this.guidePosition.z - z) < 3.5;
    const nearby = this.stage?.offer ?? (guide ? "Talk to the guide" : this.usable(x, z));
    if (nearby !== this.nearby) this.listener?.nearby(this.nearby = nearby);
  }

  /** The spell the player's hands are busy with, and how far they are: under 1 they gather it, from 1 to 2 they throw. */
  private casting(): { ahead: { x: number; z: number }; share: number } | null {
    for (const { spell, time, ahead, bolts, by } of this.fight?.casts ?? []) {
      if (time < 0 || by) continue;
      const { first, forming, grows, holds, leaving } = TIMING[spell.element], throws = first + forming + grows + holds - 0.1, over = throws + (bolts.length > 1 ? leaving : 0.1) + 0.35;
      if (time < over) return { ahead, share: time < throws ? time / throws : 1 + (time - throws) / (over - throws) };
    }
    return null;
  }

  private usable(x: number, z: number): string | null {
    const object = this.preview && nearbyObject(this.crowd.now(this.around.objects), x, z, this.walk.on);
    return object ? (object.kind === "person" ? `Talk to ${object.label}` : object.label) : null;
  }

  /** What the water does around the player: rings and drops where they touch it, and the air that a diver has left. */
  private touchWater(delta: number, pace: number): Happened[] {
    const { x, z, vx, vz, jump, swim } = this.walk, level = waterOver(this.around, x, z), dive = swim?.dive ?? 0, feet = this.walker!.position.y;
    // The view changes sides once the head is well under water, or well out of it.
    this.diving = dive > (this.diving ? 0.45 : 0.75);
    const before = this.breath, under = dive > 0.45;
    this.breath = Math.max(0, Math.min(1, under ? before - delta / (this.preview?.swimming?.breath ?? BREATH) : before + delta / 2.5));
    if (under || before < 1) this.listener?.breath?.(under || this.breath < 1 ? this.breath : null);
    if (this.swims !== Boolean(swim)) this.listener?.swims?.(this.swims = Boolean(swim));
    if (under && before > 0.2 && this.breath <= 0.2) this.listener?.say?.("You need air soon. Space swims up.", null);
    const wet = { deep: level === null ? 0 : Math.max(0, level - feet), swims: Boolean(swim), dive, pace, sinks: swim ? swim.sink : -jump.velocity, flies: jump.height > 0 };
    if (delta <= 0) { this.traces.reset(wet); return []; }
    const happened = this.traces.update(delta, wet, swim && !this.firstPerson ? this.player?.stroke ?? null : null), surface = level ?? this.walk.level ?? null;
    if (surface !== null) for (const one of happened) {
      // A hand goes in ahead of the head.
      const ahead = one.what === "stroke" ? 0.85 : 0, yaw = this.walker!.rotation.y, aside = one.what === "stroke" ? ((this.player?.stroke ?? 0) < 0.5 ? 0.22 : -0.22) : 0;
      this.wake.add(one, x - Math.sin(yaw) * ahead - Math.cos(yaw) * aside, surface, z - Math.cos(yaw) * ahead + Math.sin(yaw) * aside, vx, vz);
    }
    return happened;
  }

  /** The world as it looks from inside the water, while the camera is in it. */
  private lookThroughWater() {
    const { x, y, z } = this.camera.position, state = this.rig.state ?? null, level = this.walker && !this.photo ? waterOver(this.around, x, z) : null, was = this.below.on;
    const under = level !== null && y < level - 0.02;
    const water = this.below.show(state, under ? level - y : null);
    if (was !== under) this.applyAtmosphere();
    if (water || was) this.rig.dive(water, y);
  }

  /** What the player hears where they are now. */
  private hear(delta: number, pace: number, wets: readonly Happened[] = []) {
    const { x, z, jump, on } = this.walk, { preview, rig } = this;
    if (!preview || delta <= 0) return;
    const under = on ? this.objectsById.get(on) : undefined, indoors = Boolean(under && insideOf(under)) && lidOver(this.around, x, z, this.walk.floor ?? 0) < Infinity;
    this.sound.splash(wets);
    this.sound.update(delta, { indoors, x, z, yaw: this.walkYaw, hour: this.playTime * 24, wind: this.foliageWind.strength.value, rain: rig.state?.rain ?? 0 }, {
      pace, height: jump.height, stepping: this.firstPerson ? null : this.player?.stepping ?? null, wades: Boolean(this.walk.swim) || this.traces.deep > 0.45,
      ground: () => underfoot(preview, this.cover, { x, z }, on ? this.objectsById.get(on) ?? null : null, Boolean(this.roadHeights?.at(x, z)), this.weather.lying.snow > 0.4),
    });
  }

  /** Bodies follow what the walker did: steps match its speed, and feet find the ground. */
  private moveBodies(delta: number, pace: number) {
    const terrain = this.preview?.terrain;
    if (!terrain || !this.walker) return;
    const under = (body: THREE.Group) => {
      const { x, z } = body.position, sin = Math.sin(body.rotation.y), cos = Math.cos(body.rotation.y), here = groundHeight(terrain, x, z);
      return (ahead: number, left: number) => groundHeight(terrain, x - sin * ahead - cos * left, z - cos * ahead + sin * left) - here;
    };
    // On top of an object the ground below says nothing about where the feet go.
    if (this.player && !this.firstPerson) this.player.animate(delta, { speed: pace, height: this.walk.swim ? 0 : this.walk.jump.height, cast: this.casting()?.share,
      ...(this.walk.swim ? { swim: { climb: -this.walk.swim.sink, under: THREE.MathUtils.clamp((this.walk.swim.dive - 0.2) / 0.5, 0, 1) } } : {}) }, this.walk.on || this.walk.swim ? () => 0 : under(this.walker));
    if (this.guidePerson && this.guide) {
      const { x, z } = this.guide.position, turn = Math.atan2(x - this.walk.x, z - this.walk.z) - this.guide.rotation.y;
      const near = Math.hypot(x - this.walk.x, z - this.walk.z) < 14;
      const glance = near ? THREE.MathUtils.clamp(Math.atan2(Math.sin(turn), Math.cos(turn)), -1.1, 1.1) : 0;
      this.guidePerson.animate(delta, { speed: 0, height: 0, glance }, under(this.guide));
    }
  }

  /** Windows took the graphics card away for a moment, for example because its memory was full. */
  private onStopped = () => this.callbacks.onNote("The graphics card stopped for a moment. The world comes back by itself.");
  /** What was on the card is gone, so the world is drawn anew. */
  private onBack = () => { this.callbacks.onNote(null); this.callbacks.onRestored(); };

  dispose() {
    this.sitting?.sitter.dispose();
    this.carry(null);
    this.renderer.domElement.removeEventListener("webglcontextlost", this.onStopped);
    this.renderer.domElement.removeEventListener("webglcontextrestored", this.onBack);
    this.field?.dispose();
    this.field = null;
    this.stopPlay();
    this.test?.cancel();
    this.probe?.cancel();
    this.sound.dispose();
    this.cast.dispose();
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener("pointerdown", this.onPointerDown);
    this.renderer.domElement.removeEventListener("pointerup", this.onPointerUp);
    this.handles.dispose();
    this.fieldPull.dispose();
    this.brush.dispose();
    this.trail.dispose();
    this.wake.dispose();
    this.below.dispose();
    this.clearScene();
    this.forest.dispose();
    this.trodden.dispose();
    this.wild.dispose();
    this.crowd.dispose();
    this.tailor.dispose();
    this.buildings.dispose();
    this.waters.dispose();
    this.reflections.dispose();
    this.lampLight.dispose();
    this.weather.dispose();
    this.life.dispose();
    this.bounce?.dispose();
    this.roadMaterial?.dispose();
    this.stoneMaterial?.dispose();
    this.finish?.dispose();
    this.rig.dispose();
    this.groundTextures?.dispose();
    this.steering.dispose();
    this.marquee.dispose();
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
    this.haloPoints = null;
  }

  private clearScene() {
    for (const group of [this.terrainGroup, this.objectGroup, this.roadGroup, this.waters]) {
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
    this.land = null;
    this.objectsById.clear();
    this.pickRanges.clear();
    this.terrainSurface = null;
    this.outsideHeight = this.outsideGround = null;
    this.streams = [];
    this.outsideBanks = null;
    this.groundCover = null;
    this.rocks = null;
    this.lampGlow = null;
    this.haloPoints = null;
    this.aroundMesh = null;
    this.dressing = [];
    this.stones = [];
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
    if (this.photo) settings = { ...settings, hour: this.photo.hour };
    else if (this.walker && (this.cycleTime || !track)) settings = { ...settings, hour: this.playTime * 24 };
    this.rig.apply(settings, gradual);
    if (this.photo) this.renderer.toneMappingExposure *= 2 ** this.photo.exposure;
    if (this.rig.state) {
      this.buildings.light(this.rig.state, preview.lighting.neon);
      this.lampLight.shine(this.rig.state.lamps);
      this.air?.apply(this.rig.state, settings, this.below.on);
      this.finish?.grade(gradeOf(this.rig.state, settings.hour));
      this.finish?.sun(this.rig.state.lightDirection, sunShare(this.rig.state));
      this.bounce?.apply(this.rig.state, groundColour(this.rig.state), gradual);
      this.skyline?.light(this.rig.state);
      if (this.haloPoints) this.haloPoints.material.opacity = this.rig.state.lamps * 0.4;
    }
    this.lampGlow?.color.setScalar(THREE.MathUtils.lerp(0.75, preview.lighting.neon ? 2.5 : 2.2, this.rig.state?.lamps ?? 0));
    if (this.rig.state) this.weather.apply(this.rig.state, settings);
  }

  private buildTerrain(preview: Preview) {
    this.groundTextures ??= createGroundTextures(this.renderer, this.quality.surfaceSize);
    const masks = preview.terrain.masks;
    const surface = this.track(createTerrainSurface(preview, {
      grass: decodeMask(masks?.grass), sand: decodeMask(masks?.sand),
      rock: decodeMask(masks?.rock), snow: decodeMask(masks?.snow),
    }, this.groundTextures, this.quality, { film: this.wetness, mirror: this.reflections.uniforms }, this.weather.uniforms));
    this.terrainSurface = surface;
    const land = this.land = this.track(new GroundTiles(shapeGround(preview), surface.material, this.quality.level));
    this.terrainGroup.add(land);
    const around = this.buildSurroundings(preview, land, surface.material);
    this.aroundMesh = around.mesh;
    this.sow(preview, surface, around.heightAt);
    this.rocks = this.track(new Rocks(preview, surface, this.quality, () => this.rig.stale()));
    this.terrainGroup.add(this.rocks);
    this.dressGround(preview.terrain_material ?? null);
    if (this.outside) this.showOutside();
  }

  /** Lets grow what covers this land. */
  private sow(preview: Preview, surface: TerrainSurface, outside: (x: number, z: number) => number) {
    this.groundCover?.dispose();
    this.groundCover = null;
    const plants = groundKinds(preview).kinds.map(({ theme, preset }) => planting(theme, preset));
    if (!plants.some(Boolean)) return;
    this.groundCover = this.track(new GroundCover(preview, plants, surface, outside, (x, z) => this.outsideGround?.(x, z) ?? 0, this.quality, this.foliageWind, this.rig.uniforms.lightDirection, this.trodden.uniforms));
    this.groundCover.group.visible = !preview.terrain_material && !this.tinted;
    this.terrainGroup.add(this.groundCover.group);
  }

  /** The grass looks different. Only flowers on land that never had any need new plants. */
  private regrow(preview: Preview) {
    this.terrainSurface?.grow(preview);
    this.groundCover?.grow(preview.grass);
    if (this.groundCover && !this.groundCover.flowering && wantsFlowers(preview.grass) && this.terrainSurface) this.sow(preview, this.terrainSurface, this.outsideHeight ?? (() => 0));
  }

  /** Whether grass grows at a spot, for a click on it. */
  grassAt(x: number, z: number): boolean {
    const { preview, terrainSurface: surface } = this;
    if (!preview || !surface || !this.groundCover || preview.terrain_material) return false;
    const at = [x, z].map((value) => Math.min(511, Math.max(0, Math.floor((value / preview.terrain.size_m + 0.5) * 512))));
    // What people built there, or what they trod on.
    if (surface.use[(at[1] * 512 + at[0]) * 4 + 2] > 100) return false;
    return underfoot(preview, this.cover, { x, z }, null, Boolean(this.roadHeights?.at(x, z)), false) === "grass";
  }

  /** Covers the ground with a chosen material, or shows the natural ground and its plants. */
  private dressGround(settings: MaterialSettings | null) {
    if (!this.land || !this.terrainSurface) return;
    this.land.setMaterial(settings ? this.groundMaterial.set(settings) : this.terrainSurface.material, settings && ((piece) => projectTerrainUV(piece, settings)));
    this.land.update(this.camera.position);
    if (this.groundCover) this.groundCover.group.visible = !settings;
  }

  /** Hills, mountains or sea bed from the terrain's edge out into the haze. */
  private buildSurroundings(preview: Preview, terrain: GroundTiles, material: THREE.Material) {
    const land = surroundings(preview.terrain, hasSeaSurface(preview.water) ? preview.water.level_m : null, this.quality.horizonSpacing, preview.rivers ?? []);
    this.outsideHeight = land.heightAt;
    this.outsideGround = land.drawnAt;
    terrain.shape.beyond = { height: land.drawnAt, reach: Math.min(900, preview.terrain.size_m) };
    this.streams = land.streams;
    this.outsideBanks = land.banks;
    const geometry = this.track(new THREE.BufferGeometry());
    geometry.setAttribute("position", new THREE.BufferAttribute(land.positions, 3));
    if (land.streams.length) geometry.setAttribute("riverside", new THREE.BufferAttribute(land.riverside, 1));
    geometry.setIndex(new THREE.BufferAttribute(land.indices, 1));
    geometry.computeVertexNormals();
    // Both sides of the join get the same normals, so light runs across it without a line.
    const { shape } = terrain, n = preview.terrain.resolution, outside = geometry.attributes.normal, other = new THREE.Vector3(), rim = new Map<number, THREE.Vector3>();
    land.edge.forEach((point, index) => {
      const normal = groundNormal(shape, point % n * shape.times, Math.floor(point / n) * shape.times).add(other.fromBufferAttribute(outside, index)).normalize();
      rim.set(point, normal);
      outside.setXYZ(index, normal.x, normal.y, normal.z);
    });
    for (const { vertex, a, b, t } of land.between) {
      const normal = new THREE.Vector3().fromBufferAttribute(outside, a).lerp(other.fromBufferAttribute(outside, b), t).normalize();
      outside.setXYZ(vertex, normal.x, normal.y, normal.z);
    }
    terrain.setRim(rim);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    this.terrainGroup.add(mesh);
    const towers = farCity(preview, land.heightAt).filter(({ x, z }) => (land.banks.nearest(x, z)?.off ?? Infinity) > 34);
    this.skyline = towers.length ? this.track(new Skyline(towers)) : null;
    this.rig.city = this.skyline ? [0.032, 0.010, 0.035] : null;
    if (this.skyline) this.terrainGroup.add(this.skyline.mesh);
    if (this.skyline) this.applyAtmosphere();
    return { mesh, heightAt: land.heightAt };
  }

  private selectionBox(id: string): THREE.Box3 | null {
    const object = this.objectsById.get(id);
    if (object) return this.objectBox(object);
    const water = this.waters.children.find((child) => child.userData.waterId === id);
    return water ? new THREE.Box3().setFromObject(water) : null;
  }

  /** The ground past the edge of the world, and over a river the height of a bridge. */
  private dryGround(x: number, z: number): number {
    const ground = this.outsideGround!(x, z), near = this.outsideBanks?.nearest(x, z);
    return near && near.off < 6 ? Math.max(ground, near.level + 2.4) : ground;
  }

  private buildRoads(roads: Road[], preview: Preview) {
    this.roadHeights = null;
    this.lanes = [];
    if (!roads.some((road) => road.points.length > 1)) return;
    const lanes = this.lanes = lanesOf(roads, preview.terrain);
    this.roadHeights = new RoadHeights(lanes);
    this.roadMaterial ??= createRoadMaterial(this.buildings.surfaces, this.wetness, this.reflections.uniforms, !this.quality.detailedGround);
    const beyond = this.outsideGround ? roadsBeyond(roads, preview.terrain.size_m, (x, z) => this.dryGround(x, z)) : [];
    for (const drawn of [lanes, beyond]) {
      if (!drawn.length) continue;
      const mesh = new THREE.Mesh(this.track(roadGeometry(drawn)), this.roadMaterial);
      mesh.receiveShadow = true;
      this.roadGroup.add(mesh);
    }
  }

  /** Worn stones on every footpath. Where detail is switched off, a path is only trodden soil. */
  private buildPaths(preview: Preview) {
    const paths = this.quality.detailedGround ? (preview.paths ?? []).filter((path) => path.kind === "path" && path.points.length > 1) : [];
    this.stones = paths.map((path, i) => {
      const mesh = new THREE.Mesh(this.track(pathStones(path, (x, z) => this.ground(x, z), 7 + i)), this.stoneMaterial ??= pathStoneMaterial(this.wetness));
      mesh.name = `Path ${i + 1}`;
      mesh.receiveShadow = mesh.castShadow = true;
      this.terrainGroup.add(mesh);
      return mesh;
    });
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
    if (this.terrainSurface) this.bounce?.setWorld(preview, this.terrainSurface, (x, z) => groundHeight(preview.terrain, x, z));
    // Ground with a material of its own is bare.
    if (this.terrainSurface && !preview.terrain_material) this.wild.fill(preview, this.terrainSurface);
    else this.wild.empty();
    this.objectGroup.add(this.wild);
    const trees = this.forest.plant(objects, preview, this.outsideHeight, this.wild.growing, (x, z) => (this.outsideBanks?.nearest(x, z)?.off ?? Infinity) < 2);
    this.woods = null;
    if (trees.size || this.wild.growing.length) this.objectGroup.add(this.forest);
    this.crowd.show(objects, (x, z) => this.walkSurface(x, z));
    this.objectGroup.add(this.crowd.group);
    const keep = <T extends { dispose: () => void }>(item: T) => { this.objectDisposables.push(item); return item; };
    const raised = this.buildings.build(objects, (object) => Object.fromEntries(Object.entries(chosen(object)).map(([side, settings]) => [side, pbrMaterial(settings, keep)])),
      ironLamps(preview), (x, z) => this.roadHeights?.at(x, z) ?? null,
      clutterOf(preview).map((thing) => ({ ...thing, y: this.roadHeights?.at(thing.x, thing.z)?.y ?? this.ground(thing.x, thing.z) })));
    if (raised.size) this.objectGroup.add(this.buildings);
    if (this.rig.state) this.buildings.light(this.rig.state, preview.lighting.neon);
    for (const [mesh, ranges] of this.buildings.ranges) this.pickRanges.set(mesh, ranges);
    const buckets = new Map<string, MergedBuffers>();
    const glow: MergedBuffers = { positions: [], normals: [], colors: [], ranges: [] };
    for (const object of objects) {
      this.objectsById.set(object.id, object);
      if (trees.has(object.id) || raised.has(object.id) || object.kind === "person") continue;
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
          mesh.userData.own = "walls";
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

    this.lightLamps();
    this.applyAtmosphere();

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
    // What moves or goes away in Play would leave its shadow behind.
    const moving = changing(objects);
    objects = objects.filter(({ id, parts }) => !moving.has(id) || (parts?.light && !parts.motion && !parts.item));
    if (!objects.length) return;
    const positions: number[] = [], colors: number[] = [], indices: number[] = [];
    for (const object of objects) {
      if (object.kind === "person") continue;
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

  /** The paving, kerbs and beds around buildings that have no garden. */
  private buildBuildingSites(objects: SceneObject[], preview: Preview) {
    this.dressing = buildingSites(objects, preview, {
      paving: () => this.material("building-paving", () => new THREE.MeshStandardMaterial({
        color: preview.theme === "coastal" ? "#b4a28d" : "#69717a", map: this.track(pavingTexture()),
        roughness: 0.88, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1,
      })),
      curbs: () => this.material("building-curbs", () => new THREE.MeshStandardMaterial({ color: "#a49e90", roughness: 0.93, side: THREE.DoubleSide })),
      beds: () => this.material("building-beds", () => new THREE.MeshStandardMaterial({ color: "#50483a", roughness: 1, side: THREE.DoubleSide })),
    }, this.quality.buildingDetail > 0 ? 420 : 120);
    for (const mesh of this.dressing) {
      this.track(mesh.geometry);
      if (mesh instanceof THREE.InstancedMesh) { this.track(mesh); this.track(mesh.material as THREE.Material); }
      this.objectGroup.add(mesh);
    }
  }

  /** A soft shine around each lamp, which grows as the lamps come on. */
  /** A soft shine around every bulb in sight. */
  private showHalos(which: (object: SceneObject) => boolean) {
    this.haloPoints?.removeFromParent();
    this.haloPoints = null;
    const shines = this.buildings.glows.filter(({ halo, id }) => { const object = id && this.objectsById.get(id); return halo && (!object || which(object)); })
      .map(({ at, colour }) => ({ at, colour }));
    for (const object of this.objectsById.values()) {
      if (object.asset?.archetype !== "antenna" || !which(object)) continue;
      const [x, y, z] = object.position;
      shines.push({ at: [x, y + object.size[1] * 0.97, z], colour: new THREE.Color(object.accent) });
    }
    if (!shines.length) return;
    const geometry = this.track(new THREE.BufferGeometry());
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(shines.flatMap(({ at }) => at), 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(shines.flatMap(({ colour }) => colour.toArray()), 3));
    const points = this.haloPoints = new THREE.Points(geometry, this.track(new THREE.PointsMaterial({
      map: this.glowTexture(), vertexColors: true, size: 5, sizeAttenuation: true, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    })));
    points.frustumCulled = false;
    this.objectGroup.add(points);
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
      for (const [at, strength] of [[0, 1], [0.08, 0.6], [0.2, 0.24], [0.45, 0.06], [1, 0]]) gradient.addColorStop(at, `rgba(255,255,255,${strength})`);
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
    if (found || !add) this.callbacks.onSelect(found, add, event.altKey);
    const spot = !found && !add && this.groundAt(event.clientX, event.clientY, false);
    this.callbacks.onGrass?.(spot && this.grassAt(spot[0], spot[2]) ? spot : null);
  };

  /** The nearest object or water under the pointer, and where the pointer touches it. */
  private pick(event: { clientX: number; clientY: number }): { id: string; point: THREE.Vector3 } | null {
    this.aim(event.clientX, event.clientY);
    const pickable = [...this.objectGroup.children, ...this.buildings.children, ...this.buildings.props.children, ...this.crowd.targets, ...this.waters.children].filter((child) =>
      child === this.forest || this.pickRanges.has(child as THREE.Mesh) || child.userData.ids?.length || child.userData.objectId || child.userData.waterId);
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
      const id = (hit.object.userData.ids?.[hit.instanceId!] ?? hit.object.userData.objectId ?? hit.object.userData.waterId) as string | undefined;
      if (id) return { id, point: hit.point };
    }
    return null;
  }

  // ------------------------------------------------------------------ loop
  private resize = () => {
    const [width, height] = this.still ?? [this.container.clientWidth || 1, this.container.clientHeight || 1];
    this.renderer.setPixelRatio(this.still ? 1 : Math.min(window.devicePixelRatio || 1, this.quality.pixelRatio) * this.sharpness);
    this.renderer.setSize(width, height, false);
    this.finish?.setSize(width, height, this.renderer.getPixelRatio());
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    // Another size wipes the picture, so a view that stands still needs a new one.
    this.wiped = true;
  };

  /** Nothing is drawn and nothing moves until this is off again. The last picture stays on the screen. */
  hold(on: boolean) {
    if (on === this.held) return;
    this.held = on;
    this.wiped = false;
    this.clock.update();
    // A test of the speed would measure the wait.
    if (on) { this.test?.cancel(); this.probe?.cancel(); }
  }

  private animate = () => {
    if (this.disposed || this.lending) return;
    const delta = Math.min(0.05, this.clock.update().getDelta());
    // Modal editors cover the viewport. Release the GPU while their controls are in use.
    if (document.querySelector("dialog[open]:not([data-live])")) return;
    if (this.held && !this.wiped) return;
    this.wiped = false;
    if (this.photo) this.hover(delta);
    // In photo mode the world stands still, and only the camera moves.
    this.frame(this.photo || this.held ? 0 : delta);
  };

  /** Move everything on by `delta` seconds and draw it. */
  private frame(delta: number) {
    const began = performance.now();
    // Nobody walks through a world that they can't see yet.
    if (this.wings.opening && this.walker) delta = 0;
    const track = this.preview?.atmosphere;
    if (track?.playing) {
      this.atmosphereElapsed += delta;
      this.atmosphereUpdate += delta;
      if (this.atmosphereUpdate >= 0.1) {
        this.applyAtmosphere(true);
        this.atmosphereUpdate = 0;
      }
    }
    // Parts of a new world come up once they can be drawn.
    if (!this.wings.waiting && this.arrival.update(performance.now() / 1000)) this.rig.stale();
    this.waters.tick(delta);
    const wind = this.liveAtmosphere?.wind ?? this.preview?.wind;
    this.foliageWind.time.value += delta * (wind?.speed ?? 1);
    this.foliageWind.strength.value = wind?.strength ?? 0.35;
    const windAngle = (wind?.direction ?? 35) * Math.PI / 180;
    this.foliageWind.direction.value.set(Math.cos(windAngle), Math.sin(windAngle));
    if (this.photo) this.controls.target.copy(this.camera.position);
    else if (this.walker) {
      if (this.cycleTime) this.playTime = (this.playTime + delta / PLAY_DAY_SECONDS) % 1;
      this.updateWalker(delta);
      if (performance.now() - this.lastPlayLight > 200) {
        this.applyAtmosphere(true);
        this.lastPlayLight = performance.now();
      }
    }
    else if (!this.steering.update(delta)) {
      this.controls.update();
      this.keepCameraAboveGround();
    }
    if (!this.walker && 1 - Math.abs(this.camera.quaternion.dot(this.faced)) > 1e-7) {
      this.faced.copy(this.camera.quaternion);
      this.camera.updateMatrixWorld();
      this.callbacks.onTurned(this.facing());
    }
    this.lookThroughWater();
    this.wake.update(this.paused ? 0 : delta, this.rig.state ?? null);
    this.drawWeather(delta);
    const focus = this.walker && !this.photo ? this.walker.position : this.controls.target;
    const near = this.walker || this.photo ? 26 : THREE.MathUtils.clamp(this.camera.position.distanceTo(focus) * 0.55, 30, this.bounds.size * 0.4);
    this.rig.update(delta * (wind?.speed ?? 1), this.camera, focus, near, this.walker !== null || this.photo !== null, this.foliageWind.direction.value,
      this.still !== null);
    this.bounce?.update(focus, near, this.weather.lying.snow, this.weather.lightning);
    this.air?.move(delta * (wind?.speed ?? 1), this.foliageWind.direction.value);
    const { position } = this.camera, player = this.walker?.position ?? null;
    const moved = [
      this.land?.update(position),
      this.forest.update(position, this.wings.opening),
      this.wild.update(position),
      this.rocks?.update(position),
      this.buildings.props.update(position),
      this.buildings.update(position),
      this.crowd.update(delta, position, player, this.guide ? [this.guide.position] : []),
    ];
    if (moved.includes(true)) this.rig.stale();
    const indoors = this.buildings.holds(position);
    this.finish?.indoors(indoors);
    this.drawLife(this.paused ? 0 : delta, indoors);
    if (this.foes && this.magic && this.fight && this.rig.state) {
      const thuds = this.foes.update(this.paused ? 0 : delta, position);
      this.magic.update(this.paused ? 0 : delta, this.fight, thuds, this.camera, this.rig.state, this.scene.environment, this.foliageWind.direction.value);
      if (!this.paused && delta > 0) this.fightSound.hear(this.fight.happened, thuds, { ...this.walk, yaw: this.walkYaw }, this.fight.fields);
    }
    if (this.field && this.rig.state) this.field.update(delta, this.rig.state, this.scene.environment);
    if (this.groundCover && this.preview) {
      const { x, z } = this.camera.position;
      if (this.walker && !this.paused) this.trodden.update(this.renderer, delta, this.treads(), this.walker.position, (tx, tz) => this.ground(tx, tz));
      this.groundCover.update(this.renderer, this.camera, groundHeight(this.preview.terrain, x, z), this.walker?.position ?? null);
    }
    if (this.probe) this.tryPart(performance.now() - began);
    if (this.still === null && this.waits()) return;
    this.renderer.info.reset();
    const { test } = this, share = test?.begin(performance.now());
    if (share !== undefined) this.fly(share);
    this.draw();
    if (!this.walker) {
      this.field?.render(this.renderer, this.camera);
      this.trail.render(this.renderer, this.camera);
      this.handles.render(this.renderer);
      this.brush.render(this.renderer, this.camera);
    }
    test?.end();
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
        card: this.card,
        level: this.quality.level,
        settled: this.preview !== null && !document.hidden && now - this.changedAt > 4000 && !this.test && !this.probe && !this.photo,
      });
    }
  }
}
