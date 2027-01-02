import { describe, expect, it } from "vitest";
import type { SceneObject } from "../types";
import { AFAR, COMES, GOES } from "./allies";
import { Fight, type Happening, type Look, type Place } from "./fight";
import { GameWorld } from "./gameWorld";
import type { Effect, Helper, Spell, V3 } from "./spells";

const golem = (x: number, z: number, foe = {}): SceneObject => ({
  id: "golem", label: "Stone golem", kind: "prop", prop_kind: "golem", category: "For games", position: [x, 0, z], size: [3.42, 3.6, 1.59], rotation_y: 0, color: "#8d9196", accent: "#ff8a3c", emissive: 0,
  parts: { foe: { health: 200, speed: 0, strength: 0, notice: 0, ...foe } },
});
const wolf = (values: Partial<Helper> = {}): Helper => ({
  label: "Wolf", look: { kind: "wolf", belly: "#d6cbb8", marks: "#3d342c", iris: "#c99a35" }, color: "#9c9184", size: [0.45, 0.95, 1.6], count: 1, strength: 18, speed: 5.5, moves: "walk", voice: "beast", fights: "close", ...values,
});
const spell = (does: Effect[], values: Partial<Spell> = {}): Spell => ({ id: "call", name: "Call", key: "q", element: "stone", way: "throw", moves: "rise", count: 6, damage: 0, aim: "look", reach: 45, cooldown: 0, does, ...values });
const calls = (helper: Partial<Helper> = {}, much = 90, lasts = 20) => spell([{ what: "summon", whom: "you", much, lasts, helper: wolf(helper) }]);

/** A game in which Q was pressed, with the player at the middle, looking down the road. */
function played(spells: Spell[], things: SceneObject[] = [], place: Partial<Place> = {}) {
  const sent: V3[] = [], happened: Happening[] = [], quiet = () => {}, player = { x: 0, y: 0, z: 0, on: null };
  const game = new GameWorld(things, { say: quiet, items: quiet, win: quiet, trouble: quiet, sendPlayer: (to) => { if (to) { sent.push(to as V3); [player.x, player.y, player.z] = to; } } });
  const fight = new Fight(game, spells, { height: () => 0, open: () => true, way: () => null, ...place }, quiet);
  const look: Look = { from: [0, 1.6, 0], way: [0, -0.16, -0.987] };
  const run = (seconds: number, each: () => void = quiet) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) { game.update(1 / 60, player); fight.update(1 / 60, player, look); happened.push(...fight.happened); each(); }
  };
  run(0.1);
  return { game, fight, happened, sent, player, run, cast: () => fight.cast("q", look), what: () => happened.map(({ what }) => what) };
}

describe("somebody that a spell calls", () => {
  it("comes once where the player looks, however many rocks there are, and goes when its time is over", () => {
    const { fight, run, cast, what } = played([calls({}, 90, 4)]);
    cast();
    run(2.8);
    expect(fight.allies).toHaveLength(1);
    const [ally] = fight.allies;
    expect([ally.health, ally.full, ally.strength, ally.home.label]).toEqual([90, 90, 18, "Wolf"]);
    expect(ally.there).toBe(1);
    run(4 + COMES + GOES);
    expect(fight.allies).toHaveLength(0);
    expect(what().filter((each) => each === "comes" || each === "goes")).toEqual(["comes", "goes"]);
  });

  it("comes as many as it says, and none stands in another", () => {
    const { fight, run, cast } = played([calls({ count: 4 })]);
    cast();
    run(2.5);
    expect(fight.allies).toHaveLength(4);
    for (const one of fight.allies) for (const other of fight.allies) if (one !== other) expect(Math.hypot(one.x - other.x, one.z - other.z)).toBeGreaterThan(0.5);
  });

  it("comes beside an enemy that stands where the player looks, not in it", () => {
    const { fight, run, cast } = played([calls({ strength: 0 })], [golem(0, -10)]);
    cast();
    run(2.3);
    const [ally] = fight.allies, [{ foe }] = fight.foes;
    expect(Math.hypot(ally.x - foe.x, ally.z - foe.z)).toBeGreaterThan(foe.wide * 0.5);
  });

  it("takes the place of whoever the same spell called before, and not of others", () => {
    const { fight, run, cast } = played([calls(), { ...calls({ label: "Bear" }), id: "other", key: "r" }]);
    cast();
    run(2);
    fight.cast("r", { from: [0, 1.6, 0], way: [0, -0.16, -0.987] });
    run(2);
    cast();
    run(3);
    expect(fight.allies.map(({ home }) => home.label).sort()).toEqual(["Bear", "Wolf"]);
  });

  it("runs to an enemy, bites it, and wins against it", () => {
    const { fight, run, cast, what } = played([calls()], [golem(3, -10, { health: 60 })]);
    cast();
    run(12);
    expect(what()).toContain("strikes");
    expect(fight.foes[0].foe.beaten).toBe(true);
  });

  it("is gone for good soon after an enemy beat it", () => {
    const { fight, run, cast } = played([calls({}, 20, 60)], [golem(0, -10, { health: 5000, strength: 50, notice: 30, speed: 1.7 })]);
    cast();
    run(12);
    expect(fight.allies).toHaveLength(0);
  });

  it("follows the player as soon as nobody is there to fight", () => {
    const { fight, run, cast, player } = played([calls({}, 90, 60)]);
    cast();
    run(2);
    player.x = 25;
    run(6);
    expect(Math.hypot(fight.allies[0].x - 25, fight.allies[0].z)).toBeLessThan(5);
  });

  it("shoots arrows from afar when it has a bow, and they hit only enemies", () => {
    const { fight, run, cast, happened } = played([calls({ fights: "arrows" })], [golem(0, -18)]);
    cast();
    let nearest = Infinity;
    run(9, () => { for (const ally of fight.allies) nearest = Math.min(nearest, Math.hypot(ally.x, ally.z + 18)); });
    expect(happened.filter(({ what }) => what === "flies").length).toBeGreaterThan(1);
    expect(fight.foes[0].foe.health).toBeLessThan(200);
    expect(fight.player.health).toBe(100);
    expect(nearest).toBeGreaterThan(4);
  });

  it("casts fire at an enemy, which burns, and stays away from it", () => {
    const { fight, run, cast } = played([calls({ fights: "fire", moves: "fly" })], [golem(0, -8 - AFAR)]);
    cast();
    run(8);
    expect(fight.foes[0].foe.health).toBeLessThan(200);
    expect(fight.foes[0].foe.charred).toBeGreaterThan(0);
    expect(fight.allies[0].lift).toBeGreaterThan(1);
  });

  it("isn't kept in a saved game, where nobody would know who it was", () => {
    const { game, fight, run, cast } = played([calls()]);
    cast();
    run(2.5);
    expect(fight.allies).toHaveLength(1);
    expect(JSON.stringify(game.save())).not.toContain("called-");
  });
});

describe("a spell that takes the player somewhere", () => {
  const jump = (much: number, values: Partial<Spell> = {}) => spell([{ what: "jump", whom: "you", much, lasts: 0 }], values);

  it("puts them where it lands, once", () => {
    const { run, cast, sent, happened } = played([jump(30)]);
    cast();
    run(3);
    expect(sent).toHaveLength(1);
    expect(sent[0][2]).toBeCloseTo(-10, 0);
    expect(happened.filter(({ what }) => what === "jumps")).toHaveLength(1);
  });

  it("goes no further than it says", () => {
    const { run, cast, sent } = played([jump(4)]);
    cast();
    run(3);
    expect(Math.hypot(sent[0][0], sent[0][2])).toBeCloseTo(4, 1);
  });

  it("stops before a wall, and in front of an enemy it was aimed at", () => {
    const walled = played([jump(30)], [], { open: (_, z) => z > -7 });
    walled.cast();
    walled.run(3);
    expect(walled.sent[0][2]).toBeGreaterThan(-7);
    expect(walled.sent[0][2]).toBeLessThan(-6);
    const aimed = played([jump(30, { aim: "enemy" })], [golem(0, -12)]);
    aimed.cast();
    aimed.run(3);
    expect(aimed.sent[0][2]).toBeGreaterThan(-12 + 1.71);
    expect(aimed.sent[0][2]).toBeLessThan(-7);
  });
});
