import { describe, expect, it } from "vitest";
import type { SceneObject } from "../../types";
import { awake, Butterflies, Flock, FLUTTER, gustAt, LEAF_REACH, Leaves, treesOf, type Day, type Nature, type Tree } from "./flight";

/** The same numbers every time. */
function dice(seed: number) {
  let a = seed;
  return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const ground = (x: number, z: number) => Math.sin(x * 0.1) * 1.5 + z * 0.02;
const tree = (x: number, z: number, more: Partial<Tree> = {}): Tree => ({ x, z, foot: ground(x, z), high: 11, wide: 9, leafy: true, ...more });
const nature: Nature = { trees: [tree(12, -8), tree(-18, 10), tree(30, 25), tree(-6, -28, { leafy: false })], ground, water: () => -1e4, meadow: (x) => x > -12 };
const eye = { x: 0, z: 0 }, way = { x: 0.8, z: 0.6 };
const fair: Day = { sun: 12, rain: 0, snow: 0, cloud: 0.2, white: 0, wind: 0.35 };

describe("who is about", () => {
  it("is everybody on a fair morning, and nobody in rain, in the snow or at night", () => {
    const morning = awake(fair);
    for (const much of Object.values(morning)) expect(much).toBeGreaterThan(0.5);
    for (const much of Object.values(awake({ ...fair, rain: 0.6 }))) expect(much).toBe(0);
    for (const much of Object.values(awake({ ...fair, snow: 0.6, white: 1 }))) expect(much).toBe(0);
    const night = awake({ ...fair, sun: -20 });
    expect([night.seeds, night.butterflies, night.birds]).toEqual([0, 0, 0]);
    expect(awake({ ...fair, white: 1 }).leaves).toBe(0);
  });

  it("changes with the hour: seeds shine in a low sun, and butterflies want a warm one", () => {
    expect(awake({ ...fair, sun: 8 }).seeds).toBeGreaterThan(awake({ ...fair, sun: 60 }).seeds * 2);
    expect(awake({ ...fair, sun: 3 }).butterflies).toBe(0);
    expect(awake({ ...fair, sun: 50 }).butterflies).toBeGreaterThan(0.9);
    expect(awake({ ...fair, sun: 50, wind: 1 }).butterflies).toBe(0);
  });

  it("knows which trees have leaves to lose", () => {
    const object = (species: string, high: number, kind = "tree") => ({ kind, species, position: [3, 0, 4], size: [6, high, 7] }) as unknown as SceneObject;
    const trees = treesOf({ objects: [object("broadleaf", 9), object("pine", 14), object("palm", 8), object("dead", 8), object("broadleaf", 1.2), object("house", 8, "building")] }, ground);
    expect(trees.map(({ leafy }) => leafy)).toEqual([true, false, false, false]);
    expect(trees[0]).toMatchObject({ x: 3, z: 4, high: 9, wide: 7, foot: ground(3, 4) });
  });
});

describe("leaves that come loose", () => {
  const blown = (gust: number, seconds: number) => {
    const leaves = new Leaves(60, dice(3));
    let loose = 0;
    for (let t = 0; t < seconds; t += 1 / 30) {
      const before = leaves.all.map(({ state }) => state);
      leaves.step(1 / 30, nature, eye, 1, gust, way);
      leaves.all.forEach((leaf, i) => { if (before[i] === "holds" && leaf.state === "falls") loose++; });
    }
    return { leaves, loose };
  };

  it("fall faster the harder it blows, out of a crown and never out of a fir", () => {
    expect(blown(0.9, 6).loose).toBeGreaterThan(blown(0, 6).loose * 3);
    for (const leaf of blown(0.9, 2.5).leaves.all) if (leaf.state === "falls" && leaf.age < 0.2) {
      const from = nature.trees.filter(({ leafy }) => leafy).find(({ x, z, wide }) => Math.hypot(leaf.x - x, leaf.z - z) < wide * 0.6)!;
      expect(from).toBeDefined();
      expect(leaf.y).toBeGreaterThan(from.foot + from.high * 0.25);
      expect(leaf.y).toBeLessThan(from.foot + from.high);
    }
  });

  it("are in the air at any time, and more of them in a gust", () => {
    const up = (gust: number) => blown(gust, 60).leaves.all.filter(({ state }) => state === "falls").length;
    expect(up(0)).toBeGreaterThan(5);
    expect(up(0.8)).toBeGreaterThan(up(0) * 1.3);
  });

  it("swing down, come to lie on the ground or the water, and go again", () => {
    const { leaves } = blown(0.4, 30), lying = leaves.all.filter(({ state }) => state === "lies");
    expect(lying.length).toBeGreaterThan(8);
    for (const leaf of lying) { expect(leaf.y).toBeCloseTo(ground(leaf.x, leaf.z) + 0.012, 1); expect(Math.hypot(leaf.x, leaf.z)).toBeLessThan(LEAF_REACH * 1.9); }
    const wet = new Leaves(20, dice(4)), lake = { ...nature, water: () => 2 };
    for (let t = 0; t < 30; t += 1 / 30) wet.step(1 / 30, lake, eye, 1, 0.5, way);
    for (const leaf of wet.all.filter(({ state }) => state === "lies")) expect(leaf.y).toBeCloseTo(Math.max(2, ground(leaf.x, leaf.z)) + 0.012, 1);
  });

  it("show up and go without a jump", () => {
    const leaves = new Leaves(40, dice(5)), last = leaves.all.map(() => 0);
    for (let t = 0; t < 60; t += 1 / 30) {
      leaves.step(1 / 30, nature, eye, 1, gustAt(t, 0.5), way);
      leaves.all.forEach((leaf, i) => { const now = Leaves.shown(leaf); expect(Math.abs(now - last[i])).toBeLessThan(0.3); last[i] = now; });
    }
  });
});

describe("butterflies", () => {
  it("go from flower to flower near you, sit on them, and keep off what isn't a meadow", () => {
    const all = new Butterflies(8, dice(6)), rested = new Set<number>();
    let worst = 0;
    for (let t = 0; t < 90; t += 1 / 30) {
      const before = all.all.map(({ x, y, z }) => [x, y, z]);
      all.step(1 / 30, nature, eye, null, 1, 0.3);
      all.all.forEach((one, i) => {
        if (one.state === "rests") { rested.add(i); expect(nature.meadow(one.x, one.z)).toBe(true); expect(one.y - ground(one.x, one.z)).toBeLessThan(0.55); }
        expect(one.y).toBeGreaterThan(ground(one.x, one.z) + 0.05);
        expect(Math.hypot(one.x, one.z)).toBeLessThan(FLUTTER * 1.7);
        if (Number.isFinite(before[i][0]) && one.shown > 0.1) worst = Math.max(worst, Math.hypot(one.x - before[i][0], one.y - before[i][1], one.z - before[i][2]));
      });
    }
    expect(rested.size).toBeGreaterThan(5);
    expect(worst).toBeLessThan(0.2);
  });

  it("choose blossoms that are known to stand there", () => {
    const flowers = [[4, 3, 0.4], [6, 1, 0.3], [3, 6, 0.35]].map(([x, z, high]) => ({ x, y: ground(x, z) + high, z, foot: [x, z] as [number, number], swing: high })), all = new Butterflies(3, dice(7)), at = new Set<string>();
    for (let t = 0; t < 60; t += 1 / 30) {
      all.step(1 / 30, nature, eye, null, 1, 0.2, flowers);
      for (const one of all.all) if (one.state === "rests" && one.age > 0) { at.add(`${one.x},${one.z}`); expect(one.held).toBe(1); }
    }
    expect(at.size).toBeGreaterThan(1);
    for (const one of at) expect(flowers.map(({ x, z }) => `${x},${z}`)).toContain(one);
  });

  it("fly up when somebody comes too close, and go home one by one", () => {
    const all = new Butterflies(6, dice(8));
    let t = 0;
    while (!all.all.some(({ state, age }) => state === "rests" && age < 0.5) && t < 60) { all.step(1 / 30, nature, eye, null, 1, 0.2); t += 1 / 30; }
    const sits = all.all.find(({ state }) => state === "rests")!;
    all.step(1 / 30, nature, eye, { x: sits.x + 0.4, z: sits.z }, 1, 0.2);
    expect(sits.state).toBe("flies");
    for (let s = 0; s < 3; s += 1 / 30) all.step(1 / 30, nature, eye, null, 0, 0.2);
    expect(all.all.every(({ shown }) => shown === 0)).toBe(true);
  });
});

describe("a flock of birds", () => {
  const until = (flock: Flock, state: Flock["state"], most = 240, calm = true) => {
    for (let t = 0; t < most; t += 1 / 30) { flock.step(1 / 30, nature, eye, null, calm); if (flock.state === state) return t; }
    throw new Error(`they never came to the state ${state}`);
  };

  it("crosses the sky together, well above the land, without a jump", () => {
    const flock = new Flock(7, dice(9));
    let worst = 0;
    for (let t = 0; t < 8; t += 1 / 30) {
      const before = flock.birds.map(({ x, y, z }) => [x, y, z]);
      flock.step(1 / 30, nature, eye, null, true);
      if (t > 0) flock.birds.forEach((bird, i) => { worst = Math.max(worst, Math.hypot(bird.x - before[i][0], bird.y - before[i][1], bird.z - before[i][2])); });
      for (const bird of flock.birds) { expect(bird.y).toBeGreaterThan(ground(bird.x, bird.z) + 6); expect(Math.hypot(bird.x - flock.birds[0].x, bird.z - flock.birds[0].z)).toBeLessThan(18); }
    }
    expect(worst).toBeLessThan(0.6);
    expect(new Set(flock.birds.map(({ beat }) => beat.toFixed(1))).size).toBeGreaterThan(4);
  });

  it("comes down into a tree, sits there with folded wings, and flies on", () => {
    const flock = new Flock(5, dice(10));
    until(flock, "lands");
    until(flock, "sits", 40);
    for (const bird of flock.birds) {
      const on = nature.trees.find(({ x, z, wide }) => Math.hypot(bird.x - x, bird.z - z) < wide * 0.5)!;
      expect(on).toBeDefined();
      expect(bird.y).toBeGreaterThan(on.foot + on.high * 0.6);
      expect(bird.folded).toBe(1);
    }
    until(flock, "flies", 60);
  });

  it("is up and away when somebody comes near, and leaves before the rain", () => {
    const flock = new Flock(5, dice(11));
    until(flock, "sits");
    const { x, y, z } = flock.birds[0];
    flock.step(1 / 30, nature, eye, { x: x + 3, y: y - 4, z }, true);
    expect(flock.state).toBe("flies");
    let seen = true;
    for (let t = 0; t < 90 && seen; t += 1 / 30) seen = flock.step(1 / 30, nature, eye, null, false);
    expect(seen).toBe(false);
    expect(flock.step(1 / 30, nature, eye, null, false)).toBe(false);
    expect(flock.step(1 / 30, nature, eye, null, true)).toBe(true);
  });
});
