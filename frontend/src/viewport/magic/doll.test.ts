import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { FoePart } from "../../engine/parts";
import type { SceneObject } from "../../types";
import { Doll, type Brought } from "./doll";
import { Duel } from "./practice";

const enemy = (more: Partial<SceneObject>, foe: FoePart) =>
  ({ id: "a", name: "Foe", position: [0, 0, 0], size: [1, 1.8, 1], color: "#888888", rotation_y: 0, parts: { foe }, ...more }) as unknown as SceneObject;
const clip = (name: string) => new THREE.AnimationClip(name, 1, [new THREE.NumberKeyframeTrack("leg.rotation[x]", [0, 1], [0, 1])]);
function body(clips: THREE.AnimationClip[] = []): Brought {
  const group = new THREE.Group(), leg = new THREE.Mesh(new THREE.BoxGeometry(1, 1.8, 1));
  leg.name = "leg";
  group.add(leg);
  return { group, clips };
}

describe("an enemy on the practice ground whose body wasn't made for fighting", () => {
  it("hops as one piece where the fight has it", () => {
    const duel = new Duel(enemy({ kind: "prop", prop_kind: "chest" }, {})), [{ live, foe }] = duel.fight.foes, doll = new Doll(body(), live, foe);
    let high = 0;
    for (let t = 0; t < 8; t += 1 / 60) {
      duel.step(1 / 60);
      doll.update(1 / 60);
      high = Math.max(high, doll.position.y);
      expect(Math.hypot(doll.position.x - foe.x, doll.position.z - foe.z)).toBeLessThan(0.9);
    }
    expect(high).toBeGreaterThan(0.1);
    expect(high).toBeLessThan(1.5);
  });

  it("walks with the clips of a person, and stands while it strikes", () => {
    const duel = new Duel(enemy({ kind: "person" }, { speed: 1.5 })), [{ live, foe }] = duel.fight.foes, doll = new Doll(body(["Stand", "Walk", "Run"].map(clip)), live, foe);
    const weights = () => [...(doll as unknown as { clips: Map<string, THREE.AnimationAction> }).clips].map(([name, action]) => [name, action.isRunning() ? action.getEffectiveWeight() : 0] as const);
    const seen = new Set<string>();
    for (let t = 0; t < 10; t += 1 / 60) {
      duel.step(1 / 60);
      doll.update(1 / 60);
      seen.add(weights().sort((a, b) => b[1] - a[1])[0][0]);
      expect(doll.position.y).toBeCloseTo(foe.y);
      expect(doll.rotation.y).toBeCloseTo(foe.turn);
    }
    expect([...seen].sort()).toEqual(["Stand", "Walk"]);
    const model = doll.children[0];
    doll.dispose();
    expect(model.parent).toBeNull();
  });
});
