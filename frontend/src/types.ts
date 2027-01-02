import type { Parts } from "./engine/parts";
import type { Spell } from "./engine/spells";
import type { Grass } from "./lib/grass";
import type { Look } from "./viewport/character/look";
import type { Figure } from "./viewport/people/figure";

export type Theme =
  | "cyberpunk"
  | "coastal"
  | "natural"
  | "industrial"
  | "fantasy"
  | "modern"
  | "post_apocalyptic";

export interface Blueprint {
  name: string;
  summary: string;
  theme: Theme;
  terrain: {
    preset: string;
    size_m: number;
    relief_m: number;
    water_coverage: number;
    roughness: number;
    seed: number;
  };
  buildings: {
    count: number;
    style: string;
    min_height_m: number;
    max_height_m: number;
    footprint_m: number;
    footprint_depth_m?: number | null;
    district: string;
  };
  roads: { network: string; width_m: number; main_roads: number; sidewalks: boolean };
  props: { kind: string; count: number }[];
  vegetation: { species: string; count: number };
  water: { sea: boolean; river: boolean; lake: boolean };
  lighting: { time_of_day: string; weather: string; fog: number; neon: boolean };
  art_direction?: { palette: string; accent_color: string; secondary_color: string };
  district_focus: string;
  key_landmarks: string[];
  assumptions: string[];
}

export interface AssetMaterials {
  body: string;
  trim: string;
  glass: string;
  glow: string;
}

export interface AssetRecipe {
  engine: string;
  archetype: string;
  label: string;
  group: "building" | "vegetation" | "prop";
  category: string;
  variant: number;
  params: Record<string, number | string | boolean>;
  materials: AssetMaterials;
  triangles: number;
  custom_mesh?: { vertices: [number, number, number][]; faces: [number, number, number][] };
}

export interface SceneObject {
  id: string;
  label: string;
  kind: "building" | "tree" | "streetlight" | "vehicle" | "sign" | "prop" | "person";
  prop_kind?: string;
  species?: string;
  category: string;
  position: [number, number, number];
  size: [number, number, number];
  rotation_y: number;
  color: string;
  accent: string;
  emissive: number;
  neon?: boolean;
  detail?: string;
  asset?: AssetRecipe;
  library_asset_id?: string;
  /** What stood here first and what came back better from another program. `version` stands here now. */
  versions?: ModelVersion[];
  version?: string;
  group_id?: string;
  group_name?: string;
  material?: MaterialSettings;
  /** What a building's roof is covered with, when someone chose it. */
  roof_material?: MaterialSettings;
  foliage?: FoliageSettings;
  /** What it does in Play. */
  parts?: Parts;
  person?: PersonLook;
  /** For a fence that follows the land: how far the ground at each of its posts is over `position`. The studio works it out, and it isn't saved. */
  feet?: number[];
}

/** What someone in the world looks like. The backend checks it (backend/app/engines/people.py). */
export interface PersonLook extends Look {
  age: "child" | "adult" | "elder";
  /** What they do while they stay where they are. */
  doing?: "stand" | "talk" | "wave" | "sit" | "stroll" | "walk";
  /** For "walk": places to go to in Play, x and z in metres, and what happens at the last one. */
  route?: [number, number][];
  route_ends?: "back" | "round" | "stop";
  /** Which face, out of a million. People saved before faces had numbers go by their id. */
  face?: number;
  /** What is set exactly about their body, face and clothes. The face number decides the rest. */
  figure?: Figure | null;
  /** The words they were made from. */
  described?: string;
  /** What was written about them, for when they talk. */
  persona?: { about: string; wants: string; manner: string; voice?: string } | null;
}

export interface FoliageSettings {
  species: "pine" | "broadleaf" | "shrub" | "grass" | "moss" | "oak" | "birch" | "willow" | "poplar" | "apple";
  seed: number;
  detail: number;
}

export interface WindSettings {
  direction: number;
  strength: number;
  speed: number;
  time: number;
}

export interface AtmosphereSettings {
  hour: number; azimuth: number; elevation: number | null;
  sun_intensity: number; sky_intensity: number; exposure: number; fog: number; rain: number; snow: number; cloud: number;
  sky_top: string; horizon: string; fog_color: string; sun_color: string; wind: WindSettings;
}
export interface AtmosphereTrack {
  settings: AtmosphereSettings;
  keyframes: { time: number; settings: AtmosphereSettings }[];
  duration: number; cursor: number; playing: boolean;
}

export type MaterialChannel = "base_color" | "roughness" | "metalness" | "normal" | "opacity";
export interface MaterialSettings {
  base_color: string;
  roughness: number;
  metalness: number;
  opacity: number;
  uv_scale: [number, number];
  uv_offset: [number, number];
  uv_rotation: number;
  maps: Partial<Record<MaterialChannel, string>>;
}

/** Something that can be put in a world again: what it is made of, and whose it is. */
export interface LibraryAsset {
  id: string;
  label: string;
  source: string;
  license: string;
  /** Where the Add panel shows it. Only the things that every world has come with one. */
  group?: string;
  kind: SceneObject["kind"];
  category: string;
  size: [number, number, number];
  /** What acts in a way of its own, such as a wall. */
  prop_kind?: string;
  /** Somebody who was made, in place of a recipe. */
  person?: SceneObject["person"];
  recipe: AssetRecipe;
}

export interface Road {
  id: string;
  label: string;
  width_m: number;
  points: [number, number, number][];
}

export interface River extends Road {
  /** The width at each point, growing downstream. Older projects have one width. */
  widths_m?: number[];
  flow?: string;
  flow_direction?: [number, number];
  source_accumulation?: number;
  length_m?: number;
}

export interface WaterFeature {
  id?: string;
  label: string;
  kind: "surface" | "river" | "waterfall";
  points: [number, number, number][];
  width: number;
  depth: number;
  speed: number;
  foam: number;
  splash: number;
  color: string;
  opacity: number;
  roughness: number;
}

type Rectangle = [west: number, north: number, east: number, south: number];

export interface WaterBody {
  kind: string;
  level_m: number;
  center: [number, number];
  radius_m: number;
  /** Where floors meet the water of a master: it lies only in the area, and not in the parts taken out of it. */
  area?: Rectangle;
  apart?: Rectangle[];
  /** The sea of a floor whose master has none. */
  was_sea?: boolean;
}

/** Where a floor lies on its master: its middle and its size in metres, and how many quarters it is turned. */
export interface Place {
  x: number;
  z: number;
  size_m: number;
  turn: number;
}

/** A floor that is in this world, with what its ground looks like. */
export interface JoinedFloor extends Place {
  number: number;
  name: string;
  theme: Theme;
  preset: string;
  seed: number;
  relief_m?: number;
  material?: MaterialSettings | null;
}

export interface FloorInfo {
  /** Null once its own world was deleted, while what it brought is still in the master. */
  id: string | null;
  number: number;
  name: string;
  place: Place & { number: number };
  /** Without a world yet, not in the master, in it, changed since, or in it without a world of its own. */
  state: "empty" | "new" | "in" | "changed" | "kept";
  picture_at: string | null;
  updated_at: string;
  object_count: number;
}

/** A master and the floors under it. */
/** Saved worlds to join in a new master, where each comes to lie, and the words that its own land is made from. */
export interface Together {
  name: string;
  words: string;
  size_m: number;
  worlds: Array<{ id: string; x: number; z: number; turn: number }>;
}

export interface Maps {
  master: { id: string; name: string; updated_at: string; size_m: number | null };
  floors: FloorInfo[];
}

export interface TerrainErosion {
  hydraulic_droplets: number;
  hydraulic_steps: number;
  hydraulic_moved_m3: number;
  thermal_iterations: number;
  thermal_moved_m3: number;
  duration_ms: number;
}

export interface TerrainHydrology {
  method: string;
  river_count: number;
  flow_direction: string;
  max_flow: number;
  river_threshold: number;
  lake_count: number;
  mask_summary: Record<string, number>;
}

export interface AssetSummary {
  engine: string;
  archetypes: number;
  used_archetypes: number;
  unique_meshes: number;
  triangles: number;
  categories: Record<string, number>;
  counts: Record<string, number>;
  export: string;
  render: string;
}

/** The part of a sound file that is heard, in seconds, and how it begins and ends. */
export interface Take {
  file: string; start?: number; end: number; fade_in?: number; fade_out?: number;
  /** The recording it stands in for, when a sound has several, such as a door that opens and one that closes. */
  heard?: string;
}
/** A sound or the music as it was at one time, or as it came back better from another program. */
export interface ModelVersion { id: string; name: string; program?: string; made?: string; made_from?: string }
export interface SoundVersion {
  id: string; name: string; program?: string; made?: string; made_from?: string;
  takes: Take[]; volume: number; pitch: number;
  /** A piece of the studio's own music. */
  piece?: string;
}
export interface SoundFile { name: string; seconds: number; license?: string; source?: string; made_by?: "person" | "ai" }

export interface SavedView {
  name: string;
  position: [number, number, number];
  target: [number, number, number];
}

export interface Preview {
  atmosphere?: AtmosphereTrack;
  atmosphere_presets?: Record<string, AtmosphereSettings>;
  /** Places to look from that people gave a name, in their order. */
  views?: SavedView[];
  wind?: WindSettings;
  /** How people swim: times the usual speed, how many metres they dive, and how many seconds a breath lasts. */
  swimming?: { speed: number; depth: number; breath: number };
  /** The piece that plays in Play and in games, and how loud. */
  music?: { piece: string; volume?: number; take?: Take };
  /** How loud and how high kinds of sounds, or single ones, are next to how they came (`sound/mix.ts`). */
  sound?: Record<string, { volume?: number; pitch?: number; takes?: Take[]; set?: "clear" | "soft" | "deep" | "trainers" | "boots" | "barefoot" | "breeze" | "open" | "gusts" } | undefined>;
  /** The sound files that this world can use, by the name they are kept under. */
  sound_files?: Record<string, SoundFile>;
  /** What a sound or the music was before, and what it is now, for those with more than one version. */
  sound_versions?: Record<string, SoundVersion[]>;
  water_features?: WaterFeature[];
  hidden_water_ids?: string[];
  terrain_material?: MaterialSettings | null;
  version: number;
  generator: string;
  theme: Theme;
  source: { name: string; seed: number; milestone: string };
  art?: { palette: string; accent: string; secondary: string };
  assets?: AssetSummary;
  terrain: {
    engine?: string;
    size_m: number;
    resolution: number;
    heights: number[];
    water_level_m: number;
    relief_m: number;
    preset: string;
    seed: number;
    min_height_m?: number;
    max_height_m?: number;
    mask_encoding?: string;
    masks?: Partial<Record<"water" | "sand" | "grass" | "rock" | "snow", string>>;
    erosion?: TerrainErosion;
    hydrology?: TerrainHydrology;
  };
  water: { visible: boolean; level_m: number; kind: string; coverage: number; bodies?: WaterBody[] };
  /** The sea that somebody let in along one side, and its island (backend/app/engines/ocean.py). Without a side, only an island was added. */
  ocean?: { side: "north" | "east" | "south" | "west" | null; share: number; island: { at: [number, number]; radius_m: number } | null } | null;
  /** The grass where somebody chose how it looks. Without it, the land's own. */
  grass?: Grass | null;
  roads: Road[];
  rivers: River[];
  /** Footpaths and vegetable beds worn into the ground. */
  paths?: { id: string; kind: string; width_m: number; points: [number, number, number][] }[];
  /** The floors that are in this world. */
  floors?: JoinedFloor[];
  /** The one thing the first view shows. */
  landmark?: { label: string; object_id: string | null; height_m: number; position: [number, number, number]; reach_m: number };
  objects: SceneObject[];
  /** What the player can cast in Play. */
  spells?: Spell[];
  lighting: {
    sky_top: string;
    sky_horizon: string;
    fog_color: string;
    sun: string;
    sun_intensity: number;
    ambient: string;
    ambient_intensity: number;
    direction: [number, number, number];
    exposure: number;
    time_of_day: string;
    weather: string;
    fog_density: number;
    neon: boolean;
    rain: boolean;
  };
  stats: {
    object_count: number;
    by_category: Record<string, number>;
    requested_objects: number;
    truncated_objects: number;
    object_budget: number;
    terrain_triangles: number;
    asset_engine?: string;
    asset_triangles?: number;
    asset_archetypes?: number;
    asset_unique_meshes?: number;
    asset_categories?: Record<string, number>;
    terrain_engine?: string;
    terrain_resolution?: number;
    erosion_ms?: number;
    river_count?: number;
    river_length_m?: number;
    road_count: number;
    seed: number;
  };
  stage_ms: Record<string, number>;
  total_ms: number;
  /** In Play, the world as it was drawn: rocks and street clutter stay where they lay when things move or go. Never saved. */
  drawn?: Preview;
  /** In Play, how high a street lies at a spot, or null beside the streets. Never saved. */
  street?: (x: number, z: number) => number | null;
}

export interface PlanTask {
  id: string;
  op: string;
  title: string;
  subsystem: string;
  status: "planned" | "running" | "done" | "deferred" | "failed";
  depends_on: string[];
  params: string;
  milestone: string;
  implemented: boolean;
  duration_ms: number | null;
  detail: string | null;
}

export interface TaskPlan {
  seed: number;
  tasks: PlanTask[];
  summary: {
    tasks: number;
    implemented: number;
    deferred: number;
    requested_objects: number;
    preview_budget: number;
    executed?: number;
  };
}

export interface EngineInfo {
  kind: "llm" | "heuristic";
  ai: boolean;
  name: string;
  provider: string;
  local: boolean;
  model_file?: string | null;
  duration_ms?: number | null;
  load_ms?: number | null;
  prompt_tokens?: number | null;
  completion_tokens?: number | null;
  tokens_per_second?: number | null;
  attempts: number;
  fallback_reason?: string | null;
}

export interface ValidationCheck {
  id: string;
  label: string;
  status: "pass" | "warn" | "fail";
  detail: string;
}

export interface ValidationReport {
  ok: boolean;
  checks: ValidationCheck[];
  repairs: string[];
  errors: string[];
}

export interface HistoryEntry {
  prompt: string;
  name: string;
  engine: string;
  ai: boolean;
  at: string;
  objects: number;
}

export interface ChatChange {
  type: string;
  object_id?: string;
  object_ids?: string[];
  label?: string;
  /** The number of the floor that came in or went. */
  floor?: number;
  spell_id?: string;
}

/** One design to pick: somebody, or an object as it will stand in the world. */
export interface DesignOffer { id: string; name: string; differs: string; person?: PersonLook; height?: number; thing?: SceneObject; spell?: Omit<Spell, "id" | "key"> & { key?: string } }

export interface ChatTurn {
  id: string;
  at: string;
  message: string;
  reply: string;
  changes: ChatChange[];
  /** Words of the reply that stand for objects. Turns saved before 0.6 have none. */
  links?: Array<{ text: string; object_ids: string[] }>;
  /** When the step this message made was added to the edit history. */
  edited_at?: string | null;
  engine?: EngineInfo;
  error?: boolean;
  /** What the message was answered with, to pick from. Every round stays. */
  designs?: {
    kind: "person" | "house" | "block" | "wall" | "bridge" | "spell" | "enemy";
    /** Who read the words that spells were made from. The designs themselves are put together by rules. */
    by?: "rules" | "ai";
    rounds: Array<{ title: string; designs: DesignOffer[] }>;
    question: { text: string; answers: Array<{ id: string; label: string }> } | null;
    picked: string[];
    /** The house, wall or bridge that stands in the world now, for another design to take its place. */
    placed?: string;
    /** Where the message wants it, in its own words. Without, somebody clicks where it stands. */
    where?: string | null;
  };
  /** The sound that this answer offers to take to another program, and the program that was named. */
  further?: { of: string; program: string | null };
}

export interface EditHistory {
  cursor: number;
  entries: Array<{ label: string; at: string; changes: ChatChange[] }>;
}

export interface Project {
  id: string;
  name: string;
  prompt: string;
  blueprint: Blueprint | null;
  plan: TaskPlan | null;
  preview: Preview | null;
  validation: ValidationReport | null;
  engine: EngineInfo | null;
  history: HistoryEntry[];
  chat_messages?: ChatTurn[];
  edit_history?: EditHistory;
  /** The bigger world that this one is a floor of. */
  master_id?: string | null;
  place?: (Place & { number: number }) | null;
  created_at: string;
  updated_at: string;
}

export type ChatStreamEvent =
  | { event: "stage"; message: string }
  | { event: "result"; project: Project; changes: ChatChange[]; reply: string; engine: EngineInfo }
  | { event: "error"; message: string; project?: Project | null };

export interface ProjectSummary {
  id: string;
  name: string;
  prompt: string;
  updated_at: string;
  object_count: number;
  engine: string | null;
  has_preview: boolean;
  /** When its picture was last taken, or null without one. */
  picture_at: string | null;
  /** The world it is a floor of, and where it lies there. */
  master_id?: string | null;
  place?: (Place & { number: number }) | null;
  /** How wide its land is, in metres. */
  size_m?: number | null;
}

export interface ModelStatus {
  state: "ready" | "loading" | "stopped" | "error" | "not_configured";
  message: string;
  provider: string;
  model: string | null;
  model_path: string | null;
  model_size_gb: number | null;
  context: number;
  load_ms: number | null;
  url: string;
  local: boolean;
  managed: boolean;
  configured: boolean;
  vision_projector: string | null;
  vision_enabled: boolean;
  license: string;
  setup_script: string;
  vram_hint_gb: number;
}

export interface Hardware {
  name: string;
  vram_total_mb: number | null;
  vram_used_mb: number | null;
  utilization_percent: number | null;
  available: boolean;
  /** True until the backend has its first nvidia-smi reading. */
  measuring?: boolean;
  cpu_percent: number | null;
  ram_total_mb: number | null;
  ram_used_mb: number | null;
  platform: string;
  python: string;
}

export interface SystemInfo {
  app: {
    name: string;
    version: string;
    milestone: string;
    data_folder?: string;
    license: string;
    local_only: boolean;
  };
  hardware: Hardware;
  model: ModelStatus;
  capabilities: {
    local_llm: boolean;
    vision_projector: boolean;
    vision_enabled: boolean;
    heuristic_fallback: boolean;
    procedural_assets: boolean;
    asset_export: boolean;
    blockout_preview: boolean;
    glb_export: boolean;
  };
  demo: { sample_prompt: string };
}

export interface StageEvent {
  event: "stage";
  stage: string;
  status: "running" | "done" | "warning";
  message: string;
  duration_ms?: number;
  ts?: number;
}

export interface ResultEvent {
  event: "result";
  project: Project;
}

export interface ErrorEvent {
  event: "error";
  message: string;
}

export type StreamEvent = StageEvent | ResultEvent | ErrorEvent;

export interface StageRow {
  key: string;
  label: string;
  status: "idle" | "running" | "done" | "warning";
  message?: string;
  duration_ms?: number;
}
