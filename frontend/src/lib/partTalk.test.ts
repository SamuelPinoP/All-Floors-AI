import { describe, expect, it } from "vitest";
import { readPartTalk } from "./partTalk";

describe("what is asked of a part", () => {
  it.each([
    ["Make the roof of this car red", { part: "roof", ours: true, look: { color: "#b3261e" }, done: "red" }],
    ["paint its doors dark blue", { part: "door", look: { color: "#142f5b" } }],
    ["Make the hood matte black", { part: "bonnet", look: { color: "#121316", roughness: 0.85, metalness: 0 } }],
    ["paint the left front door #336699", { part: "door", side: { left: true, front: true }, look: { color: "#336699" } }],
    ["make the car's wheels bigger", { part: "wheel", grow: [1.25, 1.25, 1.25], done: "bigger" }],
    ["make the wheels 10% smaller", { part: "wheel", grow: [0.9, 0.9, 0.9] }],
    ["make the spoiler twice as big", { part: "spoiler", grow: [2, 2, 2], done: "twice as big" }],
    ["make the river wider", { part: "river", ours: false }],
    ["Open the trunk", { part: "boot", move: "open", done: "open" }],
    ["close the right door of the car, please", null],
    ["take off the rear wheels", { part: "wheel", side: { front: false }, remove: true }],
    ["make the windows darker", null],
    ["make the glass see-through", { part: "glass", look: { opacity: 0.35 } }],
  ])("%s", (message, wanted) => { if (wanted) expect(readPartTalk(message)).toMatchObject(wanted); else expect(readPartTalk(message)?.look).toBeUndefined(); });

  it.each(["make it red", "make this bigger", "add three streetlights", "make the crate a button that opens the door", "remove it", "What color is the roof?", "make it rain", "Make the bench say \"Sit down\"", "make the world bigger and greener by the river please now"])(
    "leaves %s to the rest of the chat", (message) => expect(readPartTalk(message)).toBeNull());
});
