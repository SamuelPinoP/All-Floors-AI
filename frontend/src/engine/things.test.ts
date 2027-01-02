import { describe, expect, it } from "vitest";
import type { SceneObject } from "../types";
import { Fight, type Happening, type Look, type Place } from "./fight";
import { GameWorld } from "./gameWorld";
import { PLAIN_LOOK, type Bolt, type Caster, type Spell, type V3 } from "./spells";
import { buries, moveThing, reachOf, THING, type Thing } from "./things";

const golem = (id: string, x: number, z: number): SceneObject => ({
  id, label: "Stone golem", kind: "prop", prop_kind: "golem", category: "For games", position: [x, 0, z], size: [2.8, 2.95, 1.3], rotation_y: 0,
  color: "#fff", accent: "#fff", emissive: 0, parts: { foe: { notice: 0.5, health: 500 } },
});
const ANVIL: Thing = { label: "Anvil", body: { kind: "prop", prop_kind: "anvil", color: "#555", accent: "#555" }, size: [1, 1, 1.8], goes: "fall", shown: "itself" };
const spell = (thing: Partial<Thing>, more: Partial<Spell> = {}): Spell => ({ id: "s", name: "Thing", key: "q", element: "thing", way: "fall", aim: "enemy", count: 1, damage: 120, reach: 45, cooldown: 5, look: PLAIN_LOOK, thing: { ...ANVIL, ...thing }, ...more }) as Spell;
const flat: Place = { height: () => 0, open: () => true, way: () => null };

/** Casts a spell at golems on a flat field, and gives what happened in the seconds after it. */
function cast(one: Spell, foes: SceneObject[], seconds = 6, from: V3 = [0, 1.6, 0], way: V3 = [0, 0, -1]) {
  const quiet = () => {}, game = new GameWorld(foes, { say: quiet, items: quiet, win: quiet, sendPlayer: quiet, trouble: quiet }), fight = new Fight(game, [one], flat, quiet);
  const player = { x: 0, y: 0, z: 0, on: null }, look: Look = { from, way }, happened: Happening[] = [];
  const run = (time: number) => { for (let t = 0; t < time; t += 1 / 60) { game.update(1 / 60, player); fight.update(1 / 60, player, look); happened.push(...fight.happened); } };
  run(0.1);
  const began = fight.foes.map(({ foe }) => foe.health);
  fight.cast("q", look);
  run(seconds);
  return { happened, lost: fight.foes.map(({ foe }, i) => began[i] - foe.health), what: (name: Happening["what"]) => happened.filter(({ what }) => what === name).length };
}

describe("a model that a spell sends", () => {
  it.each(["throw", "fall", "rise", "drive"] as const)("hits whoever it was sent at once, when it comes as: %s", (goes) => {
    const { lost, what } = cast(spell({ goes }), [golem("g", 0, -12)]);
    expect(lost[0]).toBeCloseTo(120, 0);
    expect(what("forms")).toBe(1);
  });

  it("shares its strength among several, and each of them hits", () => {
    const { lost } = cast(spell({ goes: "fall" }, { count: 3, damage: 40 }), [golem("g", 0, -12)]);
    expect(lost[0]).toBeCloseTo(120, 0);
  });

  it("buries everybody under it when it's large, and nobody else when it's small", () => {
    const foes = () => [golem("a", 0, -14), golem("b", 3.4, -14)];
    expect(cast(spell({ size: [12, 6, 12] }), foes()).lost.every((each) => each > 0)).toBe(true);
    const small = cast(spell({ size: [0.6, 0.6, 1] }), foes()).lost;
    expect(small.filter((each) => each > 0)).toHaveLength(1);
  });

  it("runs over whoever stands in its way", () => {
    const { lost, what } = cast(spell({ goes: "drive", size: [2, 1.5, 4.5] }), [golem("near", 0.2, -9), golem("far", 0, -16)]);
    expect(what("rams")).toBeGreaterThan(0);
    expect(lost.every((each) => each > 0)).toBe(true);
  });

  it("does what it's made of: ice slows, and a ghost doesn't shove", () => {
    const quiet = () => {}, chilled = (shown: Thing["shown"]) => {
      const game = new GameWorld([golem("g", 0, -12)], { say: quiet, items: quiet, win: quiet, sendPlayer: quiet, trouble: quiet }), fight = new Fight(game, [spell({ goes: "throw", shown })], flat, quiet), player = { x: 0, y: 0, z: 0, on: null }, look: Look = { from: [0, 1.6, 0], way: [0, 0, -1] };
      let most = 0, pressed = false;
      for (let t = 0; t < 4; t += 1 / 60) { if (t > 0.1 && !pressed) pressed = Boolean(fight.cast("q", look)); game.update(1 / 60, player); fight.update(1 / 60, player, look); most = Math.max(most, fight.foes[0].foe.chill); }
      return most;
    };
    expect(chilled("ice")).toBeGreaterThan(0.4);
    expect(chilled("itself")).toBe(0);
  });
});

const caster: Caster = { x: 0, y: 0, z: 0, ahead: { x: 0, z: -1 } };
const bolt = (): Bolt => ({ index: 0, seed: 0.5, born: 0.15, leaves: 0.9, lands: 1.4, slot: [0, 0, 0], bend: [0, 0], spot: { round: 0, up: 0, out: 0 }, state: "waits", at: [0, 0, 0], way: [0, 0, -1], from: null });
const waits = (thing: Partial<Thing>) => { const one = bolt(); moveThing(one, { thing: { ...ANVIL, goes: "throw", ...thing }, look: PLAIN_LOOK }, THING.first + THING.grows, caster, [0, 0, -20], null, () => 0); return one.at; };

describe("where it is", () => {
  it("waits beside whoever casts it, clear of the ground and of the way ahead, however large it is", () => {
    for (const size of [[0.4, 0.4, 0.8], [2, 1.5, 4.8], [8, 6, 8], [7.6, 3, 7.6]] as V3[]) {
      const [x, y, z] = waits({ size });
      expect(x - size[0] / 2, `${size} is beside them`).toBeGreaterThan(0.3);
      expect(y - size[1] / 2, `${size} is over the ground`).toBeGreaterThan(0);
      // The camera looks over the shoulder from behind: nothing large may reach back to it.
      expect(-z - size[2] / 2, `${size} is ahead of them`).toBeGreaterThan(-1.1);
    }
  });

  it("comes down from above, ever faster, and stops on the ground", () => {
    const one = bolt(), heights: number[] = [];
    for (let time = 0; time < 4; time += 1 / 30) { moveThing(one, { thing: { ...ANVIL, size: [9, 9, 9] }, look: PLAIN_LOOK }, time, caster, [0, 0, -20], null, () => 2); if (one.state === "flies") heights.push(one.at[1]); }
    const steps = heights.slice(1).map((high, i) => heights[i] - high);
    expect(steps.slice(1, -1).every((step, i) => step > steps[i])).toBe(true);
    expect(one.state).toBe("landed");
    expect(one.at[1]).toBeCloseTo(2 + 4.5, 5);
  });

  it("breaks out of the ground as tall as it is", () => {
    const one = bolt();
    moveThing(one, { thing: { ...ANVIL, goes: "rise" }, look: PLAIN_LOOK }, 0.5, caster, [0, 0, -20], null, () => 0);
    expect(one.at[1] + 0.5).toBeLessThan(0);
    for (let time = 0.9; time < 2; time += 1 / 60) moveThing(one, { thing: { ...ANVIL, goes: "rise" }, look: PLAIN_LOOK }, time, caster, [0, 0, -20], null, () => 0);
    expect(one.at[1] - 0.5).toBeCloseTo(-0.04, 1);
  });

  it("knows what is large enough to bury somebody", () => {
    const aimed = { tall: 2.95, wide: 1.6 };
    expect(reachOf(ANVIL)).toBe(0.9);
    expect(buries(ANVIL, aimed)).toBe(false);
    expect(buries({ size: [6, 6, 6] }, aimed)).toBe(true);
    expect(buries(ANVIL, null)).toBe(true);
  });
});
