import { describe, expect, it } from "vitest";
import { inWords } from "../lib/spellKeys";
import { FALLING, layOut, lengthOf, moveBolt, MOVES, movesOf, type Caster, type Moves, type Spell, type V3 } from "./spells";

const caster: Caster = { x: 0, y: 0, z: 0, ahead: { x: 0, z: -1 } }, goal: V3 = [0, 1.5, -10];
const spell = (moves: Moves | undefined, more: Partial<Spell> = {}) => ({ element: "ice" as const, way: "throw" as const, count: 12, moves, ...more });
/** Every place that each of them comes through, from its first moment to the last. */
function paths(what: ReturnType<typeof spell>, target = goal) {
  const bolts = layOut(what, 5), seen = bolts.map(() => [] as Array<{ time: number; at: V3; way: V3; state: string }>);
  for (let time = 0; time < 6; time += 1 / 120) bolts.forEach((bolt, i) => {
    moveBolt(bolt, what, time, caster, target, 0);
    if (bolt.state !== "waits" && seen[i].at(-1)?.state !== "landed") seen[i].push({ time, at: [...bolt.at], way: [...bolt.way], state: bolt.state });
  });
  return { bolts, seen };
}
const apart = (a: V3, b: V3) => lengthOf([a[0] - b[0], a[1] - b[1], a[2] - b[2]]);

describe("how a spell gets to its enemy", () => {
  const ways = [...MOVES.map((moves) => [moves, "throw"] as const), ...FALLING.map((moves) => [moves, "fall"] as const)];

  it.each(ways)("brings every one of them there without a jump: %s, %s", (moves, way) => {
    for (const count of [1, 12, 37]) {
      const { bolts, seen } = paths(spell(moves, { way, count }));
      expect(bolts.every(({ state }) => state === "landed")).toBe(true);
      for (const path of seen) {
        expect(apart(path.at(-1)!.at, goal)).toBeLessThan(0.001);
        // Nothing flies faster than 120 metres a second, so a step longer than a metre would be a jump.
        for (let i = 1; i < path.length; i++) expect(apart(path[i].at, path[i - 1].at)).toBeLessThan(1);
        for (const { at, way: points } of path) {
          expect(at.every(Number.isFinite)).toBe(true);
          expect(lengthOf(points)).toBeCloseTo(1, 3);
        }
      }
    }
  });

  const when = (moves: Moves | undefined, more: Partial<Spell> = {}) => paths(spell(moves, more)).seen.map((path) => path.at(-1)!.time).sort((a, b) => a - b);
  const waiting = (moves: Moves | undefined, more: Partial<Spell> = {}) => paths(spell(moves, more)).seen.map((path) => path.filter(({ state }) => state === "forms").at(-1)!.at);

  it("sends a stream one by one, and a row at the same moment", () => {
    const stream = when("stream"), row = when("row");
    for (let i = 1; i < stream.length; i++) expect(stream[i] - stream[i - 1]).toBeGreaterThan(0.03);
    expect(row.at(-1)! - row[0]).toBeLessThan(0.15);
  });

  it("stands all around the enemy, or in the ground under it", () => {
    const ring = waiting("around"), turns = ring.map(([x, , z]) => Math.atan2(x - goal[0], z - goal[2])).sort((a, b) => a - b);
    for (const [x, , z] of ring) expect(Math.hypot(x - goal[0], z - goal[2])).toBeGreaterThan(2.5);
    for (let i = 1; i < turns.length; i++) expect(turns[i] - turns[i - 1]).toBeLessThan(1);
    for (const [x, y, z] of waiting("rise")) {
      expect(y).toBeLessThan(0);
      expect(Math.hypot(x - goal[0], z - goal[2])).toBeLessThan(1.6);
    }
  });

  it("goes high in an arc, far out in a swarm, and around one line in a spiral", () => {
    const most = (moves: Moves | undefined, part: 0 | 1) => Math.max(...paths(spell(moves)).seen.flat().filter(({ state }) => state === "flies").map(({ at }) => Math.abs(at[part])));
    expect(most("lob", 1)).toBeGreaterThan(most(undefined, 1) + 2);
    expect(most("swarm", 0)).toBeGreaterThan(most(undefined, 0) + 0.8);
    const [one] = paths(spell("drill")).seen, sides = one.filter(({ state }) => state === "flies").map(({ at }) => Math.sign(at[0]));
    expect(new Set(sides).size).toBeGreaterThan(1);
  });

  it("lets nothing fall from the sky out of the ground, and says how each goes", () => {
    expect(movesOf({ way: "fall", moves: "rise" })).toBeNull();
    expect(movesOf({ way: "throw", moves: "fan" })).toBeNull();
    expect(inWords({ element: "ice", count: 12, way: "throw", moves: "around" })).toBe("12 ice shards from all around the enemy");
    expect(inWords({ element: "fire", count: 3, way: "fall", moves: "stream" })).toBe("3 fireballs from the sky, one after the other");
    expect(inWords({ element: "fire", count: 3, way: "fall" })).toBe("3 fireballs from the sky");
  });
});
