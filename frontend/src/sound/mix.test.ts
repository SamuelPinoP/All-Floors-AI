import { describe, expect, it } from "vitest";
import { isSilent, NATURE } from "./mix";

const off = { volume: 0, pitch: 1 };
const quiet = () => Object.fromEntries(NATURE.map((name) => [name, { ...off }]));

describe("a quiet world", () => {
  it("is one in which every sound of nature is off, one by one or all at once", () => {
    expect(isSilent(quiet())).toBe(true);
    expect(isSilent({ nature: off })).toBe(true);
    expect(isSilent(undefined)).toBe(false);
    expect(isSilent({ ...quiet(), bird: { volume: 1, pitch: 1 } })).toBe(false);
  });
});
