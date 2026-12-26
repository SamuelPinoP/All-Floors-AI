import { describe, expect, it } from "vitest";
import type { SceneObject } from "../types";
import { GameWorld, type Host } from "./gameWorld";
import type { Parts } from "./parts";

const thing = (id: string, parts?: Parts, change: Partial<SceneObject> = {}): SceneObject => ({
  id, label: id, kind: "prop", category: "Props", position: [0, 0, 0], size: [2, 2, 0.2], rotation_y: 0,
  color: "#fff", accent: "#fff", emissive: 0, parts, ...change,
});
const at = (x: number, z: number, y = 0, on: string | null = null) => ({ x, y, z, on });

function play(...objects: SceneObject[]) {
  const heard: string[] = [];
  const host: Host = {
    say: (text, from) => heard.push(`${from?.label}: ${text}`), items: (taken, total) => heard.push(`${taken}/${total}`),
    win: (text) => heard.push(`won ${text}`), sendPlayer: (to) => heard.push(`sent ${to}`), trouble: (text) => heard.push(`! ${text}`),
    sound: (name, from) => heard.push(`${from.label} ♪ ${name}`),
  };
  const world = new GameWorld(objects, host);
  const run = (seconds: number, player = at(50, 50)) => { for (let t = 0; t < seconds - 1e-9; t += 0.05) world.update(0.05, player); };
  return { world, heard, run };
}

describe("a world that is played", () => {
  it("opens a door when the player comes near and closes it when they leave", () => {
    const { world, run } = play(thing("door", {
      motion: { way: "swing", angle: 90, hinge: "left", seconds: 0.5 },
      rules: [{ when: "near", within: 2, do: [{ act: "open" }] }, { when: "leave", within: 3, do: [{ act: "close" }] }],
    }));
    const door = world.live.get("door")!.object;
    run(1);
    expect(door.position).toEqual([0, 0, 0]);
    run(1, at(0, 1.5));
    // Its left edge stays where it was, and it now points away from the wall.
    expect(door.rotation_y).toBeCloseTo(Math.PI / 2);
    expect(door.position[0]).toBeCloseTo(-1);
    expect(Math.abs(door.position[2])).toBeCloseTo(1);
    run(1, at(0, 20));
    expect(door.position[0]).toBeCloseTo(0);
    expect(door.rotation_y).toBeCloseTo(0);
  });

  it("lets a door creak when it opens and shut with a thud", () => {
    const { heard, run } = play(thing("door", {
      motion: { way: "swing", seconds: 0.5 }, rules: [{ when: "near", within: 2, do: [{ act: "open" }] }, { when: "leave", within: 3, do: [{ act: "close" }] }],
    }));
    run(1);
    expect(heard).toEqual([]);
    run(1, at(0, 1.5));
    expect(heard).toEqual(["door ♪ door_open"]);
    run(1, at(0, 20));
    expect(heard).toEqual(["door ♪ door_open", "door ♪ door_close"]);
  });

  it("lets a lift hum while it moves, and stop with a clunk", () => {
    const { world, heard, run } = play(thing("lift", { motion: { way: "slide", by: [0, 4, 0], seconds: 2 }, rules: [{ when: "touch", do: [{ act: "open" }] }] }));
    const humming = () => world.sounding().map(({ id, name }) => `${id}: ${name}`);
    run(1);
    expect(humming()).toEqual([]);
    run(1, at(0, 0, 0, "lift"));
    expect(humming()).toEqual(["lift motor: machine"]);
    run(2, at(0, 0, 0, "lift"));
    expect(humming()).toEqual([]);
    expect(heard).toEqual(["lift ♪ lift_stop"]);
  });

  it("gives a thing a sound that rules start and stop, and plays one where it is asked to", () => {
    const { world, heard, run } = play(
      thing("fire", { sound: { name: "fire", reach: 12, on: false } }),
      thing("bell", undefined, { position: [30, 0, 0] }),
      thing("switch", { rules: [{ when: "near", within: 2, do: [{ act: "sound_on", object: "fire" }, { act: "play", sound: "bell", object: "bell" }, { act: "play", sound: "click" }] }] }, { position: [0, 0, 20] }),
    );
    run(0.5);
    expect(world.sounding()).toEqual([]);
    run(0.5, at(0, 21));
    expect(world.sounding()).toMatchObject([{ id: "fire", name: "fire", volume: 1, reach: 12 }]);
    expect(heard).toEqual(["bell ♪ bell", "switch ♪ click"]);
    // A saved game keeps it burning, and what is gone makes no sound.
    const later = play(thing("fire", { sound: { on: false } })).world;
    later.load(world.save());
    expect(later.sounding()).toHaveLength(1);
    later.show(later.live.get("fire")!, false);
    expect(later.sounding()).toEqual([]);
  });

  it("switches a lamp on when the player comes near", () => {
    const { world, run } = play(thing("lamp", {
      light: { on: false }, rules: [{ when: "near", within: 5, do: [{ act: "light_on" }] }, { when: "leave", within: 6, do: [{ act: "light_off" }] }],
    }));
    run(1);
    expect(world.live.get("lamp")!.lit).toBe(0);
    run(1, at(3, 0));
    expect(world.live.get("lamp")!.lit).toBe(1);
    run(1, at(30, 0));
    expect(world.live.get("lamp")!.lit).toBe(0);
  });

  it("carries whoever stands on it", () => {
    const { world } = play(thing("lift", { motion: { way: "slide", by: [4, 0, 0], seconds: 2, always: true } }));
    let x = 0.5;
    for (let i = 0; i < 40; i++) x += world.update(0.05, at(x, 0, 2, "lift"))!.x;
    expect(world.live.get("lift")!.object.position[0]).toBeCloseTo(4);
    expect(x).toBeCloseTo(4.5);
  });

  it("counts what is picked up, and says when that was all", () => {
    const coin = (id: string, x: number) => thing(id, { item: { name: "Coin", worth: 1 } }, { position: [x, 0, 0], size: [0.6, 0.6, 0.2] });
    const { world, heard, run } = play(coin("a", 0), coin("b", 10), thing("gate", { rules: [{ when: "all_items", do: [{ act: "win", text: "Done" }] }] }, { position: [30, 0, 0] }));
    expect(world.solid.map(({ id }) => id)).toEqual(["gate"]);
    run(0.1, at(0.3, 0));
    expect(world.has("a")).toBe(false);
    run(0.1, at(10, 0));
    expect(heard).toEqual(["1/2", "2/2", "won Done"]);
  });

  it("lets something say a last word when it is picked up", () => {
    const { heard, run } = play(thing("key", { item: { name: "Key" }, rules: [{ when: "touch", do: [{ act: "say", text: "A key!" }] }] }));
    run(0.1, at(0, 0));
    expect(heard).toEqual(["key: A key!", "1/1"]);
  });

  it("uses the nearest thing that can be used, and links things with signals", () => {
    const { world, heard, run } = play(
      thing("button", { rules: [{ when: "use", within: 2, once: true, do: [{ act: "signal", text: "go" }] }] }),
      thing("light", { light: { on: false }, rules: [{ when: "signal", signal: "go", do: [{ act: "light_on" }, { act: "say", text: "Click", after: 0.5 }] }] }, { position: [9, 0, 0] }));
    run(0.1);
    expect([world.usable(), world.use()]).toEqual([null, false]);
    run(0.1, at(1, 1));
    expect(world.usable()?.home.id).toBe("button");
    expect(world.use()).toBe(true);
    expect(world.usable()).toBeNull();
    run(0.4, at(1, 1));
    expect([world.live.get("light")!.lit, heard]).toEqual([1, []]);
    run(0.3, at(1, 1));
    expect(heard).toEqual(["light: Click"]);
  });

  it("waits until the player has enough", () => {
    const { heard, run } = play(
      thing("coin", { item: {} }, { position: [20, 0, 0] }), thing("guard", { rules: [{ when: "near", needs: 1, once: true, do: [{ act: "say", text: "Go on" }] }] }));
    run(0.2, at(0, 1));
    expect(heard).toEqual([]);
    run(0.1, at(20, 0));
    run(0.2, at(0, 1));
    run(0.2, at(0, 30));
    run(0.2, at(0, 1));
    expect(heard).toEqual(["1/1", "guard: Go on"]);
  });

  it("stops a rule that never ends, says why, and lets the rest go on", () => {
    const { world, heard, run } = play(
      thing("echo", { rules: [{ when: "start", do: [{ act: "signal", text: "x" }] }, { when: "signal", signal: "x", do: [{ act: "signal", text: "x" }] }] }),
      thing("flood", { rules: [{ when: "signal", signal: "y", do: Array.from({ length: 3 }, () => ({ act: "signal" as const, text: "y", after: 0.1 })) }, { when: "start", do: [{ act: "signal", text: "y" }] }] }),
      thing("wheel", { motion: { way: "spin", seconds: 4, always: true } }));
    run(2);
    expect(heard.filter((text) => text.startsWith("!"))).toEqual([
      'Something on "echo" was switched off: it set itself off over and over.', 'Something on "flood" was switched off: it set itself off over and over.',
    ].map((text) => `! ${text}`));
    expect(world.live.get("wheel")!.object.rotation_y).toBeCloseTo(Math.PI);
  });

  it("says once when a rule asks for something that isn't there", () => {
    const { heard, run } = play(thing("button", { rules: [{ when: "every", seconds: 0.1, do: [{ act: "open", object: "gone" }, { act: "open" }] }] }));
    run(1);
    expect(heard).toEqual([
      '! A rule on "button" doesn\'t work: it asks for something that is no longer in this world.',
      '! A rule on "button" doesn\'t work: "button" can\'t do that: open.',
    ]);
  });

  it("goes on from a saved game", () => {
    const objects = [
      thing("coin", { item: { worth: 5 } }), thing("door", { motion: { way: "slide", by: [0, 3, 0], seconds: 0.2 }, rules: [{ when: "near", once: true, within: 3, do: [{ act: "open" }, { act: "say", text: "Hi" }] }] }),
      thing("coin2", { item: {}, motion: { way: "spin", always: true } }, { position: [40, 0, 0] }),
    ];
    const first = play(...objects);
    first.run(0.5, at(0, 0));
    const saved = JSON.parse(JSON.stringify(first.world.save()));
    expect(saved).toEqual({ taken: 5, won: false, objects: { coin: { gone: true }, door: { parts: { motion: [1, 1, 0], rules: [1] } } } });
    const next = play(...objects);
    next.world.load(saved);
    next.run(0.5, at(0, 0));
    expect(next.heard).toEqual(["5/6"]);
    expect([next.world.has("coin"), next.world.live.get("door")!.object.position[1]]).toEqual([false, 3]);
    next.world.load({ taken: 99, won: false, objects: { nobody: { gone: true }, door: { parts: { motion: "bad" } } } });
    expect(next.world.taken).toBe(6);
  });

  it("moves a thousand things in a small part of a frame", () => {
    const { world } = play(...Array.from({ length: 1000 }, (_, i) => thing(`t${i}`, {
      motion: { way: i % 2 ? "slide" : "spin", by: [0, 2, 0], seconds: 2, always: true }, rules: [{ when: "near", within: 3, do: [{ act: "say", text: "Hello" }] }],
    }, { position: [(i % 40) * 4, 0, Math.floor(i / 40) * 4] })));
    for (let i = 0; i < 30; i++) world.update(1 / 60, at(-50, 0));
    const start = performance.now();
    for (let i = 0; i < 120; i++) world.update(1 / 60, at(-50, 0));
    // A frame has 16.7 ms. This leaves nearly all of it for drawing, also on a slow computer.
    expect((performance.now() - start) / 120).toBeLessThan(4);
  });
});
