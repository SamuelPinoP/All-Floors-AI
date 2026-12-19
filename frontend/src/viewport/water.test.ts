import { describe, expect, it } from "vitest";
import { hasSeaSurface } from "./water";

describe("hasSeaSurface", () => {
  it("renders an ocean plane only when the scene has a sea", () => {
    expect(hasSeaSurface({ visible: true, kind: "lake" })).toBe(false);
    expect(hasSeaSurface({ visible: true, kind: "river" })).toBe(false);
    expect(hasSeaSurface({ visible: true, kind: "sea" })).toBe(true);
    expect(hasSeaSurface({ visible: true, kind: "sea_and_lake" })).toBe(true);
    expect(hasSeaSurface({ visible: false, kind: "sea" })).toBe(false);
  });
});
