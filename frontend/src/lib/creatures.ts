import type { SceneObject } from "../types";
import { CAN, KINDS, kindOf, lookOf, type CreatureLook } from "../viewport/creatures/kinds";
import type { EditCommand } from "./edits";

/** What somebody can choose about a creature, beside its size and how it fights. */
export interface CreatureShape {
  look: Omit<CreatureLook, "horn_color" | "wing_color"> & { horn_color: string | null; wing_color: string | null };
  /** Its back, its belly, its marks and its eyes. */
  color: string; belly: string; marks: string; iris: string;
}

export const isCreature = (object: Pick<SceneObject, "asset">) => object.asset?.archetype === "creature";

export function creatureOf(object: SceneObject): CreatureShape {
  const { materials } = object.asset!;
  return { look: lookOf(object.asset!), color: materials.body, belly: materials.trim, marks: materials.glass, iris: materials.glow };
}

/** What differs from how it is saved. A kind's own things aren't saved with it, so that they stay its kind's. */
function chosen(object: SceneObject, { look }: CreatureShape): Partial<CreatureLook> {
  const saved = lookOf(object.asset!);
  return Object.fromEntries(Object.entries(look).filter(([name, value]) => value !== null && value !== saved[name as keyof CreatureLook]));
}

/** The creature as it will be, to show it before it is saved. */
export function creatureAs(object: SceneObject, shape: CreatureShape): SceneObject {
  const asset = object.asset!;
  return { ...object, color: shape.color, asset: { ...asset, params: { ...asset.params, ...chosen(object, shape) } as typeof asset.params, materials: { ...asset.materials, body: shape.color, trim: shape.belly, glass: shape.marks, glow: shape.iris } } };
}

export function creatureEdit(object: SceneObject, shape: CreatureShape): EditCommand {
  const { body, trim, glass, glow } = object.asset!.materials, creature: Record<string, unknown> = chosen(object, shape);
  // Another color for its back changes the others with it where nobody set them, so what is shown here is sent along.
  if (shape.color !== body || shape.belly !== trim) creature.belly = shape.belly;
  if (shape.color !== body || shape.marks !== glass) creature.marks = shape.marks;
  if (shape.iris !== glow) creature.iris = shape.iris;
  return { type: "update_object", object_id: object.id, ...(shape.color !== body ? { color: shape.color } : {}), ...(Object.keys(creature).length ? { creature } : {}) };
}

const titled = (name: string) => name[0].toUpperCase() + name.slice(1).replace(/_/g, " ");
/** Every kind by its name, in the order of the alphabet. */
export const KIND_NAMES = Object.keys(KINDS).map((value) => ({ value, label: titled(value) })).sort((a, b) => a.label.localeCompare(b.label));

/** Whether a body of this kind can have that. */
export const canHave = (kind: string, what: keyof CreatureLook) => CAN[kindOf(kind).form].includes(what);
