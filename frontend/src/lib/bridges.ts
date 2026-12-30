import type { SceneObject } from "../types";
import type { EditCommand } from "./edits";
import { DECK, KINDS, planBridge, RAIL, type BridgeKind } from "../viewport/pieces/bridges";

/** What somebody can choose about a bridge. `rise` is how far its middle is over its ends, or hangs below them. */
export interface BridgeShape { material: BridgeKind; long: number; wide: number; rise: number; color: string }

export function bridgeShapeOf(object: SceneObject): BridgeShape {
  const { material, w, d, rise } = planBridge(object.size, object.asset?.params ?? {});
  return { material, long: w, wide: d, rise: Math.abs(rise), color: object.color };
}

const fallOf = (object: SceneObject) => (typeof object.asset?.params?.fall === "number" ? object.asset.params.fall : 0);
const round = (value: number) => Number(value.toFixed(2));
const sizeOf = (object: SceneObject, { long, wide, rise }: BridgeShape): SceneObject["size"] => [round(long), round(DECK + RAIL + rise + Math.abs(fallOf(object))), round(wide)];

/** The same bridge made of something else, in the colour that goes with it when nobody painted it. */
export const bridgeOf = (shape: BridgeShape, material: BridgeKind): BridgeShape =>
  ({ ...shape, material, color: shape.color.toLowerCase() === KINDS[shape.material].color ? KINDS[material].color : shape.color });

/** The bridge as it will be, to show it before it is saved. */
export function bridgeAs(object: SceneObject, shape: BridgeShape): SceneObject {
  const { asset } = object;
  return { ...object, size: sizeOf(object, shape), color: shape.color,
    asset: asset && { ...asset, params: { ...asset.params, material: shape.material }, materials: { ...asset.materials, body: shape.color } } };
}

export const bridgeEdit = (object: SceneObject, shape: BridgeShape): EditCommand =>
  ({ type: "update_object", object_id: object.id, size: sizeOf(object, shape), color: shape.color, bridge: { material: shape.material } });
