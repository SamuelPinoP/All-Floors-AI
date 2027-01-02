import * as THREE from "three";
import type { Grass } from "../lib/grass";
import type { Preview } from "../types";
import { shapeOf } from "./ground/shape";
import { CLOVER, clover, CRUMB, crumbs, FERN, fern, leafyFern, FLOWER, flower, GRASS, MUSHROOM, mushroom, PLANT, REED, SHELL, shell, STALK, stalk, STONE, THATCH, tuft } from "./meadow/plants";
import { Field, type Lands, type Spread } from "./meadow/field";
import { blossoms, type Blossom } from "./meadow/blossoms";
import { BLOOM, BLOOM_COLOUR, BLOOMS } from "./meadow/flowers";
import { Places, type Plant } from "./meadow/places";
import type { Quality } from "./quality";
import { GROUND_RULES, KINDS, type TerrainSurface } from "./terrainSurface";
import { treeKind } from "./forest";
import { NAMED_TREES } from "./treeHabits";
import type { TreeKind } from "./treeShapes";
import { LandAhead } from "./meadow/landAhead";
import type { Trodden } from "./meadow/trodden";
import { CONE, FLOOR, LEAF, MOSS, MOSS_GRAIN, NEEDLES, SEEDLING, SHOOT, TWIG } from "./meadow/forestFloor";
import type { Wind } from "./wind";

interface Planting {
  /** Metres of a tall blade. 0 for ground where no grass grows. */
  grass: number;
  /** How dry it is there, from 0 for fresh to 1 for straw. */
  dry: number;
  /** Up to four flower colours. */
  flowers: string[];
  ferns: number;
  stones: number;
  /** Reeds along rivers and lakes, mushrooms under trees, and shells on beaches. */
  reeds: number;
  mushrooms: number;
  shells: number;
}

/** Flowers for land that has none of its own, when somebody wants some there. */
const BROUGHT = ["#fffdf5", "#ffd23c", "#e8412f", "#8f86ee"];
/** Whether the grass that somebody chose has more flowers than the land would. */
export const wantsFlowers = (grass: Grass | null | undefined) => Boolean(grass && [grass.look, ...grass.strokes.map(({ look }) => look)].some((look) => look && look.flowers > 1));

/** What there can be more or less of. */
type Amount = Exclude<keyof Planting, "flowers" | "dry">;

/** What grows on a theme's open ground. */
export function planting(theme: string, preset: string): Planting | null {
  if (theme === "cyberpunk" || theme === "industrial") return null;
  if (preset === "canyon" || preset === "plateau") return { grass: 0.42, dry: 0.75, flowers: [], ferns: 0, stones: 1.4, reeds: 0.35, mushrooms: 0, shells: 0 };
  if (theme === "post_apocalyptic") return { grass: 0.5, dry: 0.7, flowers: [], ferns: 0, stones: 1.6, reeds: 0.5, mushrooms: 0.2, shells: 0 };
  if (theme === "fantasy") return { grass: 0.46, dry: 0, flowers: ["#d7b8ff", "#8fe3ff", "#ff9fe0", "#fff3b8"], ferns: 0.8, stones: 0.8, reeds: 0.9, mushrooms: 1, shells: 0.5 };
  if (theme === "coastal") return { grass: 0.36, dry: 0.1, flowers: ["#fffaf0", "#ffd84a", "#ff8f70", "#f6b7d8"], ferns: 0.5, stones: 0.7, reeds: 0.7, mushrooms: 0.3, shells: 1 };
  return { grass: 0.42, dry: 0, flowers: ["#fffdf5", "#ffd23c", "#e8412f", "#8f86ee"], ferns: 0.8, stones: 0.9, reeds: 0.9, mushrooms: 0.7, shells: 0.4 };
}

/**
 * Grass, flowers, ferns and stones on the ground around the camera.
 *
 * Nothing is stored per plant. Each layer is a square of slots around the camera, and the graphics
 * card works out what grows at each slot's fixed place from the terrain's height, its cover and
 * what people built there (meadow/places.ts). A plant is always in the same spot, wherever you
 * come from, and an edit to the ground shows at once.
 */
export class GroundCover {
  readonly group = new THREE.Group();
  private fields: Field[] = [];
  private heights: THREE.DataTexture;
  /** Writes the world's finer ground into the heights that plants stand on. */
  private lay: () => void = () => {};
  private map: { value: THREE.Vector3 };
  private places: Places;
  private ahead: LandAhead;
  private shared: Record<string, THREE.IUniform>;
  private eye = { value: new THREE.Vector3() };
  private feet = { value: new THREE.Vector3(0, -1e5, 0) };
  private mown = { value: 0 };
  /** How tall the tallest grass is that the land has by itself. */
  private usual = 0;
  /** The flowers around the camera, as far as the graphics card has told. */
  blossoms: readonly Blossom[] = [];
  /** Whether flowers grow here, or could where somebody wants them. */
  readonly flowering: boolean;

  constructor(
    preview: Preview, growing: Array<Planting | null>, surface: TerrainSurface,
    outside: (x: number, z: number) => number, drawn: (x: number, z: number) => number, quality: Quality, wind: Wind, sun: THREE.IUniform<THREE.Vector3>, trodden: Trodden["uniforms"],
  ) {
    this.group.name = "ground-cover";
    const { resolution: n, size_m: size, heights } = preview.terrain, cell = size / (n - 1);
    // The map runs past the terrain's edge, so the meadow doesn't stop there either.
    const margin = Math.ceil(120 / cell), side = n + margin * 2, corner = -size / 2 - margin * cell;
    let map = new Float32Array(side * side);
    for (let iz = 0; iz < side; iz++) for (let ix = 0; ix < side; ix++) {
      const x = ix - margin, z = iz - margin;
      map[iz * side + ix] = x >= 0 && z >= 0 && x < n && z < n ? heights[z * n + x] ?? 0 : outside(corner + ix * cell, corner + iz * cell);
    }
    // Inside the world plants stand on its finer ground (ground/shape.ts).
    const shape = shapeOf(preview.terrain), times = shape?.times ?? 1, wide = (side - 1) * times + 1;
    if (shape && times > 1) {
      const coarse = map, first = margin * times;
      map = new Float32Array(wide * wide);
      for (let iz = 0; iz < wide; iz++) for (let ix = 0; ix < wide; ix++) {
        const x = ix - first, z = iz - first;
        if (x >= 0 && z >= 0 && x < shape.side && z < shape.side) continue;
        const cx = Math.min(side - 2, Math.floor(ix / times)), cz = Math.min(side - 2, Math.floor(iz / times)), fx = ix / times - cx, fz = iz / times - cz;
        const a = coarse[cz * side + cx], d = coarse[cz * side + cx + 1], b = coarse[(cz + 1) * side + cx], c = coarse[(cz + 1) * side + cx + 1];
        map[iz * wide + ix] = fx + fz <= 1 ? a + (d - a) * fx + (b - a) * fz : c + (b - c) * (1 - fx) + (d - c) * (1 - fz);
      }
    }
    const land = map;
    if (shape && times > 1) this.lay = () => {
      for (let z = 0; z < shape.side; z++) land.set(shape.heights.subarray(z * shape.side, (z + 1) * shape.side), (z + margin * times) * wide + margin * times);
    };
    this.lay();
    this.heights = new THREE.DataTexture(land, wide, wide, THREE.RedFormat, THREE.FloatType);
    this.heights.needsUpdate = true;
    this.map = { value: new THREE.Vector3(corner, cell / times, wide) };
    this.ahead = new LandAhead(drawn, -corner);
    this.places = new Places(
      Object.fromEntries(Object.entries(surface.uniforms).filter(([name]) => name === "groundFallen" || new RegExp(`\\b${name}\\b`).test(GROUND_RULES))),
      surface.uniforms.groundTints, { value: this.heights }, this.map, this.ahead);
    this.places.paths = preview.paths ?? [];
    this.shared = {
      coverEye: this.eye, coverFeet: this.feet, coverSun: sun, coverMown: this.mown,
      windTime: wind.time, windStrength: wind.strength, windDirection: wind.direction, ...trodden,
    };
    // One set of fields for all the kinds of land here, each with its own share of every plant.
    const most = (what: Amount) => Math.max(...growing.map((plants) => plants?.[what] ?? 0));
    const plants = { grass: most("grass"), ferns: most("ferns"), stones: most("stones"), reeds: most("reeds"), mushrooms: most("mushrooms"), shells: most("shells"),
      flowers: growing.map((one) => one?.flowers ?? []).sort((a, b) => b.length - a.length)[0] };
    const brought = !plants.flowers.length && plants.grass > 0 && wantsFlowers(preview.grass), clovers = plants.flowers.length > 0;
    if (brought) plants.flowers = BROUGHT;
    this.flowering = plants.flowers.length > 0;
    this.usual = quality.coverDensity >= 1 ? Math.max(...growing.map((one) => one?.grass ?? 0)) * 1.12 : 0;
    this.grow(preview.grass);
    const shares = (what: Amount | "flowers" | "all") => Array.from({ length: KINDS }, (_, kind) => {
      const one = growing[kind], tall = one?.grass ?? 0;
      const share = !one ? 0 : what === "all" ? 1 : what === "flowers" ? Math.sign(one.flowers.length || (this.flowering ? tall : 0)) : what === "grass" ? Math.sign(tall) : one[what] / Math.max(0.001, plants[what]);
      // Of flowers, the last number says whether they are the land's own.
      return new THREE.Vector3(share, one?.dry ?? 0, what === "flowers" ? Math.sign(one?.flowers.length ?? 0) : tall / Math.max(0.001, plants.grass));
    });
    const petals = plants.flowers.map((colour) => new THREE.Color(colour)).map(({ r, g, b }) => new THREE.Vector3(r, g, b));

    const { coverDensity: density, coverReach: stretch } = quality, fine = density >= 0.5;
    const add = (plant: Plant, what: Amount | "flowers" | "all", { reach, gap, from = 0, ...rest }: Spread, shapes: THREE.BufferGeometry[], code: string, extra: Record<string, THREE.IUniform> = {}, both = true) =>
      this.add(plant, { ...rest, reach: reach * stretch, gap: gap / Math.sqrt(density), from: from * stretch, layer: plant === "crumb" ? 1 : what === "stones" ? 2 : 0, kinds: shares(what) }, shapes, code, extra, both);
    if (plants.grass) {
      const tall = plants.grass * 1.12, thick = Math.min(2.4, 1 / Math.sqrt(density));
      // Few tufts read as tufts on short turf when their blades stand together. Spread out, they would be single hairs.
      const loose = { value: fine ? 1 : 0.34 };
      const grass = (spread: Spread, shapes: THREE.BufferGeometry[], width: number, taller = 1) =>
        add("grass", "grass", { ...spread, tiles: 8 }, shapes, GRASS, { coverTall: { value: tall * taller }, coverWide: { value: width * thick }, coverLoose: loose });
      grass({ reach: 16, gap: 0.105, amount: 1.35 }, [tuft(fine ? 5 : 6, fine ? 5 : 2), tuft(fine ? 5 : 6, fine ? 3 : 2)], 0.0052);
      grass({ reach: 48, gap: 0.29, amount: 1.25, from: 8 }, [tuft(5, fine ? 3 : 2), tuft(5, 2)], 0.0095);
      if (fine) grass({ reach: 128, gap: 0.84, amount: 1.15, from: 34 }, [tuft(5, 2), tuft(5, 1)], 0.026, 1.08);
      // At a path's edge tufts lean out over it.
      if (fine && preview.paths?.length) add("verge", "grass", { reach: 13, gap: 0.075, amount: 1.5 }, [tuft(5, 5), tuft(5, 3)], GRASS, { coverTall: { value: tall * 0.62 }, coverWide: { value: 0.0062 * thick }, coverLoose: loose });
      if (fine) add("thatch", "grass", { reach: 9, gap: 0.10, amount: 1.5 }, [tuft(5, 2), tuft(4, 1)], THATCH);
      add("stalk", "grass", { reach: 36, gap: 0.40, amount: fine ? 0.62 : 0.22 }, [stalk(20, 4), stalk(9, 2)], STALK, { coverTall: { value: tall } });
      if (fine && clovers) add("clover", "flowers", { reach: 12, gap: 0.135, amount: 1.05 }, [clover()], CLOVER);
    }
    if (plants.flowers.length) {
      // Modelled flowers around your feet, and simpler ones at the very same places further away.
      const spread = { gap: 0.46, amount: 0.85, salt: 505.3 }, near = 9;
      const told = (roots: Float32Array, kinds: Float32Array) => { this.blossoms = blossoms(roots, kinds, this.eye.value.x, this.eye.value.z, 36); };
      add("flower", "flowers", { ...spread, reach: 46, from: fine ? near * 0.8 : 0, told }, [flower()], FLOWER, { coverPetals: { value: petals } });
      if (fine) for (const kind of ["daisy", "dandelion", "poppy", "bellflower", "lavender"] as const) {
        add(kind, "flowers", { ...spread, reach: near }, [BLOOMS[kind]()], BLOOM, { coverPetal: { value: petals[BLOOM_COLOUR[kind]] } });
      }
    }
    if (plants.ferns) add("fern", "ferns", { reach: 42, gap: 1.15, amount: plants.ferns }, fine ? [leafyFern(7, 17), fern(7)] : [fern(7)], FERN, { coverFronds: { value: 7 } });
    if (plants.reeds) add("reed", "reeds", { reach: 95, gap: 0.62, amount: plants.reeds * 1.5 }, [tuft(6, fine ? 6 : 3), tuft(6, 3)], REED);
    // Fallen leaves under broad trees, needles and cones under firs, and twigs under both, on any land where plants grow.
    const trees = fine ? preview.objects.map(treeKind) : [], share = (kind: TreeKind) => trees.filter((own) => own === kind).length / Math.max(1, trees.filter(Boolean).length);
    const own = share("broadleaf") + NAMED_TREES.reduce((sum, kind) => sum + share(kind), 0), firs = share("pine");
    if (own + firs > 0) {
      // Each tree has its own below it (groundUse.ts), however few of its kind there are.
      if (own) {
        add("leaf", "all", { reach: 7, gap: 0.075, amount: 1.9, salt: 611.7 }, [FLOOR.leaf(true)], LEAF);
        add("seedling", "all", { reach: 26, gap: 0.55, amount: own * 0.9 }, [FLOOR.seedling(true), FLOOR.seedling(false)], SEEDLING);
        add("leaf", "all", { reach: 20, gap: 0.12, amount: 1.8, from: 5.5 }, [FLOOR.leaf(false)], LEAF);
      }
      if (firs) {
        add("needles", "all", { reach: 9, gap: 0.10, amount: 1.4 }, [FLOOR.needles()], NEEDLES);
        add("cone", "all", { reach: 14, gap: 0.62, amount: 0.5 }, [FLOOR.cone()], CONE, {}, false);
      }
      add("twig", "all", { reach: 15, gap: 0.52, amount: 0.55 }, [FLOOR.twig()], TWIG, {}, false);
      // A cushion and its shoots share their number, and with it their place.
      const cushions = { gap: 0.17, amount: 0.75, salt: 733.1 };
      add("moss", "all", { ...cushions, reach: 13 }, [FLOOR.moss()], MOSS, {}, false);
      add("moss", "all", { ...cushions, reach: 4.5 }, [FLOOR.shoots()], SHOOT);
    }
    if (plants.mushrooms && fine) add("mushroom", "mushrooms", { reach: 22, gap: 0.30, amount: plants.mushrooms }, [mushroom()], MUSHROOM);
    if (plants.shells && fine) add("shell", "shells", { reach: 20, gap: 0.34, amount: plants.shells * 0.35 }, [shell()], SHELL);
    // What the ground is made of, as far as you can see it: from a few steps away it's only its colour.
    if (fine) add("crumb", "all", { reach: 5, gap: 0.085, amount: 1 }, [crumbs([1, 1, 0, 0, 0, 0, 0]), crumbs([0, 0, 0, 0])], CRUMB, {}, false);
    if (plants.stones) {
      const stone = (detail: number) => new THREE.IcosahedronGeometry(1, detail).deleteAttribute("uv").deleteAttribute("normal");
      add("stone", "stones", { reach: 30, gap: 0.75, amount: plants.stones }, [stone(1)], STONE, { coverBig: { value: 0.11 } }, false);
      add("stone", "stones", { reach: 110, gap: 4.6, amount: plants.stones }, [stone(fine ? 3 : 1), stone(fine ? 2 : 1)], STONE, { coverBig: { value: 0.5 } }, false);
    }
  }

  private add(plant: Plant, spread: Spread & Lands, shapes: THREE.BufferGeometry[], code: string, extra: Record<string, THREE.IUniform>, both: boolean) {
    this.fields.push(new Field(this.group, plant, spread, spread.salt ?? 17.3 * (this.fields.length + 1), shapes, (_, own) => {
      const material = new THREE.MeshStandardMaterial({ roughness: both ? 0.78 : 0.93, metalness: 0, side: both ? THREE.DoubleSide : THREE.FrontSide });
      material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, this.shared, own, extra);
        shader.vertexShader = `#define COVER_STANDS ${plant === "grass" || plant === "verge" ? "1.0" : "coverKind.w"}\n` + PLANT + code + shader.vertexShader
          .replace("#include <beginnormal_vertex>", "vec3 coverPoint, objectNormal;\n coverVertex(coverPoint, objectNormal);\n vSunlit = coverLight(coverPoint);")
          // Plants know their place in the world, and a tile stands somewhere in it.
          .replace("#include <begin_vertex>", "vec3 transformed = coverPoint - modelMatrix[3].xyz;");
        // Blades are too thin to mirror water: wet grass is only darker.
        shader.fragmentShader = `#define OWN_WET\n${both ? "#define LEAF_THROUGH 0.8\n" : ""}#define SUN_LEFT vSunlit\nvarying float vSunlit;\nvarying vec3 vCover;\nvarying vec4 vBlade;\n${code === MOSS ? MOSS_GRAIN : ""}` + shader.fragmentShader
          // Close by, a blade has a fold along its middle and fine veins beside it.
          .replace("#include <map_fragment>", code === MOSS ? "diffuseColor.rgb = vCover * (0.45 + 1.1 * mossGrain(vBlade.xyz * 2.6));"
            : "diffuseColor.rgb = vCover * mix(1.0, (1.0 - smoothstep(0.20, 0.0, abs(vBlade.x)) * 0.30) * (0.93 + sin(vBlade.x * 15.0) * 0.07), vBlade.z);")
          .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(roughness, 0.44, vBlade.z * vBlade.w);")
          // Thin leaves catch the light from both sides.
          .replace("#include <normal_fragment_begin>", "vec3 normal = normalize(vNormal);\n vec3 nonPerturbedNormal = normal;")
          // The plants around a blade hide the horizon, which it would mirror most of all.
          .replace("#include <aomap_fragment>", "#include <aomap_fragment>\nreflectedLight.indirectSpecular *= 0.25;");
      };
      material.customProgramCacheKey = () => `meadow-${code === BLOOM ? "bloom" : code === SHOOT ? "shoot" : plant}`;
      return material;
    }, (x, z, wide) => this.range(x, z, wide)));
  }

  /** The lowest and the highest ground of a square, from its corner on. */
  private range(x: number, z: number, wide: number): [number, number] {
    const { x: corner, y: step, z: side } = this.map.value, data = this.heights.image.data as Float32Array;
    const at = (value: number) => THREE.MathUtils.clamp(Math.floor((value - corner) / step), 0, side - 1), stride = Math.max(1, Math.floor(wide / step / 12));
    let low = Infinity, high = -Infinity;
    for (let iz = at(z); iz <= at(z + wide) + stride; iz += stride) for (let ix = at(x); ix <= at(x + wide) + stride; ix += stride) {
      const height = data[Math.min(side - 1, iz) * side + Math.min(side - 1, ix)];
      if (height < low) low = height;
      if (height > high) high = height;
    }
    // Past the end of that map the land is in the piece that goes along with whoever walks there.
    if (Math.max(-x, x + wide, -z, z + wide) > -corner) {
      if (Math.max(x, -x - wide, z, -z - wide) > -corner) [low, high] = [Infinity, -Infinity];
      for (const height of this.ahead.over(x, z, wide)) { low = Math.min(low, height); high = Math.max(high, height); }
      if (low > high) low = high = 0;
    }
    return [low, high];
  }

  /** Somebody chose another look for the grass. How tall it stands decides how much sun gets to its roots. */
  grow(grass: Grass | null | undefined) { this.mown.value = this.usual * (grass?.look ? grass.look.height * Math.min(1, grass.look.thickness) : 1); }

  /** The ground moved: plants stand on it again. */
  refresh() {
    this.lay();
    this.heights.needsUpdate = true;
  }

  /** `feet` is where the player stands, or null outside Play. `ground` is the height under the camera. */
  update(renderer: THREE.WebGLRenderer, camera: THREE.Camera, ground: number, feet: THREE.Vector3 | null) {
    const { position } = camera;
    this.ahead.update(position, Math.max(0, ...this.fields.map(({ reach }) => reach)));
    const stamp = this.places.stamp();
    this.eye.value.copy(position);
    if (feet) this.feet.value.copy(feet);
    else this.feet.value.set(0, -1e5, 0);
    for (const field of this.fields) field.update(renderer, position, this.places, stamp, position.y - ground < field.reach);
  }

  dispose() {
    this.group.removeFromParent();
    this.heights.dispose();
    this.places.dispose();
    this.ahead.dispose();
    for (const field of this.fields) field.dispose();
    this.fields = [];
  }
}
