import * as THREE from "three";
import { madeOf } from "../../engine/foes";
import type { SceneObject } from "../../types";
import { resolveAsset } from "../assets";
import { plainName } from "../gamePack";
import type { Model } from "./build";
import { coatLooks, coatsOf, creatureModel } from "./den";
import { movesOf } from "./moves";
import { creatureKey } from "./recipe";
import { skinPictures, type SkinPictures } from "./skinPictures";
import { unwrap } from "./unwrap";

/** How many layers of hair a file has. Each shows the hairs that reach up to it. */
const LAYERS = 8;
const SKIN = { fur: "Skin", hide: "Hide", scales: "Scales", bone: "Bone", shell: "Shell", metal: "Metal", bark: "Wood", jelly: "Jelly", stone: "Stone", ice: "Ice" } as const;

/** A creature as other programs take it: a skeleton with its bones named, a skin made of pictures, and a clip for each movement. */
export interface Leaver { group: THREE.Group; clips: THREE.AnimationClip[] }

/** What every program reads of a shape, as large as it is in the world. */
const plain = (geometry: THREE.BufferGeometry, scale: number) => {
  const shape = new THREE.BufferGeometry(), position = geometry.attributes.position.clone() as THREE.BufferAttribute;
  for (let i = 0; i < position.array.length; i++) position.array[i] *= scale;
  shape.setAttribute("position", position);
  for (const name of ["normal", "uv", "skinIndex", "skinWeight"]) shape.setAttribute(name, geometry.getAttribute(name));
  shape.setIndex(geometry.index);
  return shape;
};

/** The layers of its hair, each a little further out. Where nothing grows there is none. */
function hairOf(geometry: THREE.BufferGeometry, scale: number): THREE.BufferGeometry {
  const { position, normal, way, coat, uv, skinIndex, skinWeight } = geometry.attributes, many = position.count, index = geometry.index!;
  const grows = (v: number) => coat.getX(v) >= 0.0016, faces: number[] = [];
  for (let i = 0; i < index.count; i += 3) { const face = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]; if (face.some(grows)) faces.push(...face); }
  const spots = new Float32Array(many * LAYERS * 3), all = new Uint32Array(faces.length * LAYERS), layers = new THREE.BufferGeometry();
  const again = (part: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) => {
    const source = part.array, values = new (source.constructor as Float32ArrayConstructor)(source.length * LAYERS);
    for (let layer = 0; layer < LAYERS; layer++) values.set(source, layer * source.length);
    return new THREE.BufferAttribute(values, part.itemSize, part.normalized);
  };
  for (let layer = 0; layer < LAYERS; layer++) {
    // Hair stands up at its root, lies down towards its tip and hangs a little, as in the studio (coat.ts).
    const up = (layer + 1) / LAYERS, bends = up * up, out = up * 0.72 - bends * 0.22, along = up * 0.28 + bends * 0.62;
    for (let v = 0; v < many; v++) for (let k = 0; k < 3; k++) {
      const grown = coat.getX(v) * (normal.getComponent(v, k) * out + way.getComponent(v, k) * along - (k === 1 ? 0.16 * bends : 0));
      spots[(layer * many + v) * 3 + k] = (position.getComponent(v, k) + grown) * scale;
    }
    for (let i = 0; i < faces.length; i++) all[layer * faces.length + i] = faces[i] + layer * many;
    layers.addGroup(layer * faces.length, faces.length, layer);
  }
  layers.setAttribute("position", new THREE.BufferAttribute(spots, 3));
  for (const [name, part] of Object.entries({ normal, uv, skinIndex, skinWeight })) layers.setAttribute(name, again(part));
  layers.setIndex(new THREE.BufferAttribute(all, 1));
  return layers;
}

function texture(name: string, canvas: HTMLCanvasElement, kind: keyof SkinPictures): THREE.Texture {
  const picture = new THREE.CanvasTexture(canvas);
  picture.name = `T_${name}_${kind}`;
  if (kind === "BaseColor" || kind === "Emissive" || kind === "Hair") picture.colorSpace = THREE.SRGBColorSpace;
  picture.userData.mimeType = kind === "Hair" ? "image/png" : "image/jpeg";
  return picture;
}

/** Whether an object is an animal or a monster that the studio models itself. */
export const isBeast = (object: SceneObject) => madeOf(object) === "creature";

/** One thing that a creature wears: a shape for its bones to move, and its surface. */
interface Worn { name: string; geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[] }

/** Makes creatures ready to leave. Those that are alike share their shape and their pictures. */
export class Leavers {
  private known = new Map<string, Worn[]>();

  /** `side` is how many dots the largest picture has each way, and `level` 0 is the finest body. */
  constructor(private renderer: THREE.WebGLRenderer, private side = 2048, private level: 0 | 1 = 0) {}

  /** One creature. `only` picks some of its clips, and `title` names them. */
  async bring(object: SceneObject, { only, title = (name) => name }: { only?: readonly string[]; title?: (name: string) => string } = {}): Promise<Leaver> {
    const key = creatureKey(resolveAsset(object)), model = await creatureModel(key), coats = coatsOf(key, model), own = `${key} ${object.size[1]}`;
    const { clips, root, bones, speeds } = movesOf(model, coats, object.parts?.foe ?? {}, object, only);
    for (const { base, shells } of coats) { base.dispose(); shells?.dispose(); }
    let worn = this.known.get(own);
    if (!worn) this.known.set(own, worn = this.wear(key, model, object));
    const group = new THREE.Group();
    group.name = object.label;
    group.position.set(...object.position);
    group.rotation.y = object.rotation_y;
    const body = new THREE.Group().add(root);
    body.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(bones);
    group.add(root);
    for (const { name, geometry, material } of worn) {
      const mesh = new THREE.SkinnedMesh(geometry, material);
      mesh.name = name;
      group.add(mesh);
      mesh.bind(skeleton, new THREE.Matrix4());
    }
    // What the numbers of a file can't say by themselves.
    group.userData = {
      facing: "+Z", height_m: +object.size[1].toFixed(3),
      ...Object.fromEntries(Object.entries(speeds).map(([name, speed]) => [`${name.toLowerCase()}_speed_m_per_s`, +speed.toFixed(2)])),
      ...(model.parts.some(({ kind }) => kind === "fur") ? { hair: `${LAYERS} layers around the body, each with its picture cut off at another height` } : {}),
    };
    for (const clip of clips) clip.name = title(clip.name);
    // It stands as in its first clip when the file opens.
    if (clips[0]) { const mixer = new THREE.AnimationMixer(root); mixer.clipAction(clips[0]).play(); mixer.setTime(0); }
    group.updateMatrixWorld(true);
    return { group, clips };
  }

  private wear(key: string, { parts, body: { tall } }: Model, object: SceneObject): Worn[] {
    const { level, renderer } = this, scale = object.size[1] / tall, looks = coatLooks(key, { parts } as Model), word = plainName(object.label), taken = new Map<string, number>(), all: Worn[] = [];
    const areas = parts.map(({ levels }) => areaOf(levels[1])), most = Math.max(...areas);
    parts.forEach(({ kind, levels }, i) => {
      const count = (taken.get(kind) ?? 0) + 1, part = `${SKIN[kind]}${count > 1 ? ` ${count}` : ""}`, name = `${word}_${part.replace(" ", "_")}`;
      taken.set(kind, count);
      // What is smaller needs smaller pictures for dots of the same size.
      const side = Math.max(256, this.side / (areas[i] > most * 0.45 ? 1 : areas[i] > most * 0.12 ? 2 : 4)), flat = unwrap(levels[level], side, 10, eyes(levels[level]));
      const pictures = skinPictures(renderer, flat, kind, side, looks[i], false), finish = texture(name, pictures.ORM, "ORM");
      all.push({ name: part, geometry: plain(flat.geometry, scale), material: new THREE.MeshStandardMaterial({
        name, map: texture(name, pictures.BaseColor, "BaseColor"), normalMap: texture(name, pictures.Normal, "Normal"), roughnessMap: finish, metalnessMap: finish, roughness: 1, metalness: 1,
        ...(pictures.Emissive ? { emissive: new THREE.Color(1, 1, 1), emissiveMap: texture(name, pictures.Emissive, "Emissive"), emissiveIntensity: 4 } : {}),
        ...(kind === "jelly" ? { transparent: true, opacity: 0.8 } : {}),
      }) });
      if (kind !== "fur") return;
      // Its hair stands on the next lighter body, laid out on a picture of its own.
      const under = unwrap(levels[level + 1], side, 10, eyes(levels[level + 1])), hair = texture(name, skinPictures(renderer, under, kind, side, looks[i], true).Hair!, "Hair");
      all.push({ name: "Hair", geometry: hairOf(under.geometry, scale), material: Array.from({ length: LAYERS }, (_, layer) => {
        const up = (layer + 1) / LAYERS, one = new THREE.MeshStandardMaterial({ name: `${word}_Hair_${layer + 1}`, map: hair, alphaTest: up * 0.94, side: THREE.DoubleSide, roughness: 0.62, metalness: 0 });
        one.color.setScalar(Math.min(1, 0.30 + 0.85 * up));
        return one;
      }) });
    });
    return all;
  }

  dispose() {
    for (const { geometry, material } of [...this.known.values()].flat()) {
      geometry.dispose();
      for (const one of [material].flat() as THREE.MeshStandardMaterial[]) { for (const picture of [one.map, one.normalMap, one.roughnessMap, one.emissiveMap]) picture?.dispose(); one.dispose(); }
    }
    this.known.clear();
  }
}

/** An eye gets three times as many dots as the skin around it. */
const eyes = ({ attributes: { eyeAt } }: THREE.BufferGeometry) => (v: number) => (eyeAt.getX(v) || eyeAt.getY(v) || eyeAt.getZ(v) ? 3 : 1);

function areaOf({ index, attributes: { position } }: THREE.BufferGeometry): number {
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let sum = 0;
  for (let i = 0; i < index!.count; i += 3) sum += b.fromBufferAttribute(position, index!.getX(i + 1)).sub(a.fromBufferAttribute(position, index!.getX(i))).cross(c.fromBufferAttribute(position, index!.getX(i + 2)).sub(a)).length() / 2;
  return sum;
}
