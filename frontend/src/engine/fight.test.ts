import { describe, expect, it } from "vitest";
import type { SceneObject } from "../types";
import { BLOW } from "./foes";
import { BURNS, Fight, FROZEN, LIES, STUNNED, type Happening, type Look, type Place } from "./fight";
import { GameWorld } from "./gameWorld";
import { layOut, TIMING, type Effect, type Spell } from "./spells";

const golem = (id: string, x: number, z: number, foe = {}): SceneObject => ({
  id, label: "Stone golem", kind: "prop", prop_kind: "golem", category: "For games", position: [x, 0, z], size: [2.8, 2.95, 1.3], rotation_y: 0,
  color: "#fff", accent: "#fff", emissive: 0, parts: { foe: { notice: 0.5, ...foe } },
});
const ICE: Spell = { id: "s1", name: "Ice shards", key: "q", element: "ice", way: "throw", aim: "enemy", count: 20, damage: 6, reach: 45, cooldown: 5 };
const open: Place = { height: () => 0, open: () => true, way: () => null };

/** A fight on a flat field. The player stands at `at` and looks along -z unless told otherwise. */
function begin(foes: SceneObject[], spells: Spell[] = [ICE], place = open) {
  const said: string[] = [], quiet = () => {};
  const game = new GameWorld(foes, { say: quiet, items: quiet, win: quiet, sendPlayer: quiet, trouble: quiet });
  const fight = new Fight(game, spells, place, () => said.push("down")), happened: (Happening & { at: number })[] = [];
  const player = { x: 0, y: 0, z: 0, on: null }, look: Look = { from: [0, 1.6, 0], way: [0, 0, -1] };
  let time = 0;
  const run = (seconds: number) => {
    for (let t = 0; t < seconds - 1e-9; t += 1 / 60) {
      game.update(1 / 60, player);
      look.from = [player.x, 1.6, player.z];
      fight.update(1 / 60, player, look);
      time += 1 / 60;
      for (const event of fight.happened) happened.push({ ...event, at: time });
    }
  };
  const count = (what: Happening["what"]) => happened.filter((event) => event.what === what).length;
  return { game, fight, player, look, run, happened, count, said };
}

it("tells of a cast in the step after the key was pressed, once", () => {
  const { fight, look, run, count } = begin([golem("g", 0, -10)]);
  run(0.1);
  fight.cast("q", look);
  expect(count("cast")).toBe(0);
  run(0.5);
  expect(count("cast")).toBe(1);
});

describe("a spell with several parts", () => {
  const FIELD = { long: 30, wide: 8, high: 5, darkness: 0.7, stays: 6, blinds: true };
  const effect = (what: Effect["what"], whom: Effect["whom"], much = 10, lasts = 0): Effect => ({ what, whom, much, lasts });

  it("sends all of them out with one press, each at its time", () => {
    const { fight, look, run, count, happened } = begin([golem("g", 0, -12)], [{ ...ICE, more: [{ element: "dark", way: "throw", count: 1, damage: 0, field: FIELD }, { element: "fire", way: "fall", count: 3, damage: 9, after: 2 }] }]);
    run(0.1);
    expect(fight.cast("q", look)?.spell.element).toBe("ice");
    expect(fight.casts).toHaveLength(3);
    run(1);
    expect(fight.fields).toHaveLength(1);
    expect(count("cast")).toBe(2);
    run(6);
    expect(count("cast")).toBe(3);
    const lands = happened.filter((event) => event.what === "lands");
    expect(lands).toHaveLength(23);
    expect(fight.foes[0].foe.full - fight.foes[0].foe.health).toBeGreaterThanOrEqual(20 * 6 + 3 * 9);
    // The key is free again as with any spell, and one press is one wait.
    expect(fight.waits.size).toBeLessThanOrEqual(1);
  });

  it("touches enemies, or the player, or everyone, and nobody else", () => {
    const bolt = (does: Effect[]): Spell => ({ ...ICE, count: 4, does });
    const cast = (does: Effect[], health = 50) => {
      const all = begin([golem("g", 0, -6), golem("far", 14, -6)], [bolt(does)]);
      all.run(0.1);
      all.fight.player.health = health;
      all.fight.player.calm = 0;
      const [{ foe }, { foe: other }] = all.fight.foes;
      foe.health = 200;
      all.fight.cast("q", all.look);
      all.run(3);
      return { foe, other, ...all };
    };
    const foes = cast([effect("damage", "enemies", 5)]);
    expect([foes.foe.health, foes.other.health, foes.fight.player.health]).toEqual([180, 300, 50]);
    const you = cast([effect("heal", "you", 6)]);
    expect([you.foe.health, you.other.health, you.fight.player.health]).toEqual([200, 300, 74]);
    // An enemy six metres away is hit, and the player isn't near enough to be.
    const everyone = cast([effect("damage", "everyone", 5)]);
    expect([everyone.foe.health, everyone.fight.player.health]).toEqual([180, 50]);
    // Nobody fights at the player's side yet, so nobody is touched.
    const allies = cast([effect("heal", "allies", 5), effect("damage", "allies", 5)]);
    expect([allies.foe.health, allies.other.health, allies.fight.player.health]).toEqual([200, 300, 50]);
    // A shield for everyone is nothing that an enemy could feel, least of all as a blow.
    const shield = cast([effect("shield", "everyone", 40)]);
    expect([shield.foe.health, shield.foe.stunned, shield.count("stuns")]).toEqual([200, 0, 0]);
  });

  it("does to whoever stands in a field what the field says, for as long as they stand in it", () => {
    const spell: Spell = { ...ICE, element: "dark", aim: "look", count: 1, damage: 0, field: FIELD, does: [effect("damage", "enemies", 20), effect("heal", "you", 4)] };
    const { fight, look, run } = begin([golem("in", 0, -9), golem("out", 12, -9)], [spell]);
    run(0.1);
    fight.player.health = 40;
    fight.player.calm = 0;
    fight.cast("q", look);
    run(4);
    const [{ foe }, { foe: other }] = fight.foes;
    expect(foe.full - foe.health).toBeGreaterThan(40);
    expect(foe.full - foe.health).toBeLessThan(80);
    expect(foe.blind).toBe(0);
    expect(other.health).toBe(other.full);
    // The player stands a step behind its near end.
    expect(fight.player.health).toBe(40);
  });

  it("holds an enemy, burns it and shields the player for as long as it says", () => {
    const { fight, look, run } = begin([golem("g", 0, -9)], [{ ...ICE, count: 1, does: [effect("stop", "enemies", 0, 5), effect("burn", "enemies", 10, 3), effect("shield", "you", 30, 20)] }]);
    run(0.1);
    fight.cast("q", look);
    run(3);
    const [{ foe }] = fight.foes;
    expect(foe.stunned).toBeGreaterThan(1.5);
    expect(fight.player.shield).toBe(30);
    run(5);
    expect(foe.full - foe.health).toBeCloseTo(30, -1);
    expect(foe.stunned).toBe(0);
  });

  it("hurts whoever stands where it lands, when it's aimed at a spot", () => {
    const { fight, look, run } = begin([golem("g", 0, -9), golem("away", 9, -9)], [{ ...ICE, aim: "look", way: "fall" }]);
    look.way = [0, -0.17, -0.985];
    run(0.1);
    fight.cast("q", look);
    run(4);
    const [{ foe }, { foe: other }] = fight.foes;
    expect(foe.health).toBeLessThan(foe.full);
    expect(other.health).toBe(other.full);
  });
});

describe("a field of dark glass", () => {
  const DARK: Spell = { ...ICE, id: "s4", key: "c", element: "dark", aim: "look", count: 1, damage: 0, field: { long: 40, wide: 8, high: 5, darkness: 0.7, stays: 6, blinds: true } };

  it("rises where the player looks, and falls after its time", () => {
    const { fight, look, run, count } = begin([], [DARK]);
    run(0.1);
    expect(fight.cast("c", look)?.bolts).toEqual([]);
    run(2);
    expect(fight.fields).toHaveLength(1);
    expect(count("opens")).toBe(1);
    expect(fight.casts).toHaveLength(0);
    run(8);
    expect(count("closes")).toBe(1);
    expect(fight.fields).toHaveLength(0);
  });

  it("takes the sight of an enemy inside, who finds the player again when it's over", () => {
    const { fight, player, look, run, count } = begin([golem("a", 0, -12, { notice: 30 })], [DARK]), { foe } = fight.foes[0];
    run(0.5);
    expect(foe.awake).toBe(true);
    fight.cast("c", look);
    run(3);
    expect(count("blinds")).toBe(1);
    expect(foe.awake).toBe(false);
    // It gropes about instead of walking up to the player.
    const away = Math.hypot(foe.x - player.x, foe.z - player.z);
    run(3);
    expect(Math.hypot(foe.x - player.x, foe.z - player.z)).toBeGreaterThan(away - 2);
    expect(count("swings")).toBe(0);
    run(4);
    expect(count("sees")).toBe(1);
    expect(foe.awake).toBe(true);
  });

  it("leaves the eyes of an enemy beside it alone, and of everybody when it doesn't blind", () => {
    const beside = begin([golem("a", 9, -12, { notice: 0.5 })], [DARK]), clear = begin([golem("a", 0, -12, { notice: 0.5 })], [{ ...DARK, field: { ...DARK.field!, blinds: false } }]);
    for (const { fight, look, run, count } of [beside, clear]) {
      run(0.1);
      fight.cast("c", look);
      run(3);
      expect(count("blinds")).toBe(0);
    }
  });
});

describe("fields of ice, fire, lightning and mist", () => {
  const field = { long: 12, wide: 2, high: 3, darkness: 0.7, stays: 8, blinds: true, outline: "ring" as const, at: "aim" as const };
  const of = (element: Spell["element"], shape: Partial<Spell["field"] & object> = {}): Spell => ({ ...ICE, id: "s5", key: "f", element, count: 1, damage: 15, field: { ...field, ...shape } });
  const cast = (spell: Spell, foes = [golem("a", 0, -10, { notice: 0.5, health: 1000 })]) => {
    const all = begin(foes, [spell]);
    all.run(0.1);
    all.fight.cast("f", all.look);
    return all;
  };

  it("stands around the enemy that was aimed at, who has room in the middle of a ring", () => {
    const { fight, run } = cast(of("fire"));
    run(3);
    expect(fight.fields[0]).toMatchObject({ x: 0, z: -10, of: "fire" });
    expect(fight.foes[0].foe.health).toBe(1000);
  });

  it("takes health each second from whoever stands in it, and no more when it's gone", () => {
    for (const element of ["ice", "fire", "lightning"] as const) {
      const { fight, run } = cast(of(element, { outline: "dome", high: 6 })), { foe } = fight.foes[0];
      run(0.3);
      expect(foe.health).toBe(1000);
      run(8);
      const taken = 1000 - foe.health;
      // Fifteen a second for eight seconds, as far as the stone of a golem lets it through.
      expect(taken, element).toBeGreaterThan(8 * 15 * foe.through(element) * 0.7);
      expect(taken, element).toBeLessThan(8 * 15 * foe.through(element) * 1.6 + 30);
      run(8);
      const left = foe.health;
      run(3);
      expect(foe.health).toBe(left);
    }
  });

  it("freezes in ice, burns in fire, and is struck by lightning again and again", () => {
    const ice = cast(of("ice", { outline: "dome" })), fire = cast(of("fire", { outline: "dome" })), lightning = cast(of("lightning", { outline: "dome" }));
    for (const { run } of [ice, fire, lightning]) run(6);
    expect(ice.count("freezes")).toBeGreaterThan(0);
    expect(fire.fight.foes[0].foe.burning).toBeGreaterThan(0);
    expect(lightning.count("zaps")).toBeGreaterThan(4);
  });

  it("takes the sight of enemies in mist, and leaves it to them in fire", () => {
    const mist = cast(of("mist", { outline: "dome" })), fire = cast(of("fire", { outline: "dome" }));
    for (const { run } of [mist, fire]) run(2);
    expect([mist.count("blinds"), fire.count("blinds")]).toEqual([1, 0]);
    expect(mist.fight.foes[0].foe.health).toBe(1000);
  });

  it("keeps an enemy out with a wall of ice, until it falls", () => {
    const near = (spell: Spell) => { const all = cast(spell, [golem("a", 0, -14, { notice: 40, speed: 3, health: 1e6 })]); all.run(7.5); return all.fight.foes[0].foe; };
    const wall = { outline: "wall" as const, at: undefined, long: 60, wide: 1.5, high: 4 };
    expect(near(of("ice", wall)).z).toBeLessThan(-5);
    expect(near(of("mist", { ...wall, blinds: false })).z).toBeGreaterThan(-4);
    const later = cast(of("ice", wall), [golem("a", 0, -14, { notice: 40, speed: 3, health: 1e6 })]);
    later.run(16);
    expect(later.fight.foes[0].foe.z).toBeGreaterThan(-4);
  });

  it("is left behind wherever the player walks, and goes again from its oldest end", () => {
    const { fight, player, run } = cast(of("fire", { outline: "path", at: undefined, long: 6, wide: 2, stays: 20 }), [golem("a", 3, 3, { health: 1000 })]), { foe } = fight.foes[0];
    for (let i = 0; i < 90; i++) { player.x = i * 0.1; player.z = 3 - 0.01; run(1 / 20); }
    expect(foe.health).toBeLessThan(1000);
    const { trail = [] } = fight.fields[0];
    expect(trail.at(-1)!.x).toBeGreaterThan(8);
    expect(trail[0].x).toBeGreaterThan(2);
  });
});

describe("fire and lightning", () => {
  const FIRE: Spell = { ...ICE, id: "s2", key: "r", element: "fire", count: 5, damage: 24 }, BOLT: Spell = { ...ICE, id: "s3", key: "f", element: "lightning", way: "fall", count: 3, damage: 40 };

  it("fire keeps burning after the last ball, and goes out", () => {
    const { fight, look, run, count } = begin([golem("a", 0, -12)], [FIRE]);
    run(0.1);
    fight.cast("r", look);
    run(3);
    const { foe } = fight.foes[0], after = foe.health;
    expect([count("lands"), count("end"), count("burns")]).toEqual([5, 1, 1]);
    expect(after).toBeLessThan(300 - 5 * 24);
    expect(foe.burning).toBeGreaterThan(0);
    run(BURNS + 1);
    expect(foe.burning).toBe(0);
    expect(foe.health).toBeLessThan(after);
    const calm = foe.health;
    run(1);
    expect(foe.health).toBe(calm);
  });

  it("fire can finish somebody off after the cast", () => {
    const { fight, look, run, count } = begin([golem("a", 0, -12, { health: 125 })], [FIRE]);
    run(0.1);
    fight.cast("r", look);
    run(7);
    expect(fight.foes[0].foe.beaten).toBe(true);
    expect(count("falls")).toBe(1);
  });

  it("fire melts ice, and ice puts out fire", () => {
    const { fight, look, run } = begin([golem("a", 0, -12, { health: 3000 })], [ICE, FIRE]), { foe } = fight.foes[0];
    run(0.1);
    fight.cast("q", look);
    run(2.8);
    expect(foe.frozen).toBeGreaterThan(0);
    fight.cast("r", look);
    run(2);
    expect(foe.frozen).toBe(0);
    expect(foe.burning).toBeGreaterThan(0);
    run(2);
    fight.cast("q", look);
    run(2.4);
    expect(foe.burning).toBe(0);
  });

  it("lightning strikes three times, and stops a blow", () => {
    const { fight, look, run, count, happened } = begin([golem("a", 0, -2.6, { notice: 30, health: 1000 })], [BOLT]), { foe } = fight.foes[0];
    while (foe.doing !== "strike") run(1 / 60);
    fight.cast("f", look);
    foe.since = -0.4;
    run(1.6);
    expect(count("lands")).toBe(3);
    expect(foe.stunned).toBeGreaterThan(0);
    expect(foe.doing).not.toBe("strike");
    expect(happened.some(({ what }) => what === "slams")).toBe(false);
    const { x, z } = foe;
    foe.push.x = foe.push.z = 0;
    run(0.5);
    expect(Math.hypot(foe.x - x, foe.z - z)).toBeLessThan(0.05);
    run(STUNNED);
    expect(foe.stunned).toBe(0);
  });
});

describe("people at the player's side", () => {
  const friend = (id: string, x: number, z: number, ally = {}): SceneObject => ({
    id, label: "Mara", kind: "person", category: "People", position: [x, 0, z], size: [0.6, 1.75, 0.4], rotation_y: 0, color: "#fff", accent: "#fff", emissive: 0, parts: { ally },
  }) as SceneObject;
  const effect = (what: Effect["what"], whom: Effect["whom"], much = 10, lasts = 0): Effect => ({ what, whom, much, lasts });

  it("comes along with the player, or stays at a post", () => {
    const { fight, player, run } = begin([friend("a", 2, 2), friend("b", -3, 0, { stays: "guard" })]);
    run(1);
    expect(fight.allies[0].doing).toBe("rest");
    player.z = -20;
    run(12);
    const [a, b] = fight.allies;
    expect(Math.hypot(a.x, a.z + 20)).toBeLessThan(4);
    expect([b.x, b.z]).toEqual([-3, 0]);
  });

  it("strikes an enemy that is near by itself, and is left alone by the player's spells", () => {
    const { fight, look, run, count } = begin([golem("g", 0, -8, { strength: 0 }), friend("a", 1.4, -6, { strength: 10 })]);
    run(8);
    const [{ foe }] = fight.foes, [ally] = fight.allies;
    expect(count("hits")).toBeGreaterThanOrEqual(3);
    expect(foe.health).toBe(300 - 10 * count("hits"));
    expect(fight.cast("q", look)).not.toBeNull();
    run(3);
    expect(count("lands")).toBe(20);
    expect(ally.health).toBe(ally.full);
  });

  it("goes for nobody far from the player", () => {
    const { fight, run, count } = begin([golem("g", 0, -30), friend("a", 1, 0)]);
    run(4);
    expect(count("strikes")).toBe(0);
    expect(Math.hypot(fight.allies[0].x, fight.allies[0].z)).toBeLessThan(4);
  });

  it("is struck in the player's place when they stand nearer, goes down, and gets up again", () => {
    const { fight, player, run, count } = begin([golem("g", 0, -4, { notice: 12, speed: 0, strength: 60 }), friend("a", 0, -2, { stays: "guard", strength: 0 })]);
    player.z = 9;
    run(8);
    expect(count("sinks")).toBe(1);
    expect(fight.player.health).toBe(100);
    const [ally] = fight.allies;
    expect(ally.beaten).toBe(true);
    fight.foes[0].foe.begin("beaten");
    run(13);
    expect(count("rises")).toBe(1);
    expect(ally.health).toBeGreaterThanOrEqual(50);
  });

  it("is healed and shielded by a spell for allies, and an enemy isn't", () => {
    const { fight, look, run } = begin([golem("g", 0, -9), friend("a", 3, 6, { stays: "guard" })], [{ ...ICE, count: 4, does: [effect("heal", "allies", 5), effect("shield", "allies", 30, 20), effect("damage", "enemies", 1)] }]);
    run(0.1);
    const [ally] = fight.allies, [{ foe }] = fight.foes;
    ally.health = 40;
    ally.calm = 0;
    fight.cast("q", look);
    run(3);
    expect([ally.health, ally.shield, foe.health, fight.player.shield]).toEqual([60, 30, 296, 0]);
  });

  it("goes on where it was when a saved game opens", () => {
    const first = begin([friend("a", 2, 2)]);
    first.player.z = -20;
    first.run(12);
    first.fight.allies[0].health = 70;
    const again = begin([friend("a", 2, 2)]);
    again.game.load(first.game.save());
    const [was] = first.fight.allies, [now] = again.fight.allies;
    expect([now.health, now.x, now.z]).toEqual([70, Number(was.x.toFixed(3)), Number(was.z.toFixed(3))]);
  });
});

describe("a ghost ship", () => {
  const SHIP: Spell = { id: "s2", name: "Ghost ship", key: "g", element: "ghost", way: "throw", aim: "enemy", count: 1, damage: 100, reach: 45, cooldown: 5, tall: 6 };

  it("gets there in half the time when it sails twice as fast", () => {
    const sails = (speed?: number) => {
      const { fight, run, look } = begin([golem("g1", 0, -18, { speed: 0 })], [{ ...SHIP, speed }]);
      run(0.1);
      const [ship] = fight.cast("g", look)!.bolts;
      run(6);
      return ship.lands - ship.leaves;
    };
    expect(sails(26)).toBeCloseTo(sails() / 2, 5);
    expect(sails(13)).toBeCloseTo(sails(), 5);
  });

  it("rises, sails at the enemy, and hits once with its bow", () => {
    const { fight, run, happened, look } = begin([golem("g1", 0, -18, { speed: 0 })], [SHIP]);
    run(0.1);
    const cast = fight.cast("g", look)!, foe = fight.foes[0].foe, full = foe.health;
    run(0.05);
    // Mist rises around it from the first moment, so it has its place beside the player by then.
    expect(cast.bolts[0].state).toBe("waits");
    expect(Math.hypot(cast.bolts[0].at[0], cast.bolts[0].at[1], cast.bolts[0].at[2])).toBeLessThan(9);
    run(1.15);
    expect(cast.bolts[0].state).toBe("forms");
    run(3.5);
    const lands = happened.filter(({ what }) => what === "lands");
    expect(lands).toHaveLength(1);
    expect(foe.health).toBe(full - 100);
    // The middle of the ship stops short, because its bow is where the enemy was.
    const [x, , z] = cast.bolts[0].at;
    expect(Math.hypot(x, z + 18)).toBeLessThan(6 * 1.25);
    expect(cast.ended).toBe(true);
    // Whoever is hit goes along with it for a moment.
    expect(Math.hypot(foe.x, foe.z + 18)).toBeGreaterThan(1.2);
    expect(Math.hypot(foe.x, foe.z + 18)).toBeLessThan(3);
  });
});

describe("a spell that aims at an enemy", () => {
  it("lands every one of its twenty shards, then freezes the enemy", () => {
    const { fight, look, run, count, happened } = begin([golem("a", 0, -12)]);
    run(0.1);
    const foe = fight.foes[0].foe;
    expect(fight.target).toBe(foe);
    expect(fight.cast("Q", look)).not.toBeNull();
    run(4);
    expect([count("forms"), count("leaves"), count("lands"), count("end"), count("freezes")]).toEqual([20, 20, 20, 1, 1]);
    expect(foe.health).toBe(300 - 20 * 6);
    // They come one after another, all within about a second.
    const lands = happened.filter(({ what }) => what === "lands").map(({ at }) => at);
    expect(new Set(lands).size).toBeGreaterThan(8);
    expect(Math.max(...lands) - Math.min(...lands)).toBeLessThan(1.4);
    expect(foe.frozen).toBeGreaterThan(0);
    run(FROZEN);
    expect(count("thaws")).toBe(1);
  });

  it("hits the enemy's body, even when it walks", () => {
    const { fight, look, run, happened } = begin([golem("a", 3, -14, { notice: 40 })]);
    run(0.1);
    fight.cast("q", look);
    run(3);
    const foe = fight.foes[0].foe;
    const hits = happened.flatMap((event) => (event.what === "lands" ? [event.bolt.at] : []));
    expect(hits).toHaveLength(20);
    for (const [x, y, z] of hits) {
      expect(Math.hypot(x - foe.x, z - foe.z)).toBeLessThan(foe.wide * 0.6 + 1.5);
      expect(y).toBeGreaterThan(0.2);
      expect(y).toBeLessThan(foe.tall);
    }
  });

  it("takes three casts to bring a golem down, which then lies there and is gone", () => {
    const { game, fight, look, run, count } = begin([golem("a", 0, -12)], [{ ...ICE, cooldown: 1 }]);
    run(0.1);
    for (let i = 0; i < 3; i++) { expect(fight.cast("q", look)).not.toBeNull(); run(4); }
    expect(fight.foes[0].foe.beaten).toBe(true);
    expect(count("falls")).toBe(1);
    expect(fight.target).toBeNull();
    run(LIES);
    expect(game.live.get("a")!.shown).toBe(false);
  });

  it("waits until it is ready again", () => {
    const { fight, look, run } = begin([golem("a", 0, -12)]);
    run(0.1);
    fight.cast("q", look);
    run(2);
    expect(fight.cast("q", look)).toBeNull();
    expect(fight.ready(ICE)).toBeCloseTo(0.4, 1);
    run(3.1);
    expect(fight.ready(ICE)).toBe(1);
    expect(fight.cast("q", look)).not.toBeNull();
    expect(fight.cast("x", look)).toBeNull();
  });

  it("lands on the ground ahead when nobody is there to aim at", () => {
    const { fight, look, run, count } = begin([golem("a", 0, 12)]);
    run(0.1);
    expect(fight.target).toBeNull();
    fight.cast("q", { ...look, way: [0, -0.2, -0.98] });
    run(3);
    expect(count("lands")).toBe(20);
    expect(fight.foes[0].foe.health).toBe(300);
  });

  it("falls from above when it is told to", () => {
    const { fight, look, run, happened } = begin([golem("a", 0, -12)], [{ ...ICE, way: "fall" }]);
    run(0.1);
    fight.cast("q", look);
    run(1.2);
    const heights = fight.casts[0].bolts.map(({ at }) => at[1]);
    expect(Math.min(...heights)).toBeGreaterThan(5);
    run(2.5);
    expect(happened.filter(({ what }) => what === "lands")).toHaveLength(20);
  });
});

describe("aiming", () => {
  it("takes the enemy nearest to the middle of the view, and Tab goes on to the next", () => {
    const { fight, look, run } = begin([golem("a", 1, -14), golem("b", 5, -16), golem("c", 0, 20)]);
    run(0.1);
    expect(fight.target?.home.id).toBe("a");
    fight.next(look);
    expect(fight.target?.home.id).toBe("b");
    run(0.5);
    expect(fight.target?.home.id).toBe("b");
    fight.next(look);
    expect(fight.target?.home.id).toBe("a");
  });
});

describe("an enemy", () => {
  it("comes when it sees the player, strikes, and throws them back", () => {
    const { fight, run, count } = begin([golem("a", 0, -9, { notice: 20, strength: 30 })]);
    run(9);
    expect(count("notices")).toBe(1);
    expect(count("slams")).toBeGreaterThan(0);
    expect(count("hurt")).toBeGreaterThan(0);
    expect(fight.player.health).toBeLessThan(100);
    expect(Math.hypot(fight.foes[0].foe.x, fight.foes[0].foe.z)).toBeGreaterThan(1);
  });

  it("misses a player who steps away in time", () => {
    const { fight, player, run, count } = begin([golem("a", 0, -9, { notice: 20 })]);
    while (!count("swings")) run(0.1);
    player.z = 6;
    run(BLOW.lands + 0.2);
    expect(count("slams")).toBe(1);
    expect(fight.player.health).toBe(100);
  });

  it("stays where it is while the player is far, and cannot strike while it's frozen", () => {
    const { fight, look, run, count } = begin([golem("a", 0, -30, { notice: 10 }), golem("b", 0, -6, { notice: 10, speed: 0 })]);
    run(1);
    expect(fight.foes[0].foe.z).toBe(-30);
    fight.target = fight.foes[1].foe;
    fight.cast("q", look);
    run(3);
    const before = count("swings");
    expect(fight.foes[1].foe.frozen).toBeGreaterThan(1);
    run(1);
    expect(count("swings")).toBe(before);
  });

  it("sends a beaten player back to the start, healthy again", () => {
    const { fight, said, run } = begin([golem("a", 0, -4, { notice: 20, strength: 200 })]);
    run(6);
    expect(said).toContain("down");
    expect(fight.player.health).toBe(100);
  });

  it("goes around what is in the way, and never into it", () => {
    const place: Place = { height: () => 0, open: (x: number, z: number) => !(Math.abs(x) < 3 && z > -9 && z < -7), way: () => [[0, -14], [5, -11], [5, -5], [0, 0]] };
    const { fight, run } = begin([golem("a", 0, -14, { notice: 30, speed: 4 })], [], place);
    for (let i = 0; i < 80; i++) { run(0.1); expect(place.open(fight.foes[0].foe.x, fight.foes[0].foe.z)).toBe(true); }
    expect(Math.hypot(fight.foes[0].foe.x, fight.foes[0].foe.z)).toBeLessThan(5);
  });

  it("is saved as hurt as it was", () => {
    const { game, fight, look, run } = begin([golem("a", 0, -12)]);
    run(0.1);
    fight.cast("q", look);
    run(6);
    const saved = game.save(), again = begin([golem("a", 0, -12)]);
    again.game.load(saved);
    expect(again.fight.foes[0].foe.health).toBe(180);
  });
});

describe("how a cast is laid out", () => {
  it("is over in time, however many there are", () => {
    for (const count of [1, 2, 20, 60]) {
      const bolts = layOut({ element: "ice", way: "throw", count }, 1), { first, forming, grows, holds, leaving } = TIMING.ice;
      expect(bolts).toHaveLength(count);
      for (const { born, leaves } of bolts) {
        expect(born).toBeGreaterThanOrEqual(first);
        expect(leaves).toBeGreaterThan(born);
        expect(leaves).toBeLessThanOrEqual(first + forming + grows + holds + leaving + 1e-9);
      }
    }
  });
});

describe("a stone spell", () => {
  const STONE: Spell = { id: "s3", name: "Rocks", key: "t", element: "stone", way: "throw", aim: "enemy", count: 6, damage: 20, reach: 45, cooldown: 5 };

  it("tears its rocks out of the ground around the player, lets them hang a moment, and sends them off", () => {
    const { fight, look, run } = begin([golem("g", 0, -12)], [STONE]);
    const { bolts } = fight.cast("t", look)!, { first, forming, grows, holds } = TIMING.stone;
    run(first + 0.15);
    const begun = bolts.filter(({ state }) => state === "forms");
    expect(begun.length).toBeGreaterThan(0);
    for (const { at } of begun) expect(at[1]).toBeLessThan(0);
    run(forming + grows + holds - 0.3);
    for (const { at, state } of bolts) {
      expect(state).toBe("forms");
      expect(at[1]).toBeGreaterThan(0.6);
      expect(Math.hypot(at[0], at[2])).toBeLessThan(3);
    }
    // They hang on both sides of whoever casts.
    expect(Math.min(...bolts.map(({ at }) => at[0]))).toBeLessThan(-0.8);
    expect(Math.max(...bolts.map(({ at }) => at[0]))).toBeGreaterThan(0.8);
  });

  it("makes an enemy stagger back and breaks off its blow, which ice doesn't", () => {
    const hit = (spell: Spell) => {
      const all = begin([golem("g", 0, -2.5, { notice: 30, health: 5000 })], [spell]), [{ foe }] = all.fight.foes;
      // It comes close and begins a blow while the rocks are in the air.
      all.run(0.1);
      all.fight.cast(spell.key, all.look);
      let back = 0, steps = 0;
      for (let t = 0; t < 3.5; t += 1 / 60) {
        const z = foe.z;
        all.run(1 / 60);
        if (foe.reels > 0) { back += z - foe.z; steps = Math.max(steps, foe.pace); expect(foe.doing).not.toBe("strike"); }
      }
      return { back, steps, foe };
    };
    const rocks = hit(STONE), ice = hit({ ...ICE, id: "s3", key: "t" });
    expect(rocks.back).toBeGreaterThan(1);
    expect(rocks.back).toBeLessThan(8);
    expect(rocks.steps).toBeGreaterThan(0.5);
    expect(rocks.foe.health).toBe(5000 - 120);
    expect(ice.back).toBe(0);
  });

  it("only staggers an enemy for as long as its effects push", () => {
    const quiet = { ...STONE, does: [{ what: "damage", whom: "enemies", much: 20, lasts: 0 }] as Effect[] }, pushes = { ...STONE, does: [{ what: "push", whom: "enemies", much: 1.8, lasts: 0 }] as Effect[] };
    for (const [spell, staggers] of [[quiet, false], [pushes, true]] as const) {
      const { fight, look, run } = begin([golem("g", 0, -12)], [spell]), [{ foe }] = fight.foes;
      run(0.1);
      fight.cast("t", look);
      let most = 0;
      for (let t = 0; t < 4; t += 1 / 60) { run(1 / 60); most = Math.max(most, foe.reels); }
      expect(most > 0).toBe(staggers);
    }
  });
});

describe("effects that are seen on whoever they touch", () => {
  const spell = (effect: Partial<Effect>, more: Partial<Spell> = {}): Spell => ({ ...ICE, count: 1, does: [{ what: "heal", whom: "enemies", much: 0, lasts: 0, ...effect }], ...more });
  const after = (one: Spell, seconds = 3) => {
    const all = begin([golem("g", 0, -12)], [one]), [{ foe }] = all.fight.foes;
    all.run(0.1);
    all.fight.cast("q", all.look);
    all.run(seconds);
    return { ...all, foe, told: all.happened.flatMap((event) => (event.what === "touches" ? [event] : [])) };
  };

  it("pulls an enemy closer, but not into the player", () => {
    const { foe, told } = after(spell({ what: "pull", much: 14 }));
    expect(foe.z).toBeGreaterThan(-10.5);
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({ effect: "pull", who: foe });
    expect(told[0].way[2]).toBeCloseTo(1);
    expect(after(spell({ what: "pull", much: 40 }, { count: 40 }), 5).foe.z).toBeLessThan(-1.5);
  });

  it("puts an enemy to sleep until the time is over or a blow wakes it", () => {
    const { foe, run, fight } = after(spell({ what: "sleep", lasts: 4 }), 2);
    expect(foe.sleeps).toBeGreaterThan(0);
    const before = foe.sleeps;
    run(1);
    expect(foe.sleeps).toBeCloseTo(before - 1, 1);
    expect(foe.pace).toBe(0);
    fight.hurt(foe, 1, [0, 0, -1], 1);
    expect(foe.sleeps).toBe(0);
    expect(foe.awake).toBe(true);
  });

  it("lets a burning enemy sleep on", () => {
    const { foe, run } = after(spell({ what: "sleep", lasts: 6 }), 2), health = foe.health;
    Object.assign(foe, { burning: 3, burnt: 5 });
    run(2);
    expect(foe.health).toBeLessThan(health);
    expect(foe.sleeps).toBeGreaterThan(0);
  });

  it("tells of what comes to the player, and of many at once only now and then", () => {
    const { told, fight } = after(spell({ what: "shield", whom: "you", much: 30, lasts: 20 }, { count: 30, aim: "look" }));
    expect(told.length).toBeGreaterThan(0);
    expect(told.length).toBeLessThan(6);
    expect(told.every(({ effect, who }) => effect === "shield" && who === null)).toBe(true);
    expect(fight.player.shield).toBe(30);
    expect(fight.feet).toEqual({ x: 0, y: 0, z: 0 });
  });
});
