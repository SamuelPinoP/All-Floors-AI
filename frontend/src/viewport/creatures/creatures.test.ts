import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { Foe } from "../../engine/foes";
import type { SceneObject } from "../../types";
import { finished, type Model } from "./build";
import { Creature } from "./creature";
import { coatsOf, standing } from "./den";
import { CAN, KINDS, lookOf, planned } from "./kinds";
import { creatureKey, recipeOf, sculpt, type CreatureRecipe } from "./recipe";

const TONES = { body: "#9c9184", trim: "#d6cbb8", glass: "#3d342c", glow: "#c99a35" };
const recipe = (kind: string, more: Record<string, unknown> = {}) => ({ params: { kind, ...more }, materials: TONES }) as unknown as CreatureRecipe;

describe("every kind of creature", () => {
  it.each(Object.keys(KINDS))("%s has a body with its feet on the ground and eyes in its head", (kind) => {
    const { body } = planned(recipe(kind)), names = new Set(body.joints.map(({ name }) => name));
    expect(body.tall).toBeGreaterThan(0.3);
    expect(body.lumps.length).toBeGreaterThan(0);
    for (const { a, b } of body.lumps) for (const value of [...a, ...b]) expect(Number.isFinite(value)).toBe(true);
    // Everything hangs on a bone that is there, and every bone on one before it.
    body.joints.forEach(({ name, parent }, i) => { if (parent) expect(body.joints.slice(0, i).some((one) => one.name === parent), `${name} on ${parent}`).toBe(true); });
    for (const { bone } of body.lumps) expect(names.has(bone) || names.has(`${bone}L`), bone).toBe(true);
    const [low, high] = body.head;
    for (let i = 0; i < 3; i++) expect(high[i]).toBeGreaterThan(low[i]);
  });

  it("takes what was chosen, and shrugs at what it doesn't know", () => {
    expect(lookOf(recipe("wolf", { horns: "ram", bulk: 9, coat: "wool", tail: 0 }))).toMatchObject({ horns: "ram", bulk: 2.5, coat: "fur", tail: 0 });
    expect(lookOf(recipe("nobody")).kind).toBe("wolf");
    expect(lookOf(recipe("orc", { horn_color: "#102030", metal: "red" }))).toMatchObject({ horn_color: "#102030", wing_color: null, metal: "#8f9297" });
    for (const fields of Object.values(CAN)) expect(new Set(fields).size).toBe(fields.length);
  });

  it("is the same one for the same words, whatever its seed is", () => {
    const one = creatureKey(recipe("bear", { seed: 1, detail_version: 3, horns: "short", bulk: 1.2 })), other = creatureKey(recipe("bear", { bulk: 1.2, horns: "short", seed: 9 }));
    expect(one).toBe(other);
    expect(creatureKey(recipe("bear"))).not.toBe(one);
    expect(recipeOf(one)).toEqual(recipe("bear", { bulk: 1.2, horns: "short" }));
  });

  it("grows horns, wings and a longer tail where somebody asks", () => {
    const plain = planned(recipe("wolf")).body, dressed = planned(recipe("wolf", { horns: "curved", wings: "skin", tail: 1.8 })).body;
    expect(plain.wings).toBe(false);
    expect(dressed.wings).toBe(true);
    expect(dressed.hard.length + dressed.sails.length).toBeGreaterThan(plain.hard.length + plain.sails.length);
  });
});

describe("a creature that is modelled", () => {
  const key = creatureKey(recipe("slime", {})), foe = () => new Foe({ attacks: [{ how: "strike" }] }, { id: "s", kind: "prop", prop_kind: "creature", label: "Slime", position: [0, 0, 0], size: [1.5, 1.2, 1.5], rotation_y: 0 } as unknown as SceneObject);
  let model: Model;
  beforeAll(() => { model = finished(sculpt(key)); }, 30_000);

  it("gets lighter the further away it is, and stands on the ground", () => {
    for (const { levels } of model.parts) {
      const triangles = levels.map((level) => level.index!.count / 3);
      expect(triangles).toHaveLength(3);
      expect(triangles[0]).toBeGreaterThan(triangles[1]);
      expect(triangles[1]).toBeGreaterThan(triangles[2]);
    }
    model.parts[0].levels[0].computeBoundingBox();
    expect(model.parts[0].levels[0].boundingBox!.min.y).toBeGreaterThan(-0.2);
  });

  it("moves, strikes and goes down without losing a number", () => {
    const own = foe(), one = new Creature(model, coatsOf(key, model), own), eye = new THREE.Vector3(0, 1, 5);
    const sound = () => one.all.forEach((each) => each.traverse((part) => { for (const value of part.matrix.elements) expect(Number.isFinite(value)).toBe(true); }));
    for (const [doing, pace] of [["rest", 0], ["walk", 1.6], ["strike", 0], ["beaten", 0]] as const) {
      own.begin(doing);
      own.pace = pace;
      for (let t = 0; t < 2; t += 0.1) { own.since = t; one.update(0.1, eye, () => 0, 0); }
      sound();
    }
    one.dispose();
  });

  it("stands still in a world that isn't played, a metre tall", async () => {
    const still = await standing(key), box = new THREE.Box3().setFromBufferAttribute(still.levels[0].getAttribute("position") as THREE.BufferAttribute);
    expect(box.max.y).toBeGreaterThan(0.8);
    expect(box.max.y).toBeLessThan(1.5);
    expect(still.levels[0].getAttribute("color").count).toBe(still.levels[0].getAttribute("position").count);
  }, 30_000);
});
