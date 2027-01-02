import { stoneOf } from "../foes/golem";
import * as THREE from "three";
import type { SceneObject } from "../../types";
import { resolveAsset } from "../assets";
import { dice } from "../buildings/plan";
import type { Point } from "../buildings/shape";
import catalog from "../models/catalog.json";
import { Copies, type Copy } from "../models/copies";
import { openModel, type Model } from "../models/library";
import { isRelicKind, relicModel, type Relic } from "../relics/relics";
import { lighten } from "../models/lighterCopies";
import { standing } from "../creatures/den";
import { creatureKey } from "../creatures/recipe";
import { isTree, swaying } from "../ownTrees";
import type { Quality } from "../quality";
import type { Wind } from "../wind";
import { carPaint } from "./carPaint";
import type { Clutter } from "./clutter";

/** Every finished model that stands in a street or a yard. */
export const PROPS = { ...catalog.props, ...catalog.cars };
export type PropModel = keyof typeof PROPS | `own/${string}` | `creature/${string}` | `relic/${string}`;

export const isCar = (name: string): name is keyof typeof catalog.cars => name in catalog.cars;
/** A model that somebody brought. It fills a box of one metre, whatever its size was. */
export const isOwn = (name: string): name is `own/${string}` => name.startsWith("own/");
/** A creature that the studio models from its recipe. Its name is that recipe, and it is a metre tall. */
export const isCreature = (name: string): name is `creature/${string}` => name.startsWith("creature/");
/** Something made of iron that the studio models, with the colour of its wood in its name. It fills a box of one metre. */
export const isRelic = (name: string): name is `relic/${string}` => name.startsWith("relic/");
/** Whether the studio makes a model itself, so that there is no file for it. */
export const isMade = (name: string) => isCreature(name) || isRelic(name);
/** Where a model's file is. One that the studio makes has none. */
export const propFile = (name: string) => isOwn(name) ? `${name}.glb` : `${isCar(name) ? "cars" : "props"}/${name}.glb`;
const sizeOf = (name: PropModel): number[] => isOwn(name) || isMade(name) ? [1, 1, 1] : PROPS[name as keyof typeof PROPS].size;

/** How many times its own size away a thing changes to a lighter copy, and where it is too small to see. */
const REACH = [6, 22, 220];
/** The same for cars, which have a level more and an inside that shows only up close. */
const CAR_REACH = [2.6, 8, 34, 260];

const relicOf = (name: `relic/${string}`) => { const [kind, wood] = name.slice("relic/".length).split("|"); return relicModel(kind as Relic, wood); };

/** The size each kind of thing was made for, when that isn't simply how large its model is. */
const MADE_FOR: Partial<Record<PropModel, [number, number, number]>> = {
  streetlight_old: [8, 8, 8], // as tall as it is, and its arm grows with it
  streetlight_modern: [8, 8, 8],
  // Every car is made for the same place in a street, and keeps its own size in it.
  ...Object.fromEntries(Object.keys(catalog.cars).map((name) => [name, [2.2, 1.7, 4.8]])),
};
const KINDS: Record<string, PropModel> = { bench: "bench", crate: "crate", dumpster: "dumpster", vending_machine: "vending_machine", planter: "planter", golem: "stone_golem" };

/** The finished model that draws a thing, or null for one that is drawn from simple shapes. */
export function propModel(object: SceneObject, old: boolean): PropModel | null {
  const { archetype, params } = resolveAsset(object);
  if (archetype === "own_model") return `own/${String(params.model)}`;
  if (archetype === "creature") return `creature/${creatureKey(resolveAsset(object))}`;
  // Something with a surface of its own is wrapped in that instead.
  if (object.material) return null;
  if (isRelicKind(archetype)) return `relic/${archetype}|${resolveAsset(object).materials.trim || object.accent}`;
  if (archetype === "vehicle") return carModel(Math.trunc(Number(params.seed) || 1) + 1, params.type === "van");
  return archetype === "streetlight" ? (old ? "streetlight_old" : "streetlight_modern") : KINDS[archetype] ?? null;
}

/** The kind of car that a seed makes. */
export function carModel(seed: number, van: boolean): PropModel {
  const pick = dice(seed).roll();
  return van ? "van" : pick < 0.32 ? "sedan" : pick < 0.62 ? "hatch" : pick < 0.92 ? "suv" : "coupe";
}

/** How a model is stretched to an object's size. */
export function propScale(name: PropModel, [w, h, d]: [number, number, number]): THREE.Vector3 {
  const [mw, mh, md] = MADE_FOR[name] ?? sizeOf(name);
  return name.startsWith("streetlight") || isCreature(name) ? new THREE.Vector3().setScalar(h / mh) : new THREE.Vector3(w / mw, h / mh, d / md);
}

const DUMPSTER = new THREE.Color("#2f5d46"), PETALS = new THREE.Color("#ff6a88");

/** Models are painted in light grey, so a colour multiplied with them would come out a little darker. */
const overPaint = (colour: THREE.Color) => colour.multiplyScalar(1.25);

/** The colour of a thing's painted parts. */
function tintOf(object: SceneObject, name: PropModel): THREE.Color | undefined {
  const { materials } = resolveAsset(object), body = new THREE.Color(materials.body || object.color);
  if (isCar(name)) return carPaint(body);
  if (name === "dumpster") return overPaint(body.lerp(DUMPSTER, 0.55));
  if (name === "stone_golem") return stoneOf(object).body;
  // Dark scale and dirt lie over most of it, so the iron under them is lighter than it looks.
  if (isRelic(name)) return body.multiplyScalar(2.1);
  if (name === "vending_machine") return overPaint(body);
  return name === "planter" ? overPaint(new THREE.Color(materials.trim || object.accent).lerp(PETALS, 0.5)) : undefined;
}

const UP = new THREE.Vector3(0, 1, 0);
/** `up` is the way up from the road that a car stands on. */
const poseOf = (name: PropModel, { position: [x, y, z], rotation_y, size }: Pick<SceneObject, "position" | "rotation_y" | "size">, up?: Point) => {
  const turned = new THREE.Quaternion().setFromAxisAngle(UP, rotation_y);
  if (up) turned.premultiply(new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(...up).normalize()));
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), turned, propScale(name, size));
};

/** The model's own pictures, with a colour laid over the paint but not over its chips, rust and dirt. */
function propMaterial(source: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  const material = source.clone();
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = "#ifdef USE_INSTANCING_COLOR\nattribute float _paint;\n#endif\nvarying float vPropPaint;\n" + shader.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
      vPropPaint = 0.0;
      #ifdef USE_INSTANCING_COLOR
        vPropPaint = _paint;
      #endif`);
    shader.fragmentShader = "varying float vPropPaint;\n" + shader.fragmentShader.replace("#include <color_fragment>", `
      #ifdef USE_COLOR
        // How much paint is left here: chips, rust and dirt are darker than its light grey, and bare steel shines.
        float paintLeft = vPropPaint * clamp((diffuseColor.g - 0.10) / 0.66, 0.0, 1.0) * (1.0 - texture2D(metalnessMap, vMetalnessMapUv).b);
        diffuseColor.rgb = max(diffuseColor.rgb + (vColor.rgb - 1.0) * 0.76 * paintLeft, 0.0);
      #endif`);
  };
  material.customProgramCacheKey = () => "street-prop";
  return material;
}

/** A car's own materials. Clear lacquer over the paint costs a second reflection, so slower computers do without. */
function carMaterial(source: THREE.MeshStandardMaterial, fine: boolean): THREE.MeshStandardMaterial {
  if (source.name !== "M_Car_Paint" || fine) return source.clone();
  return new THREE.MeshStandardMaterial({ name: source.name, color: source.color, vertexColors: true, roughness: 0.24, metalness: 0.2 });
}

/** How many creatures stay modelled that the world doesn't have, for pictures of designs. */
const IDLE = 10;

/** Street and yard things drawn as copies of finished models. */
export class Props extends THREE.Group {
  /** Settles once the models have arrived, or couldn't. */
  ready: Promise<void> = Promise.resolve();
  /** Settles once models that came with one level have lighter ones too. Files for games wait for it; the world doesn't. */
  lighter: Promise<unknown> = Promise.resolve();
  /** Whether models are still on their way. */
  waiting = 0;
  private open = new Map<PropModel, Copies[]>();
  private night = 0;
  private asked = new Set<PropModel>();
  private failed = new Set<PropModel>();
  private copies = new Map<PropModel, Copy[]>();
  private home = new Map<string, { name: PropModel; copy: Copy; saved: THREE.Matrix4 }>();
  /** What a creature looked like before, drawn until the new one is modelled. */
  private before = new Map<PropModel, Array<{ name: PropModel; copy: Copy }>>();
  private eye = new THREE.Vector3();
  private seenFrom = new THREE.Vector3(Infinity, 0, 0);
  private gone = false;

  /** `changed` runs when models arrive. It is told when one couldn't, so that its things are drawn another way. Trees that were changed move in `wind`. */
  constructor(private quality: Quality, private changed: (missing: boolean) => void, private wind: Wind | null = null) {
    super();
    this.name = "Street things";
  }

  private get plain() { return this.quality.level === "low"; }

  /** The model that will draw an object, unless that model couldn't be opened. */
  modelOf(object: SceneObject, old: boolean): PropModel | null {
    const name = propModel(object, old);
    return name && !this.failed.has(name) ? name : null;
  }

  /** Takes the things of a world, and the small ones around them. `y` is the height each one stands at. */
  place(things: { object: SceneObject; name: PropModel; y: number; up?: Point }[], clutter: (Clutter & { y: number })[] = []) {
    const last = new Map(this.home);
    this.copies.clear();
    this.home.clear();
    this.before.clear();
    for (const { model, x, y, z, up, turn, tint } of clutter) {
      if (this.failed.has(model)) continue;
      const copy: Copy = { matrix: new THREE.Matrix4().makeRotationY(turn).setPosition(x, y + up, z), size: Math.max(...sizeOf(model)), tint: tint ? overPaint(new THREE.Color(tint)) : undefined };
      if (!this.copies.has(model)) this.copies.set(model, []);
      this.copies.get(model)!.push(copy);
    }
    for (const { object, name, y, up } of things) {
      const matrix = poseOf(name, { ...object, position: [object.position[0], y, object.position[2]] }, up);
      const copy: Copy = { matrix, size: Math.max(...sizeOf(name)) * matrix.getMaxScaleOnAxis(), id: object.id, tint: tintOf(object, name) };
      if (!this.copies.has(name)) this.copies.set(name, []);
      this.copies.get(name)!.push(copy);
      this.home.set(object.id, { name, copy, saved: matrix.clone() });
      const was = last.get(object.id);
      if (isCreature(name) && !this.open.has(name) && was && isCreature(was.name) && this.open.has(was.name)) {
        if (!this.copies.has(was.name)) this.copies.set(was.name, []);
        this.copies.get(was.name)!.push(was.copy);
        this.before.set(name, [...this.before.get(name) ?? [], was]);
      }
    }
    const missing = [...this.copies.keys()].filter((name) => !this.asked.has(name));
    if (missing.length) {
      this.waiting += 1;
      const before = this.ready;
      this.ready = Promise.all([before, ...missing.map((name) => this.fetch(name))]).then(() => {
        this.waiting -= 1;
        if (this.gone) return;
        this.fill();
        this.changed(missing.some((name) => this.failed.has(name)));
      });
    }
    this.fill();
    this.tidy();
  }

  /** Creatures come in endless versions, each with a model of its own. The few that were looked at last stay, beside those of the world. */
  private tidy() {
    const unused = [...this.open.keys()].filter((name) => isCreature(name) && !this.copies.get(name)?.length);
    for (const name of unused.slice(0, Math.max(0, unused.length - IDLE))) {
      for (const copies of this.open.get(name)!) { copies.dispose(); copies.material.dispose(); for (const level of copies.model.levels) level.dispose(); }
      this.open.delete(name);
      this.asked.delete(name);
    }
  }

  /** Brings the model of something that isn't in the world like this yet. */
  async bring(object: SceneObject, old: boolean): Promise<boolean> {
    const name = this.modelOf(object, old);
    if (!name) return false;
    if (!this.asked.has(name)) await this.fetch(name); else while (!this.gone && !this.open.has(name) && !this.failed.has(name)) await new Promise((done) => setTimeout(done, 60));
    return !this.gone && this.open.has(name);
  }

  /** A creature by itself with its coat, hair and all, as it stands in the world. Null while its model isn't here. */
  dressed(object: SceneObject, old: boolean): THREE.Mesh[] | null {
    const name = this.modelOf(object, old), all = name && isCreature(name) && this.open.get(name);
    if (!name || !all) return null;
    return all.map(({ model, material }) => {
      const many = model.layers ?? 1, geometry = model.levels[0].clone(), mesh = new THREE.InstancedMesh(geometry, material, many), here = new THREE.Matrix4();
      for (let i = 0; i < many; i++) mesh.setMatrixAt(i, here);
      mesh.name = model.name;
      mesh.position.set(...object.position);
      mesh.rotation.y = object.rotation_y;
      mesh.scale.copy(propScale(name, object.size));
      mesh.castShadow = !model.layers;
      mesh.receiveShadow = true;
      return mesh;
    });
  }

  /** Whether the model that draws a thing is here. Asks for it when it isn't, for a thing that isn't in the world. */
  has(object: SceneObject, old: boolean): boolean {
    const name = this.modelOf(object, old);
    if (!name || this.open.has(name)) return true;
    if (!this.asked.has(name)) void this.fetch(name);
    return false;
  }

  private async fetch(name: PropModel) {
    this.asked.add(name);
    try {
      const own = isOwn(name), model = await (isCreature(name) ? standing(name.slice("creature/".length)) : isRelic(name) ? relicOf(name) : own ? openModel("own", name.slice(4)) : openModel(isCar(name) ? "cars" : "props", name)), before = model.levels.length;
      if (this.gone) return;
      this.draw(name, model);
      for (const { name: was, copy } of this.before.get(name) ?? []) { const list = this.copies.get(was); list?.splice(list.indexOf(copy), 1); }
      this.before.delete(name);
      if (isCreature(name)) this.tidy();
      if (own) this.lighter = Promise.all([this.lighter, lighten(model).then(() => {
        if (this.gone || model.levels.length === before) return;
        for (const part of [model, ...model.also ?? []]) looks.delete(part);
        this.draw(name, model);
        this.fill(name);
        this.changed(false);
      })]);
    } catch {
      this.failed.add(name);
    }
  }

  /** Makes room for the copies of a model. When it was drawn before, its materials stay, so nothing has to be prepared again. */
  private draw(name: PropModel, model: Model) {
    const old = this.open.get(name), car = isCar(name), own = isOwn(name), grows = own && this.wind !== null && isTree(model);
    old?.forEach((copies) => copies.dispose());
    const all = [model, ...model.also ?? []].map((part, i) => {
      const tree = old ? { material: old[i].material, shadow: old[i].meshes[0].customDepthMaterial } : grows ? swaying(part, this.wind!) : null;
      const made = new Copies(part, tree?.material ?? (isMade(name) ? part.material : car || own ? carMaterial(part.material, this.quality.level === "high" || this.quality.level === "ultra") : propMaterial(part.material)), car ? CAR_REACH : REACH, this.plain ? 1 : 0);
      if (tree) for (const mesh of made.meshes) mesh.customDepthMaterial = tree.shadow;
      return made;
    });
    // Light passes through glass, and what is behind it is drawn first.
    for (const { material, meshes } of all) if (material.transparent) for (const mesh of meshes) mesh.castShadow = false;
    this.open.set(name, all);
    this.add(...all.flatMap(({ meshes }) => meshes));
    this.glow();
  }

  /** Shows a thing somewhere else before that is saved. Null puts it back. */
  move(id: string, pose: Pick<SceneObject, "position" | "rotation_y" | "size"> | null) {
    const home = this.home.get(id);
    if (!home) return;
    if (pose) home.copy.matrix.copy(poseOf(home.name, pose)); else home.copy.matrix.copy(home.saved);
    this.fill(home.name);
  }

  /** Takes a thing out of sight, while something else stands in for it. */
  hide(id: string) {
    const home = this.home.get(id);
    if (!home) return;
    home.copy.matrix.scale(new THREE.Vector3().setScalar(1e-5));
    this.fill(home.name);
  }

  /** Puts everything back where it is saved. */
  reset() {
    for (const { copy, saved } of this.home.values()) copy.matrix.copy(saved);
    this.fill();
  }

  /** Call once per frame. Returns true when things changed their detail. */
  update(eye: THREE.Vector3): boolean {
    this.eye.copy(eye);
    if (!this.open.size || eye.distanceToSquared(this.seenFrom) < 4) return false;
    this.fill();
    return true;
  }

  private fill(only?: PropModel) {
    this.seenFrom.copy(this.eye);
    for (const [name, all] of this.open) if (!only || name === only) {
      // Only the first material takes a colour: a car's paint, but not its tyres.
      const list = this.copies.get(name) ?? [], plain = all.length > 1 ? list.map((copy) => ({ ...copy, tint: undefined })) : list;
      all.forEach((copies, i) => copies.fill(i ? plain : list, this.eye));
    }
  }

  /** How dark it is, from 0 to 1. Cars have their lamps lit at night. */
  light(night: number) {
    if (Math.abs(night - this.night) < 0.02) return;
    this.night = night;
    this.glow();
  }

  private glow() {
    for (const [name, all] of this.open) if (isCar(name)) for (const { material } of all) if (material instanceof THREE.MeshStandardMaterial && material.emissiveMap) material.emissiveIntensity = 0.22 + this.night * 3.2;
  }

  /** One thing by itself, standing at the middle of the world, for a trial or an export. `level` 0 is the finest. */
  alone(object: SceneObject, old: boolean, level = 0): THREE.Mesh[] | null {
    const name = this.modelOf(object, old), model = name && this.open.get(name)?.[0].model;
    if (!name || !model) return null;
    return [model, ...(model.also ?? []).filter(({ layers }) => !layers)].flatMap((part, i) => {
      const geometry = coloured(part, i ? undefined : tintOf(object, name), level);
      if (!geometry.index?.count) return [];
      const mesh = new THREE.Mesh(geometry, painted(part.material));
      mesh.name = `SM_${isCreature(name) ? "creature" : isRelic(name) ? part.name : name}`;
      mesh.scale.copy(propScale(name, object.size));
      mesh.castShadow = !part.material.transparent;
      mesh.receiveShadow = true;
      return [mesh];
    });
  }

  /** The car that draws an object, its paint and how it's scaled, for whoever wants its file with every door and wheel. */
  carOf(object: SceneObject, old: boolean): { name: string; paint: THREE.Color; scale: THREE.Vector3 } | null {
    const name = this.modelOf(object, old);
    return name && isCar(name) && this.open.has(name) ? { name, paint: tintOf(object, name)!, scale: propScale(name, object.size) } : null;
  }

  /** The model that somebody brought for an object, once it's here. */
  broughtFor(object: SceneObject, old: boolean): Model | null {
    const name = this.modelOf(object, old);
    return name && isOwn(name) ? this.open.get(name)?.[0].model ?? null : null;
  }

  /** What makes two things the same model, or null for one that no finished model draws. */
  lookOf(object: SceneObject, old: boolean): string | null {
    const name = this.modelOf(object, old);
    return name && JSON.stringify([name, tintOf(object, name)?.getHexString(), object.size, resolveAsset(object).params.banner === true]);
  }

  /** One node for each small thing that isn't an object of its own, for an exported world. */
  scattered(level = 0): THREE.Mesh[] {
    return [...this.copies].flatMap(([name, copies]) => {
      const model = this.open.get(name)?.[0].model;
      return model ? copies.filter(({ id }) => !id).map(({ matrix, tint }, i) => {
        const mesh = new THREE.Mesh(coloured(model, tint, level), painted(model.material));
        mesh.name = `${name}_${i + 1}`;
        matrix.decompose(mesh.position, mesh.quaternion, mesh.scale);
        mesh.updateMatrixWorld(true);
        return mesh;
      }) : [];
    });
  }

  dispose() {
    this.gone = true;
    this.removeFromParent();
    for (const all of this.open.values()) for (const copies of all) {
      copies.material.dispose();
      copies.meshes[0]?.customDepthMaterial?.dispose();
      copies.dispose();
    }
    this.open.clear();
  }
}

const paints = new WeakMap<THREE.MeshStandardMaterial, THREE.MeshStandardMaterial>();

/** The same pictures, multiplied by a colour at each corner, which every 3D program can read. */
function painted(source: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  let material = paints.get(source);
  if (!material) {
    material = source.clone();
    material.vertexColors = true;
    paints.set(source, material);
  }
  return material;
}

const looks = new WeakMap<Model, Map<string, THREE.BufferGeometry>>();

/** One level of a model in a colour, made once so that an exported file holds it once. */
function coloured(model: Model, tint = WHITE, level = 0): THREE.BufferGeometry {
  const made = looks.get(model) ?? new Map<string, THREE.BufferGeometry>(), key = `${tint.getHexString()}-${level}`;
  looks.set(model, made);
  let geometry = made.get(key);
  if (!geometry) made.set(key, geometry = tinted(model.levels[Math.min(level, model.levels.length - 1)], tint));
  return geometry;
}

function tinted(source: THREE.BufferGeometry, tint: THREE.Color): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry(), paint = source.getAttribute("_paint"), shade = source.getAttribute("color"), count = source.getAttribute("position").count, colours = new Float32Array(count * 3);
  for (const name of ["position", "normal", "uv", "tangent"]) if (source.hasAttribute(name)) geometry.setAttribute(name, source.getAttribute(name));
  geometry.setIndex(source.index);
  for (let i = 0; i < count; i++) {
    // Cars are painted all over and carry the shade between their parts; other things say where their paint is.
    const share = paint ? paint.getX(i) : shade ? 1 : 0;
    colours[i * 3] = (1 + (Math.min(1, tint.r) - 1) * share) * (shade?.getX(i) ?? 1);
    colours[i * 3 + 1] = (1 + (Math.min(1, tint.g) - 1) * share) * (shade?.getY(i) ?? 1);
    colours[i * 3 + 2] = (1 + (Math.min(1, tint.b) - 1) * share) * (shade?.getZ(i) ?? 1);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  return geometry;
}

const WHITE = new THREE.Color(1, 1, 1);
