import { describe, expect, it } from "vitest";
import type { ChatTurn, EditHistory } from "../types";
import { answeredBy, answerParts, answerStep } from "./answers";

const turn = (change: Partial<ChatTurn> = {}): ChatTurn => ({
  id: "t", at: "", message: "Add three streetlights.", reply: "Added 3 streetlights and moved Old hut.", changes: [],
  links: [{ text: "3 streetlights", object_ids: ["a", "b"] }, { text: "Old hut", object_ids: ["c"] }],
  edited_at: "10:00", ...change,
});
const history = (cursor: number, ...times: string[]): EditHistory => ({
  cursor, entries: times.map((at) => ({ at, label: "Add three streetlights.", changes: [] })),
});

describe("an answer", () => {
  it("links the names of what changed", () => {
    expect(answerParts(turn(), () => true)).toEqual([
      { text: "Added " }, { text: "3 streetlights", ids: ["a", "b"] }, { text: " and moved " },
      { text: "Old hut", ids: ["c"] }, { text: "." },
    ]);
  });

  it("doesn't link what is no longer in the world", () => {
    expect(answerParts(turn(), (id) => id === "b")).toEqual([
      { text: "Added " }, { text: "3 streetlights", ids: ["b"] }, { text: " and moved Old hut." },
    ]);
    expect(answerParts(turn({ links: undefined }), () => true)).toEqual([{ text: turn().reply }]);
  });

  it("can be undone while it is the newest step, and then done again", () => {
    expect(answerStep(turn(), history(2, "09:00", "10:00"))).toEqual({ undone: false, cursor: 1 });
    expect(answerStep(turn(), history(1, "09:00", "10:00"))).toEqual({ undone: true, cursor: 2 });
  });

  it("waits its turn when other steps come first", () => {
    expect(answerStep(turn(), history(3, "10:00", "11:00", "12:00"))).toEqual({ undone: false, cursor: null });
    expect(answerStep(turn(), history(0, "09:00", "10:00"))).toEqual({ undone: true, cursor: null });
  });

  it("has no place in the history when its step is gone or it changed nothing", () => {
    expect(answerStep(turn(), history(1, "09:00"))).toBeNull();
    expect(answerStep(turn({ edited_at: null }), history(1, "10:00"))).toBeNull();
  });

  it("says honestly who worked it out", () => {
    const engine = { kind: "heuristic", ai: false, name: "Rules", duration_ms: 51 } as unknown as ChatTurn["engine"];
    expect(answeredBy(turn({ engine }))).toEqual({
      short: "Not AI", long: "Worked out by simple rules in 0.1 s, without the local AI.",
    });
    expect(answeredBy(turn({ engine: { ...engine!, ai: true, name: "Qwen" } }))?.short).toBe("AI");
  });
});
