import { describe, expect, it } from "vitest";
import type { SceneObject } from "../types";
import { Fight, LIES, type Happening, type Look, type Place } from "./fight";
import { ATTACKS, FROM } from "./foes";
import { GameWorld } from "./gameWorld";
import type { FoePart } from "./parts";
import { Puppet } from "./puppet";
import type { Element, Spell } from "./spells";

const chest = (id: string, x: number, z: number, foe: FoePart = {}, more: Partial<SceneObject> = {}): SceneObject => ({
  id, label: "Chest", kind: "crate", position: [x, 0, z], size: [1, 1, 1], rotation_y: 0, color: "#fff", accent: "#fff", emissive: 0, parts: { foe }, ...more,
} as SceneObject);
const spell = (element: Element, damage = 20): Spell => ({ id: element, name: element, key: "q", element, way: "throw", aim: "enemy", count: 1, damage, reach: 45, cooldown: 0.1 });
const open: Place = { height: () => 0, open: () => true, way: () => null };

/** A flat field with these enemies. The player stands at the middle and looks along -z. */
function begin(things: SceneObject[], spells: Spell[] = [], place = open) {
  const quiet = () => {}, game = new GameWorld(things, { say: quiet, items: quiet, win: quiet, sendPlayer: quiet, trouble: quiet }), fight = new Fight(game, spells, place, quiet);
  const happened: Happening[] = [], player = { x: 0, y: 0, z: 0, on: null }, look: Look = { from: [0, 1.6, 0], way: [0, 0, -1] };
  /** Goes on for that long, or until something is so. Gives how long that took. */
  const run = (seconds: number, each: (time: number) => unknown = () => false) => {
    for (let t = 0; t < seconds; t += 1 / 60) {
      if (each(t)) return t;
      game.update(1 / 60, player);
      look.from = [player.x, 1.6, player.z];
      fight.update(1 / 60, player, look);
      happened.push(...fight.happened);
    }
    return Infinity;
  };
  const foe = (i = 0) => fight.foes[i].foe, away = (i = 0) => Math.hypot(foe(i).x - player.x, foe(i).z - player.z);
  return { game, fight, player, look, happened, run, foe, away, hurt: () => 100 - fight.player.health, count: (what: Happening["what"]) => happened.filter((event) => event.what === what).length };
}

describe("an enemy made of anything", () => {
  it("comes for the player and strikes, however small it is", () => {
    const all = begin([chest("a", 0, -9)]);
    all.run(12);
    expect(all.count("notices")).toBe(1);
    expect(all.count("swings")).toBeGreaterThan(0);
    expect(all.hurt()).toBeGreaterThanOrEqual(18);
    // It stands beside whom it strikes, not inside them.
    expect(all.away()).toBeGreaterThan(0.5);
  });

  it("floats, flies and crawls", () => {
    const high = (moves: FoePart["moves"]) => { const all = begin([chest("a", 0, -18, { moves })]); all.run(2); return all.foe().y; };
    expect(high("walk")).toBe(0);
    expect(high("crawl")).toBe(0);
    expect(high("float")).toBeCloseTo(0.35, 1);
    expect(high("fly")).toBeCloseTo(3.1, 1);
    // Whoever flies comes down for a blow, and goes up again.
    const all = begin([chest("a", 0, -6, { moves: "fly" })]);
    let low = 9;
    all.run(8, () => { low = Math.min(low, all.foe().y); });
    expect(low).toBeLessThan(0.8);
    expect(all.hurt()).toBeGreaterThan(0);
  });

  it("flies over what the others walk around", () => {
    // A wall across the field, with a gap far to the right.
    const wall: Place = { height: () => 0, open: (_, z) => Math.abs(z + 5) > 0.6, way: () => null };
    const walks = begin([chest("a", 0, -10)], [], wall), flies = begin([chest("a", 0, -10, { moves: "fly" })], [], wall);
    walks.run(10);
    flies.run(10);
    expect(walks.foe().z).toBeLessThan(-5);
    expect(flies.foe().z).toBeGreaterThan(-4.5);
  });

  it("runs at the player, and misses whoever steps aside", () => {
    const charge: FoePart = { attacks: [{ how: "charge" }] }, stays = begin([chest("a", 0, -9, charge)]);
    stays.run(4);
    expect(stays.hurt()).toBeGreaterThanOrEqual(18);
    const steps = begin([chest("a", 0, -9, charge)]);
    steps.run(5, () => {
      // Away to the side as soon as it runs.
      if (steps.foe().ran > 0.05 && steps.player.x < 3) steps.player.x += 0.12;
      return steps.foe().doing !== "strike" && steps.foe().ran > 0;
    });
    expect(steps.foe().ran).toBeGreaterThan(0.3);
    expect(steps.hurt()).toBe(0);
  });

  it("shoots arrows that fly flat, and stick in the ground behind whoever they miss", () => {
    const archer: FoePart = { attacks: [{ how: "throw", thrown: "arrow" }] }, stays = begin([chest("a", 0, -14, archer)]);
    let high = 0;
    stays.run(2.2, () => { for (const { at, arrow } of stays.fight.stones) { expect(arrow).toBe(true); high = Math.max(high, at[1]); } });
    expect(stays.count("flies")).toBe(1);
    expect(stays.hurt()).toBeCloseTo(18);
    expect(high).toBeLessThan(2);
    const moves = begin([chest("a", 0, -14, archer)]);
    moves.run(2.2, () => { if (moves.fight.stones.length) moves.player.x += 0.09; });
    expect(moves.hurt()).toBe(0);
    const [crash] = moves.happened.filter((event) => event.what === "crashes");
    expect("stone" in crash && crash.stone.at[1]).toBeCloseTo(0, 1);
    expect("stone" in crash && crash.stone.at[2]).toBeGreaterThan(1);
  });

  it("comes in a pack that circles whoever it hunts, and nobody walks into another", () => {
    const wolf: FoePart = { health: 110, speed: 4.6, keeps: 7, attacks: [{ how: "strike" }] }, pack = begin([[-2, -12], [0, -13], [2, -12]].map(([x, z], i) => chest(`w${i}`, x, z, wolf, { size: [0.45, 0.95, 1.6], prop_kind: "creature" })));
    let closest = Infinity;
    const sides = new Set<number>();
    pack.run(14, (time) => {
      for (const [a, b] of [[0, 1], [0, 2], [1, 2]]) closest = Math.min(closest, Math.hypot(pack.foe(a).x - pack.foe(b).x, pack.foe(a).z - pack.foe(b).z));
      if (time > 4) for (const i of [0, 1, 2]) sides.add(Math.round(Math.atan2(pack.foe(i).x, pack.foe(i).z) / (Math.PI / 4)));
    });
    expect(closest).toBeGreaterThan(0.78);
    expect(sides.size).toBeGreaterThan(4);
  });

  it("throws stones from afar, where the player was", () => {
    const thrower: FoePart = { attacks: [{ how: "throw" }] }, stays = begin([chest("a", 0, -12, thrower)]);
    let stones = 0;
    stays.run(3, () => { stones = Math.max(stones, stays.fight.stones.length); });
    expect(stones).toBe(1);
    expect(stays.count("crashes")).toBe(1);
    expect(stays.hurt()).toBeCloseTo(18);
    // It has no reason to come closer.
    expect(stays.foe().z).toBeLessThan(-FROM.throw[0]);
    const moves = begin([chest("a", 0, -12, thrower)]);
    moves.run(3, () => { if (moves.fight.stones.length) moves.player.x += 0.05; });
    expect(moves.count("crashes")).toBe(1);
    expect(moves.hurt()).toBe(0);
    // Nothing stays in the air, or on the list.
    expect(moves.fight.stones).toHaveLength(0);
  });

  it("breathes fire from its mouth when it is an animal, and from its hands when it isn't", () => {
    const from = (size: [number, number, number]) => {
      const all = begin([chest("a", 0, -14, { strength: 0, attacks: [{ how: "cast", element: "fire" }] }, { kind: "prop", prop_kind: "creature", size })]);
      all.run(6, () => all.fight.casts.some(({ bolts }) => bolts.some(({ state }) => state === "forms")));
      const { foe } = all.fight.foes[0], bolt = all.fight.casts[0].bolts.find(({ state }) => state === "forms")!;
      return [(bolt.at[2] - foe.z) * Math.cos(foe.turn) + (bolt.at[0] - foe.x) * Math.sin(foe.turn), bolt.at[1]];
    };
    const [ahead, high] = from([2.4, 3.4, 7.6]);
    expect(ahead).toBeGreaterThan(3);
    expect(high).toBeGreaterThan(2.4);
    expect(from([1.5, 2.4, 1.1])[0]).toBeLessThan(1.6);
  });
  it.each(["fire", "ice", "lightning"] as const)("casts %s at the player, who can walk away from it", (element) => {
    const caster: FoePart = { attacks: [{ how: "cast", element }] }, stays = begin([chest("a", 0, -12, caster)], [spell("ice")]);
    stays.run(4);
    expect(stays.fight.casts.every(({ by }) => by)).toBe(true);
    expect(stays.count("cast")).toBeGreaterThan(0);
    expect(stays.hurt()).toBeGreaterThan(9);
    expect(stays.hurt()).toBeLessThan(40);
    // The caster doesn't hurt itself, and the player's own spell was never in use.
    expect(stays.foe().health).toBe(stays.foe().full);
    expect(stays.fight.waits.size).toBe(0);
    const walks = begin([chest("a", 0, -12, caster)]);
    walks.run(4, (time) => { if (time > 0.5) walks.player.x += 5 / 60; });
    expect(walks.hurt()).toBeLessThan(stays.hurt());
  });

  it("keeps away from somebody who comes too close when it only fights from afar", () => {
    const all = begin([chest("a", 0, -2.2, { attacks: [{ how: "throw" }] })]);
    all.run(3);
    expect(all.away()).toBeGreaterThan(3.4);
  });

  it("circles whoever it fights, as far away as it likes to be, and looks at them", () => {
    const all = begin([chest("a", 0, -20, { keeps: 9, speed: 2.6, moves: "float", strength: 0, attacks: [{ how: "cast" }] })]), far: number[] = [], sides = new Set<number>();
    let went = 0, before = [0, -20];
    all.run(40, (time) => {
      const foe = all.foe();
      if (time > 12) { far.push(all.away()); went += Math.hypot(foe.x - before[0], foe.z - before[1]); sides.add(Math.round(Math.atan2(foe.x, foe.z) * 2)); if (foe.doing === "walk") expect(Math.cos(foe.turn - Math.atan2(-foe.x, -foe.z))).toBeGreaterThan(0.8); }
      before = [foe.x, foe.z];
    });
    expect(Math.min(...far)).toBeGreaterThan(6.5);
    expect(Math.max(...far)).toBeLessThan(11.5);
    expect(went).toBeGreaterThan(15);
    expect(sides.size).toBeGreaterThan(3);
    expect(all.count("cast")).toBeGreaterThan(4);
    // Somebody who comes close drives it away.
    const close = begin([chest("a", 0, -4, { keeps: 9, speed: 2.6, attacks: [{ how: "throw" }] })]);
    close.run(8);
    expect(close.away()).toBeGreaterThan(7);
  });

  it("turns round where it can't go on", () => {
    // A wall on its right, all the way.
    const wall: Place = { height: () => 0, open: (x) => x < 2, way: () => null }, all = begin([chest("a", 0, -9, { keeps: 9, attacks: [{ how: "throw" }] })], [], wall);
    let right = -9;
    all.run(25, () => { right = Math.max(right, all.foe().x); });
    expect(right).toBeLessThan(2);
    expect(all.foe().x).not.toBeCloseTo(right, 1);
  });

  it("colours its spell", () => {
    const all = begin([chest("a", 0, -9, { attacks: [{ how: "cast", color: "#63d2ff" }] })]);
    all.run(3, () => all.fight.casts.length);
    expect(all.fight.casts[0].spell.look).toMatchObject({ color: "#63d2ff", size: 1 });
  });

  it("does all that it can do, and likes the first best", () => {
    const all = begin([chest("a", 0, -12, { strength: 0, attacks: [{ how: "throw" }, { how: "cast" }] })]), used = new Map<string, number>();
    let before = all.foe().doing;
    all.run(60, () => { const { doing, attack } = all.foe(); if (doing === "strike" && before !== doing) used.set(attack.how, (used.get(attack.how) ?? 0) + 1); before = doing; });
    expect([...used.keys()].sort()).toEqual(["cast", "throw"]);
    expect(used.get("throw")!).toBeGreaterThan(used.get("cast")!);
  });
});

describe("what an enemy sees and hears", () => {
  const blind: FoePart = { notice: 0, hears: 12 };

  it("doesn't find somebody who stands still when it's blind", () => {
    const all = begin([chest("a", 0, -6, blind)]);
    all.run(6);
    expect(all.foe().awake).toBe(false);
    expect(all.foe().z).toBe(-6);
    // A few steps give the player away.
    all.run(1, () => { all.player.x += 1.4 / 60; });
    expect(all.foe().awake).toBe(true);
  });

  it("goes to where it last heard them, and loses them there", () => {
    const all = begin([chest("a", 0, -8, { ...blind, speed: 3 })]);
    all.run(0.6, () => { all.player.x += 2 / 60; });
    expect(all.foe().awake).toBe(true);
    const { x, z } = all.foe().heard!;
    // The player is gone from there without a sound.
    Object.assign(all.player, { x: 30, z: 30 });
    all.run(0.2);
    all.foe().heard = { x, z, ago: 0 };
    all.run(8);
    expect(all.foe().awake).toBe(false);
    expect(Math.hypot(all.foe().x - x, all.foe().z - z)).toBeLessThan(2.5);
  });

  it("hears a run from further away than a walk, and a deaf one hears neither", () => {
    const wakes = (foe: FoePart, far: number, pace: number) => { const all = begin([chest("a", 0, -far, foe)]); all.run(0.8, (time) => { all.player.x += pace / 60 * (time % 0.4 < 0.2 ? 1 : -1); }); return all.foe().awake; };
    expect(wakes(blind, 16, 1.8)).toBe(false);
    expect(wakes(blind, 16, 6)).toBe(true);
    expect(wakes({ notice: 0, hears: 0 }, 3, 6)).toBe(false);
  });

  it("hears a spell", () => {
    const all = begin([chest("a", 0, -20, blind)], [spell("fire")]);
    all.run(0.5);
    all.fight.cast("q", all.look);
    all.run(0.3);
    expect(all.foe().awake).toBe(true);
  });
});

describe("what hurts an enemy", () => {
  const takes = (foe: FoePart, element: Element) => {
    const all = begin([chest("a", 0, -8, { notice: 0.5, ...foe })], [spell(element)]);
    all.run(0.1);
    all.fight.cast("q", all.look);
    all.run(2.5, () => all.foe().health < all.foe().full);
    return all.foe().full - all.foe().health;
  };

  it("counts twice against somebody who is weak to it, and hardly against somebody tough", () => {
    expect(takes({}, "ice")).toBeCloseTo(20);
    expect(takes({ weak: ["ice"] }, "ice")).toBeCloseTo(40);
    expect(takes({ tough: ["ice"] }, "ice")).toBeCloseTo(7);
    expect(takes({ weak: ["ice"] }, "lightning")).toBeCloseTo(20);
  });
});

describe("a body without joints", () => {
  it.each(["walk", "float", "fly", "crawl"] as const)("moves when it %ss, and every pose is whole", (moves) => {
    const all = begin([chest("a", 0, -14, { moves, attacks: [{ how: "charge" }, { how: "throw" }, { how: "strike" }] })]), poses = new Set<string>();
    all.run(9, () => {
      const { middle, turned } = all.fight.foes[0].live.fallen ?? { middle: [0], turned: [1] };
      expect([...middle, ...turned].every(Number.isFinite)).toBe(true);
      expect(Math.hypot(...turned)).toBeCloseTo(1, 4);
      poses.add(turned.map((value) => value.toFixed(2)).join());
    });
    expect(poses.size).toBeGreaterThan(20);
  });

  it("falls over when it's beaten, and is gone in the end", () => {
    const all = begin([chest("a", 0, -6)]);
    all.run(0.5);
    const { foe, live } = all.fight.foes[0];
    foe.health = 0;
    foe.begin("beaten");
    all.run(1.5);
    // Up is no longer up.
    const [x, , z] = live.fallen!.turned;
    expect(1 - 2 * (x * x + z * z)).toBeLessThan(0.3);
    all.run(LIES);
    expect(live.shown).toBe(false);
  });

  it("holds still while it's frozen", () => {
    const all = begin([chest("a", 0, -14, { moves: "float" })]), { foe } = all.fight.foes[0], puppet = new Puppet(foe);
    all.run(1);
    foe.frozen = 2;
    foe.begin("rest");
    for (let i = 0; i < 120; i++) puppet.step(1 / 60);
    const first = puppet.step(1 / 60);
    expect(puppet.step(1 / 60)).toEqual(first);
  });
});

it("leaves the golem and people to those who draw them", () => {
  const stiff = (more: Partial<SceneObject>) => begin([chest("a", 0, -9, {}, more)]).foe().stiff;
  // A golem whose model somebody changed has no joints any more.
  expect(stiff({ prop_kind: "golem", asset: { archetype: "own_model" } as SceneObject["asset"] })).toBe(true);
  expect([stiff({}), stiff({ prop_kind: "golem" }), stiff({ prop_kind: "wraith" }), stiff({ kind: "person" })]).toEqual([true, false, false, false]);
  expect(Object.values(ATTACKS).every(({ lands, over }) => lands < over)).toBe(true);
});
