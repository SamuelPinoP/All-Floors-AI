import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { PLAIN_LOOK, type Spell } from "../../engine/spells";
import { GOES, objectOf, SHOWN, type Thing } from "../../engine/things";
import type { Brought } from "./doll";
import { Earth } from "./earth";
import type { Stage } from "./magic";
import { Models } from "./models";
import { Round } from "./practice";
import { Things } from "./things";

const CAR: Thing = { label: "Red car", body: { kind: "prop", prop_kind: "car", color: "#aa2211", accent: "#222222" }, size: [2, 1.5, 4.8], goes: "throw", shown: "itself" };
const spell = (thing: Partial<Thing>): Spell => ({ id: "s", name: "Car", key: "q", element: "thing", way: "throw", aim: "enemy", count: 1, damage: 50, reach: 45, cooldown: 5, look: PLAIN_LOOK, thing: { ...CAR, ...thing } }) as Spell;

/** A car of two parts, standing on the ground, as it comes out of the studio's model files. */
function car(): Brought & { paint: THREE.MeshStandardMaterial } {
  const group = new THREE.Group(), paint = new THREE.MeshStandardMaterial({ name: "paint" }), body = new THREE.Mesh(new THREE.BoxGeometry(2, 1.2, 4.8), paint), wheel = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.6, 0.6), new THREE.MeshStandardMaterial());
  body.position.y = 0.9;
  wheel.name = "Wheel_1"; wheel.position.set(1, 0.3, 1.5);
  group.add(body, wheel);
  return { group, clips: [], paint };
}

function stage(): Stage {
  const value = <T>(of: T) => ({ value: of }), many = () => [new THREE.Vector3(), new THREE.Vector3()], colours = () => [new THREE.Color(), new THREE.Color()];
  const around = { picture: value(null), depth: value(null), screen: value(new THREE.Vector2(1, 1)), unproject: value(new THREE.Matrix4()), sunWay: value(new THREE.Vector3(0, 1, 0)), sunLight: value(new THREE.Color(3, 3, 3)), skyLight: value(new THREE.Color(1, 1, 1)), sky: value(null), skyPower: value(1), glowAt: value(many()), glowLight: value(colours()), flash: value(new THREE.Color()), time: value(0) };
  return {
    group: new THREE.Group(), around, pictured: false, share: 0.3, motes: { put: vi.fn(), all: [] }, trails: { start: vi.fn() }, marks: null, lights: { set: vi.fn(), flash: vi.fn() },
    bodies: { boneAt: () => null }, height: () => 0, wear: () => ({ size: 1 }), dye: {}, shake: vi.fn(),
  } as unknown as Stage;
}

/** Plays one cast of a spell at the enemy of the practice ground, and looks at it in each frame. */
async function play(one: Spell, seconds: number, see: (things: Things, at: number) => void, models: Pick<Models, "get"> | null = { get: async () => car() }) {
  const round = new Round(one), on = stage(), things = new Things(on, new Earth(on), models as Models);
  for (let time = 0; time < seconds; time += 1 / 30) {
    round.step(1 / 30);
    for (const event of round.fight.happened) things.happen(event, "cast" in event ? event.cast : null);
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    things.update(1 / 30, round.fight.casts, new THREE.Vector3(0, 2, 5));
    on.around.time.value += 1 / 30;
    see(things, time);
  }
  return { things, on };
}

/** What is there at one moment: where it is, and how much of it. */
interface Seen { root: THREE.Group; worn: { thingThere: { value: number } }; wheels: { part: THREE.Object3D }[] }
const there = (things: Things) => [...(things as unknown as { items: Map<unknown, Seen> }).items.values()];

describe("a model that a spell sends", () => {
  it.each(GOES.flatMap((goes) => SHOWN.map((shown) => [goes, shown] as const)))("is there when it comes as %s and is %s, and goes again", async (goes, shown) => {
    const seen = new Set<THREE.Group>();
    let most = 0, last: Seen[] = [];
    await play(spell({ goes, shown }), 9, (things) => {
      for (const { root, worn } of there(things)) {
        expect(root.position.toArray().concat(root.quaternion.toArray()).every(Number.isFinite)).toBe(true);
        most = Math.max(most, worn.thingThere.value);
        seen.add(root);
      }
      last = there(things);
    });
    expect(most).toBe(1);
    // It was cast again and again. What was sent before is gone, and out of the picture.
    expect(seen.size).toBeGreaterThan(1);
    expect(last.length).toBeLessThan(seen.size);
    for (const root of seen) expect(Boolean(root.parent)).toBe(last.some((one) => one.root === root));
  });

  it("drives on its wheels, over the ground", async () => {
    let turned = 0, lowest = Infinity;
    await play(spell({ goes: "drive" }), 6, (things) => {
      for (const { root, wheels } of there(things)) {
        lowest = Math.min(lowest, root.position.y - CAR.size[1] / 2);
        turned = Math.max(turned, ...wheels.map(({ part }) => 2 * Math.acos(Math.min(1, Math.abs(part.quaternion.w)))));
      }
    });
    expect(turned).toBeGreaterThan(0.5);
    expect(lowest).toBeGreaterThan(-0.01);
  });

  it("leaves the model as it was for the next one", async () => {
    const brought = car(), before = brought.paint.onBeforeCompile;
    await play(spell({ goes: "fall", shown: "ice" }), 5, () => {}, { get: async () => brought });
    expect(brought.paint.onBeforeCompile).toBe(before);
    expect((brought.group.children[0] as THREE.Mesh).material).toBe(brought.paint);
  });

  it("still hits when its model can't be had", async () => {
    const round = new Round(spell({ goes: "fall" })), on = stage(), things = new Things(on, new Earth(on), { get: async () => { throw new Error("no file"); } } as unknown as Models);
    let lands = 0;
    for (let time = 0; time < 6; time += 1 / 30) {
      round.step(1 / 30);
      for (const event of round.fight.happened) { things.happen(event, "cast" in event ? event.cast : null); if (event.what === "lands") lands++; }
      await Promise.resolve();
      things.update(1 / 30, round.fight.casts, new THREE.Vector3());
    }
    expect(lands).toBeGreaterThan(0);
    expect(things.busy).toBe(false);
  });
});

describe("its model", () => {
  const thing = (long: number): Thing => ({ ...CAR, size: [2, 1.5, long] });
  it("is asked for once, however often it is cast", async () => {
    const file = vi.fn(async () => { throw new Error("no file"); }), models = new Models(file);
    await expect(models.get(thing(4))).rejects.toThrow("no file");
    // One that couldn't be had is asked for again.
    await expect(models.get(thing(4))).rejects.toThrow("no file");
    expect(file).toHaveBeenCalledTimes(2);
  });

  it("is made in the size it was modelled in, so a small house has all its floors", () => {
    const tower: Thing = { ...CAR, size: [2, 9, 2], made: [20, 90, 20] };
    expect(objectOf(tower).size).toEqual([20, 90, 20]);
  });
});
