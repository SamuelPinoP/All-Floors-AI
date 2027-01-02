import { expect, it } from "vitest";
import type { SceneObject } from "../types";
import { canHave, creatureAs, creatureEdit, creatureOf, KIND_NAMES } from "./creatures";

const wolf = {
  id: "w", kind: "prop", prop_kind: "creature", label: "Wolf", position: [0, 0, 0], size: [0.45, 0.95, 1.6], rotation_y: 0, color: "#9c9184", accent: "#c99a35", emissive: 0.1,
  asset: { archetype: "creature", group: "prop", params: { kind: "wolf", seed: 4, horns: "short" }, materials: { body: "#9c9184", trim: "#d6cbb8", glass: "#3d342c", glow: "#c99a35" } },
} as unknown as SceneObject;

it("sends only what was changed about a creature", () => {
  const shape = creatureOf(wolf);
  expect(creatureEdit(wolf, shape)).toEqual({ type: "update_object", object_id: "w" });
  expect(creatureEdit(wolf, { ...shape, look: { ...shape.look, horns: "ram", bulk: 1.3 } })).toEqual({ type: "update_object", object_id: "w", creature: { horns: "ram", bulk: 1.3 } });
  // Its belly and its marks stay as they are shown, where another color alone would change them too.
  expect(creatureEdit(wolf, { ...shape, color: "#111111" })).toEqual({ type: "update_object", object_id: "w", color: "#111111", creature: { belly: "#d6cbb8", marks: "#3d342c" } });
});

it("shows a creature as it will be saved", () => {
  const shape = creatureOf(wolf), next = creatureAs(wolf, { ...shape, iris: "#ff0000", look: { ...shape.look, wings: "skin" } });
  expect(next.asset!.params).toEqual({ kind: "wolf", seed: 4, horns: "short", wings: "skin" });
  expect(next.asset!.materials).toMatchObject({ body: "#9c9184", glow: "#ff0000" });
});

it("offers every kind by name, and only parts that its body can have", () => {
  expect(KIND_NAMES.length).toBe(50);
  expect(KIND_NAMES).toContainEqual({ value: "sea_serpent", label: "Sea serpent" });
  expect([canHave("orc", "weapon"), canHave("wolf", "weapon"), canHave("wolf", "wings"), canHave("slime", "horns")]).toEqual([true, false, true, false]);
});
