import { describe, expect, it } from "vitest";
import { PLAIN_LOOK, type Element, type Spell } from "../../engine/spells";
import type { FoePart } from "../../engine/parts";
import type { SceneObject } from "../../types";
import { allHere, Duel, farFor, Round, shownHere } from "./practice";

const spell = (element: Element, more: Partial<Spell> = {}): Spell => ({ id: "a", name: "x", key: "r", element, way: "throw", aim: "enemy", count: 5, damage: 200, reach: 4, cooldown: 60, ...more });
/** Lets a round run, and counts what happens. */
function run(round: Round, seconds: number) {
  const happened: Record<string, number> = {};
  for (let t = 0; t < seconds; t += 1 / 60) {
    round.step(1 / 60);
    for (const { what } of round.fight.happened) happened[what] = (happened[what] ?? 0) + 1;
  }
  return happened;
}

const enemy = (prop_kind: string, foe: FoePart, size: [number, number, number] = [2, 3, 2]) =>
  ({ id: "a", name: "Foe", kind: "custom", prop_kind, position: [9, 0, 9], size, color: "#8d9196", accent: "#ff8a3c", parts: { foe } }) as unknown as SceneObject;

describe("the practice ground of an enemy", () => {
  it.each([
    ["golem", enemy("golem", {}), "swings", 2],
    ["golem that throws", enemy("golem", { attacks: [{ how: "throw" }] }), "crashes", 2],
    ["blind one that casts", enemy("golem", { notice: 0, attacks: [{ how: "cast", element: "fire" }] }), "lands", 1],
    ["tall one", enemy("golem", {}, [5, 8, 5]), "swings", 1],
    ["wraith", enemy("wraith", { keeps: 10, moves: "float", attacks: [{ how: "cast", element: "fire" }] }), "lands", 2],
  ])("lets a %s fight again and again, with nobody hurt and nobody gone", (_, thing, what, least) => {
    const round = new Duel(thing), happened: Record<string, number> = {}, [{ foe }] = round.fight.foes, sides = new Set<number>();
    let out = 0;
    for (let t = 0; t < 24; t += 1 / 60) {
      round.step(1 / 60);
      for (const each of round.fight.happened) happened[each.what] = (happened[each.what] ?? 0) + 1;
      out = Math.max(out, Math.hypot(foe.x, foe.z));
      sides.add(Math.sign(Math.sin(foe.turn)));
    }
    expect(happened[what] ?? 0).toBeGreaterThanOrEqual(least);
    expect(foe.beaten).toBe(false);
    // It stays where the camera looks, and turns around to the other side now and then.
    expect(out).toBeLessThan(round.wide + round.tall);
    expect(sides.size).toBeGreaterThan(1);
  });
});

describe("the practice ground of a spell", () => {
  it.each([["ice", {}], ["fire", { way: "fall" }], ["lightning", { way: "fall", count: 3 }], ["stone", { count: 6 }], ["ghost", { count: 1, tall: 6 }], ["fire", { aim: "look" }]] as const)(
    "casts %s again and again, whatever its reach, wait and strength are", (element, more) => {
      const round = new Round(spell(element, more)), happened = run(round, 16), [{ foe }] = round.fight.foes;
      expect(happened.cast).toBeGreaterThanOrEqual(2);
      expect(happened.lands).toBeGreaterThanOrEqual(2);
      expect(happened.falls).toBeUndefined();
      expect(happened.swings).toBeUndefined();
      expect(foe.beaten).toBe(false);
    });

  it("has room for dark glass when all of a spell is shown, and casts it again", () => {
    const field = { long: 200, wide: 8, high: 5, darkness: 0.7, stays: 60, blinds: true, form: "hall" as const }, shown = allHere(spell("dark", { field, more: [{ element: "ice", way: "throw", count: 3, damage: 1 }] }));
    expect(shown.field).toMatchObject({ wide: 8, high: 5, form: "hall" });
    expect(shown.field!.long).toBeLessThan(25);
    expect(shown.more).toHaveLength(1);
    const happened = run(new Round(shown), 16);
    expect(happened.opens).toBeGreaterThanOrEqual(2);
    expect(happened.blinds).toBeGreaterThanOrEqual(2);
  });

  it("shows a new look at once, also in what flies already, and other numbers in the next cast", () => {
    const round = new Round(spell("ice"));
    run(round, 1);
    const [cast] = round.fight.casts, look = { ...PLAIN_LOOK, color: "#00ff00" };
    round.show(spell("ice", { look, count: 9 }));
    expect(cast.spell.look).toBe(look);
    expect(cast.bolts).toHaveLength(5);
    run(round, 4);
    expect(round.fight.casts[0].bolts).toHaveLength(9);
    // And back to how it comes.
    round.show(spell("ice"));
    expect(round.fight.casts[0].spell.look).toBeUndefined();
  });

  it("gives every cast the same golem to hit", () => {
    const round = new Round(spell("fire")), [{ foe }] = round.fight.foes;
    run(round, 20);
    while (round.fight.casts.length) round.step(1 / 60);
    let steps = 0;
    while (!round.fight.casts.length && steps++ < 600) round.step(1 / 60);
    expect(foe.health).toBe(foe.full);
    expect([foe.burning, foe.charred, foe.x, foe.z]).toEqual([0, 0, 0, -round.far]);
  });

  it("makes room for a tall ship, and says when a changed spell needs another place", () => {
    expect(farFor(spell("ghost", { tall: 20 }))).toBeGreaterThan(farFor(spell("ice")) * 3);
    const round = new Round(spell("ghost", { tall: 6 }));
    expect(round.fits(spell("ghost", { tall: 7 }))).toBe(true);
    expect(round.fits(spell("ghost", { tall: 20 }))).toBe(false);
    expect(round.fits(spell("fire"))).toBe(false);
  });

  it("puts the golem where a field of any outline catches it, and walks where one follows the player", () => {
    const field = { darkness: 0.7, stays: 60, blinds: true }, sizes = { wall: [12, 1.5, 4], ring: [12, 2, 3], dome: [12, 2, 6], cone: [14, 12, 4], path: [30, 3, 2], line: [18, 2.5, 3] } as const;
    for (const outline of ["ring", "dome", "cone", "path", "line"] as const) for (const at of outline === "dome" ? ["aim", undefined] as const : [undefined]) {
      const [long, wide, high] = sizes[outline], shown = shownHere(spell("fire", { count: 1, damage: 9, field: { ...field, long, wide, high, outline, at } })), round = new Round(shown);
      let least = Infinity;
      for (let t = 0; t < 6; t += 1 / 60) { round.step(1 / 60); least = Math.min(least, round.fight.foes[0].foe.health); }
      expect(least, `${outline} ${at}`).toBeLessThan(1e9);
    }
    const changed = spell("fire", { field: { ...field, long: 12, wide: 2, high: 3, outline: "ring" } });
    expect(new Round(changed).fits({ ...changed, field: { ...changed.field!, outline: "dome" } })).toBe(false);
  });

  it("casts every part of a spell but its dark glass, and shows what changes about any of them", () => {
    const FIELD = { long: 30, wide: 8, high: 5, darkness: 0.7, stays: 6, blinds: true };
    const fire = { element: "fire", way: "throw", count: 3, damage: 9 } as const, dark = { element: "dark", way: "throw", count: 1, damage: 0, field: FIELD } as const;
    const whole = shownHere({ ...spell("dark", { count: 1, field: FIELD }), more: [{ ...fire, after: 0.5 }, dark] });
    expect([whole.element, whole.more]).toEqual(["fire", []]);
    const two = shownHere({ ...spell("ice"), more: [fire, dark] }), round = new Round(two), happened = run(round, 8);
    expect(happened.cast).toBeGreaterThanOrEqual(4);
    // Another strength goes on here, one more part begins anew.
    expect(round.fits({ ...two, more: [{ ...fire, damage: 20 }] })).toBe(true);
    expect(round.fits({ ...two, more: [fire, fire] })).toBe(false);
    while (!round.fight.casts.some(({ part }) => part === 1)) round.step(1 / 60);
    round.show({ ...two, more: [{ ...fire, look: { ...PLAIN_LOOK, color: "#5dff8a" } }] });
    expect(round.fight.casts.map(({ spell: { look } }) => look?.color)).toEqual([undefined, "#5dff8a"]);
  });
});
