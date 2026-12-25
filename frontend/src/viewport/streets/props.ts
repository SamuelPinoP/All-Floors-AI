import * as THREE from "three";
import type { SceneObject } from "../../types";
import { resolveAsset } from "../assets";
import catalog from "../models/catalog.json";
import { Copies, type Copy } from "../models/copies";
import { openModel, type Model } from "../models/library";
import type { Quality } from "../quality";
import type { Clutter } from "./clutter";

export type PropModel = keyof typeof catalog.props;

/** How many times its own size away a thing changes to a lighter copy, and where it is too small to see. */
const REACH = [6, 22, 220];

/** The size each kind of thing was made for, when that isn't simply how large its model is. */
const MADE_FOR: Partial<Record<PropModel, [number, number, number]>> = {
  streetlight_old: [8, 8, 8], // as tall as it is, and its arm grows with it
  streetlight_modern: [8, 8, 8],
};
const KINDS: Record<string, PropModel> = { bench: "bench", crate: "crate", dumpster: "dumpster", vending_machine: "vending_machine", planter: "planter", golem: "stone_golem" };

/** The finished model that draws a thing, or null for one that is drawn from simple shapes. */
export function propModel(object: SceneObject, old: boolean): PropModel | null {
  // Something with a surface of its own is wrapped in that instead.
  if (object.material || object.library_asset_id) return null;
  const { archetype } = resolveAsset(object);
  return archetype === "streetlight" ? (old ? "streetlight_old" : "streetlight_modern") : KINDS[archetype] ?? null;
}

/** How a model is stretched to an object's size. */
export function propScale(name: PropModel, [w, h, d]: [number, number, number]): THREE.Vector3 {
  const [mw, mh, md] = MADE_FOR[name] ?? catalog.props[name].size;
  return name.startsWith("streetlight") ? new THREE.Vector3().setScalar(h / mh) : new THREE.Vector3(w / mw, h / mh, d / md);
}

const DUMPSTER = new THREE.Color("#2f5d46"), PETALS = new THREE.Color("#ff6a88");

/** Models are painted in light grey, so a colour multiplied with them would come out a little darker. */
const overPaint = (colour: THREE.Color) => colour.multiplyScalar(1.25);

/** The colour of a thing's painted parts. */
function tintOf(object: SceneObject, name: PropModel): THREE.Color | undefined {
  const { materials } = resolveAsset(object), body = new THREE.Color(materials.body || object.color);
  if (name === "dumpster") return overPaint(body.lerp(DUMPSTER, 0.55));
  if (name === "vending_machine") return overPaint(body);
  return name === "planter" ? overPaint(new THREE.Color(materials.trim || object.accent).lerp(PETALS, 0.5)) : undefined;
}

const UP = new THREE.Vector3(0, 1, 0);
const poseOf = (name: PropModel, { position: [x, y, z], rotation_y, size }: Pick<SceneObject, "position" | "rotation_y" | "size">) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(UP, rotation_y), propScale(name, size));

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

/** Street and yard things drawn as copies of finished models. */
export class Props extends THREE.Group {
  /** Settles once the models have arrived, or couldn't. */
  ready: Promise<void> = Promise.resolve();
  /** Whether models are still on their way. */
  waiting = 0;
  private open = new Map<PropModel, Copies>();
  private asked = new Set<PropModel>();
  private failed = new Set<PropModel>();
  private copies = new Map<PropModel, Copy[]>();
  private home = new Map<string, { name: PropModel; copy: Copy; saved: THREE.Matrix4 }>();
  private eye = new THREE.Vector3();
  private seenFrom = new THREE.Vector3(Infinity, 0, 0);
  private gone = false;

  /** `changed` runs when models arrive. It is told when one couldn't, so that its things are drawn another way. */
  constructor(private quality: Quality, private changed: (missing: boolean) => void) {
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
  place(things: { object: SceneObject; name: PropModel; y: number }[], clutter: (Clutter & { y: number })[] = []) {
    this.copies.clear();
    this.home.clear();
    for (const { model, x, y, z, up, turn, tint } of clutter) {
      if (this.failed.has(model)) continue;
      const copy: Copy = { matrix: new THREE.Matrix4().makeRotationY(turn).setPosition(x, y + up, z), size: Math.max(...catalog.props[model].size), tint: tint ? overPaint(new THREE.Color(tint)) : undefined };
      if (!this.copies.has(model)) this.copies.set(model, []);
      this.copies.get(model)!.push(copy);
    }
    for (const { object, name, y } of things) {
      const matrix = poseOf(name, { ...object, position: [object.position[0], y, object.position[2]] });
      const copy: Copy = { matrix, size: Math.max(...catalog.props[name].size) * matrix.getMaxScaleOnAxis(), id: object.id, tint: tintOf(object, name) };
      if (!this.copies.has(name)) this.copies.set(name, []);
      this.copies.get(name)!.push(copy);
      this.home.set(object.id, { name, copy, saved: matrix.clone() });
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
      const model = await openModel("props", name);
      if (this.gone) return;
      const copies = new Copies(model, propMaterial(model.material), REACH, this.plain ? 1 : 0);
      this.open.set(name, copies);
      this.add(...copies.meshes);
    } catch {
      this.failed.add(name);
    }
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
    for (const [name, copies] of this.open) if (!only || name === only) copies.fill(this.copies.get(name) ?? [], this.eye);
  }

  /** One thing by itself, standing at the middle of the world, for a trial or an export. `level` 0 is the finest. */
  alone(object: SceneObject, old: boolean, level = 0): THREE.Mesh | null {
    const name = this.modelOf(object, old), model = name && this.open.get(name)?.model;
    if (!name || !model) return null;
    const mesh = new THREE.Mesh(coloured(model, tintOf(object, name), level), painted(model.material));
    mesh.name = `SM_${name}`;
    mesh.scale.copy(propScale(name, object.size));
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }

  /** What makes two things the same model, or null for one that no finished model draws. */
  lookOf(object: SceneObject, old: boolean): string | null {
    const name = this.modelOf(object, old);
    return name && JSON.stringify([name, tintOf(object, name)?.getHexString(), object.size, resolveAsset(object).params.banner === true]);
  }

  /** One node for each small thing that isn't an object of its own, for an exported world. */
  scattered(level = 0): THREE.Mesh[] {
    return [...this.copies].flatMap(([name, copies]) => {
      const model = this.open.get(name)?.model;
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
    for (const copies of this.open.values()) {
      copies.material.dispose();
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
  const geometry = new THREE.BufferGeometry(), paint = source.getAttribute("_paint"), count = source.getAttribute("position").count, colours = new Float32Array(count * 3);
  for (const name of ["position", "normal", "uv", "tangent"]) if (source.hasAttribute(name)) geometry.setAttribute(name, source.getAttribute(name));
  geometry.setIndex(source.index);
  for (let i = 0; i < count; i++) {
    const share = paint ? paint.getX(i) : 0;
    colours[i * 3] = 1 + (Math.min(1, tint.r) - 1) * share;
    colours[i * 3 + 1] = 1 + (Math.min(1, tint.g) - 1) * share;
    colours[i * 3 + 2] = 1 + (Math.min(1, tint.b) - 1) * share;
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  return geometry;
}

const WHITE = new THREE.Color(1, 1, 1);
