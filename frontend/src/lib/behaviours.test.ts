import { describe, expect, it } from "vitest";
import type { Parts } from "../engine/parts";
import type { SceneObject } from "../types";
import { behaviourOf, behavioursOf, fitting, readyRule } from "./behaviours";

const near = (act: "open" | "light_on") => ({ when: "near" as const, do: [{ act }] }), leave = (act: "close" | "light_off") => ({ when: "leave" as const, do: [{ act }] });

describe("what an object does in Play", () => {
  it.each<[string, Parts | undefined]>([
    ["none", undefined],
    ["door", { motion: { way: "swing" }, rules: [near("open"), leave("close")] }],
    ["lift", { motion: { way: "slide", by: [0, 5, 0] }, rules: [{ when: "touch", do: [{ act: "open" }] }, leave("close")] }],
    ["moving", { motion: { way: "slide", by: [4, 0, 0], always: true } }],
    ["spins", { motion: { way: "spin", always: true } }],
    ["pick_up", { motion: { way: "spin", always: true }, item: { name: "Coin" } }],
    ["lamp", { light: { on: false }, rules: [near("light_on"), leave("light_off")] }],
    ["speaks", { rules: [{ when: "near", do: [{ act: "say", text: "Hi" }] }] }],
    ["button", { rules: [{ when: "use", do: [{ act: "toggle", object: "door" }] }] }],
    ["finish", { rules: [{ when: "touch", do: [{ act: "win" }] }] }],
    ["danger", { rules: [{ when: "touch", do: [{ act: "say", text: "Ouch" }, { act: "send_player" }] }] }],
    ["own", { rules: [{ when: "start", do: [{ act: "say", text: "Hi" }] }] }],
    ["loose", { body: { weight: 16 } }],
    ["sounds", { sound: { name: "fire" } }],
    ["door", { motion: { way: "swing" }, sound: { name: "machine" }, rules: [near("open"), leave("close")] }],
    ["own", { body: { weight: 16 }, rules: [{ when: "near", do: [{ act: "say", text: "Careful!" }] }] }],
    ["own", { motion: { way: "swing" }, light: {}, rules: [near("open"), leave("close")] }],
  ])("knows a %s", (name, parts) => expect(behaviourOf(parts)).toBe(name));

  it("offers plants and people only what needs no moving", () => {
    const tree = { kind: "tree" } as SceneObject;
    expect(behavioursOf(tree).map(({ value }) => value)).toEqual(["none", "speaks", "button", "finish", "danger", "sounds"]);
    // Anything that can get up and go can be an enemy.
    expect(behavioursOf({ kind: "prop" } as SceneObject)).toHaveLength(14);
    expect(behavioursOf({ kind: "person" } as SceneObject).at(-1)?.value).toBe("enemy");
    for (const kind of ["building", "wall", "bridge"]) expect(behavioursOf({ kind } as SceneObject).map(({ value }) => value)).not.toContain("enemy");
    expect(behavioursOf({ kind: "prop", prop_kind: "golem" } as SceneObject).map(({ value }) => value)).toContain("enemy");
    expect(behaviourOf({ foe: {} })).toBe("enemy");
  });

  it("finds what an act can be about", () => {
    const objects = [{ id: "door", parts: { motion: { way: "swing" } } }, { id: "lamp", parts: { light: {} } }, { id: "oak", kind: "tree" }, { id: "box" }] as SceneObject[];
    expect(["open", "light_on", "hide", "take"].map((act) => fitting(act as "open", objects).map(({ id }) => id))).toEqual([["door"], ["lamp"], ["door", "lamp", "box"], []]);
  });

  it("lets a rule play a sound anywhere, and start only what has one", () => {
    const objects = [{ id: "fire", parts: { sound: {} } }, { id: "oak", kind: "tree" }] as SceneObject[];
    expect(fitting("sound_on", objects).map(({ id }) => id)).toEqual(["fire"]);
    expect(fitting("play", objects)).toHaveLength(2);
    expect(readyRule({ when: "use", do: [{ act: "play" }] })).toEqual({ when: "use", within: 3, do: [{ act: "play", sound: "bell" }] });
  });

  it("fills in what a rule needs and drops what it doesn't", () => {
    expect(readyRule({ when: "signal", within: 4, seconds: 2, needs: 0, do: [{ act: "say", text: " ", object: "x" }, { act: "open", text: "no", object: "door", after: 1 }] }))
      .toEqual({ when: "signal", signal: "go", do: [{ act: "say", text: "Hello!" }, { act: "open", object: "door", after: 1 }] });
    expect(readyRule({ when: "near", do: [{ act: "win" }] })).toEqual({ when: "near", within: 3, do: [{ act: "win", text: "You made it!" }] });
  });
});
