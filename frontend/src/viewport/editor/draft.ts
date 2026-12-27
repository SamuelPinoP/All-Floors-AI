import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { openGlb, type Glb } from "../models/glbFile";
import { compact } from "./clay";

export type Vec3 = [number, number, number];

/** How a surface looks, next to the pictures it wears. */
export interface Look { color: string; roughness: number; metalness: number; glow: string; opacity: number }

export interface Surface {
  name: string;
  material: THREE.MeshStandardMaterial;
  /** Its number in the model's file, whose pictures it keeps wearing. Null for one that was made here. */
  from: number | null;
  /** What was changed about it. Null while it is as the file has it. */
  look: Look | null;
  /** The same one before anything was changed about it. */
  first?: Surface;
}

/** The share of a part that wears one surface. */
export interface Skin {
  geometry: THREE.BufferGeometry;
  /** Where the file keeps this shape, as long as nobody changed it. */
  from: [mesh: number, primitive: number] | null;
  surface: Surface;
}

export interface Part { /** Somebody chose the point it turns around, which is its origin. */ pinned?: true; id: string; name: string; /** What its file calls it, which scripts in games may look for. Gone once somebody gives it another name. */ file?: string; position: Vec3; turn: [number, number, number, number]; scale: Vec3; skins: Skin[] }

/** A model as it is being edited: its parts, each on its own. Nothing in it ever changes in place, so an older one is a step to go back to. */
export type Draft = readonly Part[];

let made = 0;
const newId = () => `part_${++made}`;

export const placeOf = ({ position, turn, scale }: Pick<Part, "position" | "turn" | "scale">) =>
  new THREE.Matrix4().compose(new THREE.Vector3(...position), new THREE.Quaternion(...turn), new THREE.Vector3(...scale));

export function poseFrom(place: THREE.Matrix4): Pick<Part, "position" | "turn" | "scale"> {
  const position = new THREE.Vector3(), turn = new THREE.Quaternion(), scale = new THREE.Vector3();
  place.decompose(position, turn, scale);
  return { position: position.toArray(), turn: turn.toArray() as Part["turn"], scale: scale.toArray() };
}

/** Opens a model's file as parts. What a file holds in levels or to collide with has been left out before. */
export async function openDraft(file: ArrayBuffer): Promise<{ draft: Draft; source: Glb }> {
  const { scene, parser } = await new GLTFLoader().parseAsync(file, ""), parts = new Map<THREE.Object3D, Part>(), surfaces = new Map<number | THREE.Material, Surface>();
  const known = (thing: THREE.Object3D | THREE.Material) => parser.associations.get(thing as THREE.Object3D) as { nodes?: number; meshes?: number; primitives?: number; materials?: number } | undefined;
  scene.updateMatrixWorld(true);
  scene.traverse((item) => {
    if (!(item instanceof THREE.Mesh) || !item.geometry.getAttribute("position")?.count) return;
    if (item instanceof THREE.SkinnedMesh) throw new Error("This model moves with a skeleton, so its parts can't be changed here.");
    let owner: THREE.Object3D = item;
    while (known(owner)?.nodes === undefined && owner.parent) owner = owner.parent;
    const material = item.material as THREE.MeshStandardMaterial, number = known(material)?.materials ?? null, { meshes = null, primitives = 0 } = known(item) ?? {};
    let surface = surfaces.get(number ?? material);
    if (!surface) surfaces.set(number ?? material, surface = { name: material.name || "Surface", material, from: number, look: null });
    // The loader numbers names that come twice. The file knows them as they are.
    const called = (parser.json as Glb["json"]).nodes?.[known(owner)?.nodes ?? -1]?.name ?? owner.name;
    const part = parts.get(owner) ?? { id: newId(), name: called.replace(/^SM_|_LOD0$/g, "").replaceAll("_", " ").replace(/([a-z])([A-Z])/g, (_, a: string, b: string) => `${a} ${b.toLowerCase()}`).trim() || "Part", file: called || undefined, ...poseFrom(owner.matrixWorld), ...(owner.userData.turns_here === true ? { pinned: true as const } : {}), skins: [] };
    // A surface with colours at its corners is drawn by a material of its own.
    part.skins.push({ geometry: item.geometry, from: meshes === null ? null : [meshes, primitives], surface: surface.material === material ? surface : { ...surface, material } });
    parts.set(owner, part);
  });
  if (!parts.size) throw new Error("There is nothing in this model to edit.");
  return { draft: [...parts.values()], source: openGlb(file) };
}

export const lookOf = ({ material }: Surface): Look => ({
  color: `#${material.color.getHexString()}`, roughness: material.roughness, metalness: material.metalness,
  glow: `#${material.emissive.clone().multiplyScalar(Math.min(1, material.emissiveIntensity)).getHexString()}`, opacity: material.opacity,
});

/** The same surface with another look. */
export function dressed(surface: Surface, change: Partial<Look>): Surface {
  const look = { ...lookOf(surface), ...change }, material = surface.material.clone();
  material.color.set(look.color);
  material.roughness = look.roughness;
  material.metalness = look.metalness;
  if (change.glow !== undefined) { material.emissive.set(look.glow); material.emissiveIntensity = 1; }
  material.opacity = look.opacity;
  material.transparent = surface.material.transparent || look.opacity < 1;
  return { ...surface, material, look, first: surface.first ?? surface };
}

const change = (draft: Draft, id: string, by: (part: Part) => Part): Draft => draft.map((part) => (part.id === id ? by(part) : part));

export const renamed = (draft: Draft, id: string, name: string) => change(draft, id, (part) => ({ ...part, name, file: undefined }));
export const posed = (draft: Draft, id: string, pose: Partial<Pick<Part, "position" | "turn" | "scale">>) => change(draft, id, (part) => ({ ...part, ...pose }));
export const reshaped = (draft: Draft, id: string, shapes: THREE.BufferGeometry[]) =>
  change(draft, id, (part) => ({ ...part, skins: part.skins.map((skin, i) => ({ ...skin, geometry: shapes[i], from: null })) }));

/** Gives one surface of a part another look: on that part alone, or on every part that wears it. */
export function painted(draft: Draft, id: string, skin: number, look: Partial<Look>, everywhere: boolean): Draft {
  const before = draft.find((part) => part.id === id)?.skins[skin]?.surface;
  if (!before) return draft;
  const same = (one: Surface) => one === before || (one.from !== null && one.from === before.from && one.look === before.look), next = new Map<THREE.Material, Surface>();
  const paint = (one: Surface) => { if (!next.has(one.material)) next.set(one.material, dressed(one, look)); return next.get(one.material)!; };
  return draft.map((part) => (part.id === id || everywhere) && part.skins.some(({ surface }) => same(surface))
    ? { ...part, skins: part.skins.map((one, i) => ((everywhere || i === skin) && same(one.surface) ? { ...one, surface: paint(one.surface) } : one)) } : part);
}

/** Gives a surface of one part the look back that it came with. */
export const unpainted = (draft: Draft, id: string, skin: number) =>
  change(draft, id, (part) => ({ ...part, skins: part.skins.map((one, i) => (i === skin ? { ...one, surface: one.surface.first ?? one.surface } : one)) }));

export const without = (draft: Draft, id: string): Draft => draft.filter((part) => part.id !== id);

/** The box around some parts, where they stand. */
export function boxOf(parts: readonly Part[]): THREE.Box3 {
  const box = new THREE.Box3(), one = new THREE.Box3();
  for (const part of parts) for (const { geometry } of part.skins) {
    geometry.computeBoundingBox();
    box.union(one.copy(geometry.boundingBox!).applyMatrix4(placeOf(part)));
  }
  return box;
}

/** Where a part turns and grows from: its own origin, such as a door's hinge, or its middle when its origin is somewhere else. */
export function pivotOf(part: Part): THREE.Vector3 {
  const origin = new THREE.Vector3(...part.position);
  if (part.pinned) return origin;
  const box = boxOf([part]), room = box.getSize(new THREE.Vector3()).length() * 0.06;
  return box.clone().expandByScalar(room).containsPoint(origin) ? origin : box.getCenter(new THREE.Vector3());
}

/** Sides of a part, as it was made: it looks along its own +Z, and its left is at +X. */
export const SPOTS = { middle: [0.5, 0.5, 0.5], top: [0.5, 1, 0.5], bottom: [0.5, 0, 0.5], left: [1, 0.5, 0.5], right: [0, 0.5, 0.5], front: [0.5, 0.5, 1], back: [0.5, 0.5, 0] } as const;
export type Spot = keyof typeof SPOTS;

/** Where one of its sides is, in the model. */
export function spotOf(part: Part, spot: Spot): THREE.Vector3 {
  const { min, max } = boxOf([{ ...part, position: [0, 0, 0], turn: [0, 0, 0, 1], scale: [1, 1, 1] }]), [x, y, z] = SPOTS[spot];
  return new THREE.Vector3(min.x + (max.x - min.x) * x, min.y + (max.y - min.y) * y, min.z + (max.z - min.z) * z).applyMatrix4(placeOf(part));
}

/** Lets a part turn around another point of the model. It stays where it is: its shape moves in its own measures as far as its origin goes. */
export function turningAt(draft: Draft, id: string, point: THREE.Vector3): Draft {
  return change(draft, id, (part) => {
    const by = point.clone().applyMatrix4(placeOf(part).invert());
    if (by.lengthSq() < 1e-12) return part.pinned ? part : { ...part, pinned: true };
    return { ...part, pinned: true, position: point.toArray(), skins: part.skins.map((skin) => ({ ...skin, geometry: skin.geometry.clone().translate(-by.x, -by.y, -by.z), from: null })) };
  });
}

function freeName(draft: Draft, name: string): string {
  const base = name.replace(/ \d+$/, ""), used = new Set(draft.map((part) => part.name));
  for (let i = 2; ; i++) if (!used.has(`${base} ${i}`)) return `${base} ${i}`;
}

/** Another one of a part, a little to the side. */
export function copied(draft: Draft, id: string): { draft: Draft; id: string } {
  const part = draft.find((one) => one.id === id)!, wide = boxOf([part]).getSize(new THREE.Vector3()).x, next = { ...part, id: newId(), name: freeName(draft, part.name), file: undefined, position: [part.position[0] + wide * 1.1, part.position[1], part.position[2]] as Vec3 };
  return { draft: [...draft, next], id: next.id };
}

/** The same part on the other side of the model, as in a mirror. */
export function mirrored(draft: Draft, id: string): { draft: Draft; id: string } {
  const part = draft.find((one) => one.id === id)!, middle = boxOf(draft).getCenter(new THREE.Vector3()).x, flip = new THREE.Matrix4().makeScale(-1, 1, 1), place = placeOf(part);
  // Its place is mirrored without turning it inside out, and its shape is mirrored to match.
  const there = flip.clone().multiply(place).multiply(flip);
  there.elements[12] += 2 * middle;
  const skins = part.skins.map((skin) => {
    const geometry = skin.geometry.clone().applyMatrix4(flip), index = geometry.index ?? new THREE.BufferAttribute(Uint32Array.from({ length: geometry.getAttribute("position").count }, (_, i) => i), 1), corners = Array.from(index.array);
    for (let i = 0; i + 2 < corners.length; i += 3) [corners[i + 1], corners[i + 2]] = [corners[i + 2], corners[i + 1]];
    geometry.setIndex(corners);
    return { ...skin, geometry, from: null };
  });
  const next = { ...part, id: newId(), name: freeName(draft, part.name), file: undefined, ...poseFrom(there), skins };
  return { draft: [...draft, next], id: next.id };
}

export type ShapeKind = "box" | "ball" | "cylinder" | "cone" | "ring" | "plate";
export const SHAPES: ReadonlyArray<{ kind: ShapeKind; label: string }> = [
  { kind: "box", label: "Box" }, { kind: "ball", label: "Ball" }, { kind: "cylinder", label: "Cylinder" }, { kind: "cone", label: "Cone" }, { kind: "ring", label: "Ring" }, { kind: "plate", label: "Plate" },
];
const MAKERS: Record<ShapeKind, () => THREE.BufferGeometry> = {
  // Fine enough to bend and sculpt.
  box: () => new THREE.BoxGeometry(1, 1, 1, 12, 12, 12), ball: () => new THREE.SphereGeometry(0.5, 48, 32), cylinder: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 48, 16),
  cone: () => new THREE.CylinderGeometry(0.02, 0.5, 1, 48, 16), ring: () => new THREE.TorusGeometry(0.4, 0.1, 24, 64).rotateX(Math.PI / 2), plate: () => new THREE.BoxGeometry(1, 0.06, 1, 24, 1, 24),
};

/** A new shape on top of the model, about a quarter of its size. */
export function added(draft: Draft, kind: ShapeKind): { draft: Draft; id: string } {
  const box = boxOf(draft), size = Math.max(0.05, box.getSize(new THREE.Vector3()).length() * 0.16), middle = box.getCenter(new THREE.Vector3()), name = SHAPES.find((shape) => shape.kind === kind)!.label;
  const surface: Surface = { name: `${name} surface`, material: new THREE.MeshStandardMaterial({ name: `${name} surface`, color: "#b9bfc7", roughness: 0.6, metalness: 0 }), from: null, look: null };
  const next: Part = {
    id: newId(), name: draft.some((part) => part.name === name) ? freeName(draft, name) : name, position: [middle.x, box.max.y + size * (kind === "ring" || kind === "plate" ? 0.1 : 0.5), middle.z],
    turn: [0, 0, 0, 1], scale: [size, size, size], skins: [{ geometry: MAKERS[kind](), from: null, surface }],
  };
  return { draft: [...draft, next], id: next.id };
}

/** Each step of an edit, to go back and forth between. */
export interface Steps { all: Draft[]; at: number }
export const stepsFrom = (draft: Draft): Steps => ({ all: [draft], at: 0 });
export const stepOn = ({ all, at }: Steps, draft: Draft): Steps => (draft === all[at] ? { all, at } : { all: [...all.slice(Math.max(0, at - 98), at + 1), draft], at: Math.min(at, 98) + 1 });
export const stepBy = ({ all, at }: Steps, by: number): Steps => ({ all, at: THREE.MathUtils.clamp(at + by, 0, all.length - 1) });

/** Which triangles of a part are meant, for each of its surfaces. */
export type Marks = ReadonlyArray<ReadonlySet<number>>;

/** Makes the marked triangles of a part a part of their own. All of it or none of it changes nothing. */
export function cut(draft: Draft, id: string, marks: Marks, name?: string): { draft: Draft; id: string } | null {
  const part = draft.find((one) => one.id === id);
  if (!part) return null;
  const share = (marked: boolean) => part.skins.flatMap((skin, k) => {
    const { geometry } = skin, index = geometry.index, count = (index?.count ?? geometry.getAttribute("position").count) / 3, corners: number[] = [];
    // A surface that is untouched stays as its file has it.
    if (!marked && !marks[k]?.size) return [skin];
    for (let face = 0; face < count; face++) if (Boolean(marks[k]?.has(face)) === marked) for (let c = 0; c < 3; c++) corners.push(index ? index.getX(face * 3 + c) : face * 3 + c);
    return corners.length ? [{ ...skin, geometry: compact(geometry, corners), from: null }] : [];
  });
  const [out, rest] = [share(true), share(false)];
  if (!out.length || !rest.length) return null;
  const next: Part = { ...part, id: newId(), name: name ?? freeName(draft, part.name), file: undefined, pinned: undefined, skins: out };
  return { draft: [...draft.map((one) => (one.id === id ? { ...part, skins: rest } : one)), next], id: next.id };
}

/** The top of something with sides, such as the roof of a car: what lies flat above everything else, in one piece. */
export function topOf(part: Part): Marks | null {
  const box = boxOf([part]), from = box.min.y + (box.max.y - box.min.y) * 0.72, place = placeOf(part), turned = new THREE.Matrix3().getNormalMatrix(place), [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const { geometry } = part.skins[0], at = geometry.getAttribute("position"), index = geometry.index, count = (index?.count ?? at.count) / 3, open = new Map<string, number[]>(), flat = new Set<number>(), keys: string[][] = [];
  for (let face = 0; face < count; face++) {
    const corners = [a, b, c].map((to, k) => to.fromBufferAttribute(at, index ? index.getX(face * 3 + k) : face * 3 + k));
    const key = corners.map((corner) => corner.toArray().map((value) => value.toFixed(4)).join());
    const middle = a.clone().add(b).add(c).divideScalar(3).applyMatrix4(place), way = b.clone().sub(a).cross(c.clone().sub(a)).applyMatrix3(turned).normalize();
    if (middle.y < from || way.y < 0.45) continue;
    flat.add(face); keys[face] = key;
    for (const one of key) { const list = open.get(one); if (list) list.push(face); else open.set(one, [face]); }
  }
  // Only the largest stretch that hangs together, so no rail or aerial comes along.
  let best = new Set<number>();
  const left = new Set(flat);
  for (const start of flat) if (left.delete(start)) {
    const piece = new Set([start]), waiting = [start];
    while (waiting.length) for (const one of keys[waiting.pop()!]) for (const next of open.get(one)!) if (left.delete(next)) { piece.add(next); waiting.push(next); }
    if (piece.size > best.size) best = piece;
  }
  return best.size > 3 ? part.skins.map((_, i) => (i ? new Set<number>() : best)) : null;
}

/** A part made of pieces that don't touch, each as a part of its own. The largest keeps the name. */
export function split(draft: Draft, id: string, pieces: THREE.BufferGeometry[][]): Draft {
  const part = draft.find((one) => one.id === id);
  if (!part || pieces.length < 2) return draft;
  const parts = pieces.map((shapes, i): Part => ({
    ...part, id: i ? newId() : part.id, name: i ? `${part.name} ${i + 1}` : part.name, file: i ? undefined : part.file, pinned: i ? undefined : part.pinned,
    skins: part.skins.flatMap((skin, k) => (shapes[k].index!.count ? [{ ...skin, geometry: shapes[k], from: null }] : [])),
  }));
  return draft.flatMap((one) => (one.id === id ? parts : [one]));
}
