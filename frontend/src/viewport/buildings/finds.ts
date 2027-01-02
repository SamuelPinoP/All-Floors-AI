import type { SceneObject } from "../../types";
import { planOf } from "./plan";
import { insideOf } from "./rooms";
import { SURPRISES } from "./surprises";

/** What waits in a building's front room, as an object that can be used in Play. It is drawn with the furniture. */
export function findObjects(building: SceneObject): SceneObject[] {
  if (building.kind !== "building") return [];
  const { surprise, spooky, seed } = planOf(building), inside = surprise && insideOf(building), piece = inside && inside.rooms[0].pieces.find(({ kind }) => kind === surprise);
  if (!surprise || !inside || !piece) return [];
  const { offer, noise, says } = SURPRISES[surprise], lines = says[spooky ? "spooky" : "plain"], { position: [x, y, z], rotation_y } = building, cos = Math.cos(rotation_y), sin = Math.sin(rotation_y);
  return [{
    id: `${building.id}/find`, label: offer, kind: "prop", category: "find", color: building.color, accent: building.accent, emissive: 0, rotation_y: rotation_y + piece.turn * Math.PI / 2,
    position: [x + cos * piece.x + sin * piece.z, y + inside.floor, z - sin * piece.x + cos * piece.z], size: [piece.w, piece.h, piece.d],
    parts: { rules: [{ when: "use", within: 1.4, do: [{ act: "say", text: lines[seed % lines.length] }, { act: "play", sound: noise }] }] },
  }];
}
