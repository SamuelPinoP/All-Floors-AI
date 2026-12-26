import { beforeAll, describe, expect, it } from "vitest";
import type { Preview, SceneObject } from "../types";
import { groundHeight } from "../viewport/playWorld";
import { advance, standing } from "../viewport/walker";
import { GameWorld, type Host, type PlayerState } from "./gameWorld";
import type { Parts } from "./parts";
import { Physics, TICK, type Ground } from "./physics";
import { loadRapier, type Rapier } from "./rapier";
import { sideOf } from "./tumble";

let rapier: Rapier;
beforeAll(async () => { rapier = await loadRapier(); });

const host: Host = { say() {}, items() {}, win() {}, sendPlayer() {}, trouble(text) { throw new Error(text); } };
const flat = (height = 0, water: number | null = null): Ground => ({ size: 100, resolution: 3, heights: Array(9).fill(height), height: () => height, water: () => water });
const thing = (id: string, position: [number, number, number], size: [number, number, number], parts?: Parts, rotation_y = 0) =>
  ({ id, kind: "prop", label: id, position, size, rotation_y, color: "#fff", parts }) as unknown as SceneObject;
const crate = (id: string, x: number, y: number, z: number, body: Parts["body"] = { weight: 20 }) => thing(id, [x, y, z], [0.8, 0.8, 0.8], { body });
const FAR: PlayerState = { x: 40, y: 0, z: 40, on: null };

function play(objects: SceneObject[], ground = flat()) {
  const game = new GameWorld(objects, host), physics = new Physics(rapier, game, objects, ground);
  const run = (seconds: number, player: (t: number) => PlayerState = () => FAR, frame = TICK) => {
    for (let t = 0; t < seconds - 1e-9; t += frame) { const now = player(t); game.update(frame, now); physics.update(frame, now); }
  };
  return { game, physics, run, at: (id: string) => game.live.get(id)!.object };
}
/** Ten rows of five, on top of each other. */
const wall = () => Array.from({ length: 50 }, (_, i) => crate(`c${i}`, (i % 5) * 0.82 - 1.64, Math.floor(i / 5) * 0.8, 0));
/** The player as they are in the studio, running at the wall and on. Crates stop them until they move. */
function runner(game: GameWorld) {
  const terrain = { resolution: 3, size_m: 100, heights: Array(9).fill(0) };
  let walk = standing(0.1, 5);
  return (): PlayerState => {
    walk = advance(walk, 0, -7.5, false, TICK, { terrain, objects: game.solid, water: { visible: false, level: -99 } } as unknown as Preview);
    return { x: walk.x, y: (walk.floor ?? 0) + walk.jump.height, z: walk.z, on: walk.on ?? null, wish: { x: 0, z: -7.5 } };
  };
}

describe("things with weight", () => {
  it("fall to the ground and lie still", () => {
    const { run, at, game } = play([crate("a", 0, 5, 0)]);
    run(0.5);
    expect(at("a").position[1]).toBeLessThan(4.2);
    expect(at("a").position[1]).toBeGreaterThan(3.2);
    run(4);
    expect(at("a").position[1]).toBeCloseTo(0, 1);
    const { changes } = game.live.get("a")!;
    run(1);
    expect(game.live.get("a")!.changes).toBe(changes);
  });

  it("knock once when they land, harder from higher up", () => {
    const force = (height: number) => {
      const { physics, run } = play([crate("a", 0, height, 0)]), heard: number[] = [];
      physics.onKnock = (_, hard) => heard.push(hard);
      run(4);
      return heard;
    };
    expect(force(0)).toEqual([]);
    expect(force(1).length).toBeGreaterThanOrEqual(1);
    expect(force(1).length).toBeLessThan(5);
    expect(Math.max(...force(6))).toBeGreaterThan(Math.max(...force(1)) * 1.8);
  });

  it("come to rest on a boulder, and roll no further than one", () => {
    const boulder = { foot: [0, -0.5, 0] as [number, number, number], size: [3, 2.5, 3] as [number, number, number], turn: 0 };
    const { run, at } = play([crate("a", 0, 5, 0), thing("b", [-6, 0, 0], [0.6, 0.6, 0.6], { body: { weight: 5, shape: "ball" } })], { ...flat(), lying: [boulder] });
    run(4, (t) => ({ x: Math.min(-3, -8 + t * 4), y: 0, z: 0, on: null }));
    expect(at("a").position[1]).toBeCloseTo(2, 1);
    expect(at("b").position[0]).toBeLessThan(-1.5);
  });

  it("lie on the floor of a building that can be walked into, and on the roof of one that can't", () => {
    const home = { ...thing("home", [0, 0, 0], [8, 6, 8]), kind: "building" } as SceneObject;
    const floor = { foot: [0, -0.2, 0] as [number, number, number], size: [8, 0.5, 8] as [number, number, number], turn: 0 };
    const land = (hollow: boolean) => { const { run, at } = play([home, crate("a", 0, hollow ? 2 : 7, 0)], { ...flat(), hollow: () => hollow ? [floor] : null }); run(3); return at("a").position[1]; };
    expect(land(true)).toBeCloseTo(0.3, 1);
    expect(land(false)).toBeCloseTo(6, 1);
  });

  it("land on the ground that is drawn, on every slope of it", () => {
    const n = 9, size = 40, heights = Array.from({ length: n * n }, (_, i) => Math.sin(i * 12.9898) * 3 + (i % n) * 0.4);
    const terrain = { resolution: n, size_m: size, heights } as unknown as Preview["terrain"];
    const marbles = Array.from({ length: 60 }, (_, i) => thing(`m${i}`, [((i * 7) % 60) / 60 * 34 - 17, 12, ((i * 23) % 60) / 60 * 34 - 17], [0.3, 0.3, 0.3], { body: { weight: 1, shape: "ball" } }));
    const { run, at, physics } = play(marbles, { size, resolution: n, heights, height: (x, z) => groundHeight(terrain, x, z), water: () => null });
    run(TICK);
    for (const { position: [x, , z] } of marbles) expect(physics.landAt(x, z)).toBeCloseTo(groundHeight(terrain, x, z), 2);
    run(6);
    for (const { id } of marbles) {
      const { position: [x, y, z] } = at(id), above = y - groundHeight(terrain, x, z);
      expect(above).toBeGreaterThan(-0.05);
      expect(above).toBeLessThan(0.6);
    }
  });

  it("stand in a stack of 50 until somebody runs into it", () => {
    const quiet = play(wall());
    quiet.run(4);
    expect(quiet.at("c47").position[1]).toBeCloseTo(7.2, 1);
    const { run, at, game } = play(wall());
    run(6, runner(game));
    const fallen = Array.from({ length: 50 }, (_, i) => at(`c${i}`)).filter(({ position }, i) => position[1] < Math.floor(i / 5) * 0.8 - 0.3);
    expect(fallen.length).toBeGreaterThan(9);
    // Nothing sinks into the ground or flies away.
    for (let i = 0; i < 50; i++) { expect(at(`c${i}`).position[1]).toBeGreaterThan(-0.05); expect(Math.hypot(at(`c${i}`).position[0], at(`c${i}`).position[2])).toBeLessThan(25); }
  });

  it("end the same way every time", () => {
    const ends = [0, 1].map(() => { const { run, game } = play(wall()); run(3, runner(game)); return JSON.stringify(game.save()); });
    expect(ends[1]).toBe(ends[0]);
    expect(ends[0].length).toBeGreaterThan(1000);
  });

  it("stay within a frame, also when 200 fall at once", () => {
    const many = Array.from({ length: 200 }, (_, i) => crate(`c${i}`, (i % 8) * 0.9 - 3, 1 + Math.floor(i / 64) * 1.2, (Math.floor(i / 8) % 8) * 0.9 - 3));
    const { run } = play(many);
    const start = performance.now();
    run(3);
    // 180 steps. A frame at 60 a second has 16.7 ms for everything; this is a slow machine's share of it.
    expect((performance.now() - start) / 180).toBeLessThan(8);
  });

  it("are pushed when they are light and stay when they are heavy", () => {
    const wish = { x: 0, z: -4.2 };
    const far = (weight: number) => {
      const { run, at, game } = play([crate("a", 0, 0, 0, { weight })]);
      run(0.2);
      // The player follows the crate, as the walker does.
      let z = 0.9;
      run(2, () => { z = Math.max(at("a").position[2] + 0.8, z - 4.2 * TICK); return { x: 0, y: 0, z, on: null, wish }; });
      expect(game.live.get("a")!.object.position[1]).toBeCloseTo(0, 1);
      return -at("a").position[2];
    };
    expect(far(15)).toBeGreaterThan(4);
    expect(far(60)).toBeGreaterThan(1);
    expect(far(600)).toBeLessThan(0.05);
  });

  it("bounce and roll as much as they are told to", () => {
    const ball = (id: string, x: number, bounce: number) => thing(id, [x, 3, 0], [0.6, 0.6, 0.6], { body: { weight: 2, bounce, shape: "ball" } });
    const { run, at } = play([ball("dead", 0, 0), ball("lively", 5, 0.9)]);
    run(0.9);
    let high = 0, low = 0;
    run(0.8, () => { high = Math.max(high, at("lively").position[1]); low = Math.max(low, at("dead").position[1]); return FAR; });
    expect(high).toBeGreaterThan(1.8);
    expect(low).toBeLessThan(0.2);
  });

  it("ride on lifts, fall when what they lie on goes, and swim", () => {
    const lift = thing("lift", [0, 0, 0], [2, 0.3, 2], { motion: { way: "slide", by: [0, 4, 0], seconds: 2, always: true, wait: 60 } });
    const shelf = thing("shelf", [10, 2, 0], [2, 0.3, 2], { rules: [{ when: "every", seconds: 1, once: true, do: [{ act: "hide" }] }] });
    const { run, at, game } = play([lift, crate("up", 0, 0.3, 0), shelf, crate("down", 10, 2.3, 0)]);
    game.live.get("lift")!.running.get("motion")!.act!({ act: "open" });
    run(0.8);
    expect(at("down").position[1]).toBeCloseTo(2.3, 1);
    run(3);
    expect(at("up").position[1]).toBeCloseTo(4.3, 1);
    expect(at("down").position[1]).toBeCloseTo(0, 1);
    const lake = play([crate("wood", 0, 3, 0, { weight: 200 }), crate("iron", 5, 3, 0, { weight: 2000 })], flat(-4, 0));
    lake.run(8);
    expect(lake.at("wood").position[1]).toBeGreaterThan(-0.8);
    expect(lake.at("wood").position[1]).toBeLessThan(0);
    expect(lake.at("iron").position[1]).toBeCloseTo(-4, 1);
  });

  it("are where they were left in a saved game", () => {
    const plank = () => thing("plank", [0, 0, 0], [0.3, 3, 0.5], { body: { weight: 10 } });
    const { run, at, game } = play([plank(), crate("same", 20, 0, 0)]);
    run(5, (t) => ({ x: 1.5 - t, y: 0, z: 0, on: null, wish: { x: -4, z: 0 } }));
    expect(at("plank").size[1]).toBeLessThan(1);
    const kept = JSON.parse(JSON.stringify(game.save()));
    expect(Object.keys(kept.objects)).toEqual(["plank"]);
    const again = play([plank(), crate("same", 20, 0, 0)]);
    again.game.load(kept);
    again.run(1);
    expect(again.at("plank").position[0]).toBeCloseTo(at("plank").position[0], 1);
    expect(Math.abs(sideOf(again.game.live.get("plank")!.fallen!.turned, 1)[1])).toBeLessThan(0.2);
  });
});
