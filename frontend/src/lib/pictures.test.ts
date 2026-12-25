import { describe, expect, it } from "vitest";
import { fitted, joined, rowsFor, withoutAlpha } from "./pictures";

describe("a picture for a new world", () => {
  it("gets smaller but keeps its shape, and never grows", () => {
    expect(fitted(4000, 3000, 896)).toEqual([896, 672]);
    expect(fitted(300, 900, 896)).toEqual([299, 896]);
    expect(fitted(320, 200, 896)).toEqual([320, 200]);
  });

  it("becomes a grid that the server takes, whatever its shape", () => {
    expect(rowsFor(4000, 3000)).toBe(36);
    expect(rowsFor(6000, 400)).toBe(8);
    expect(rowsFor(400, 6000)).toBe(64);
  });

  it("sends the colours without the see-through part", () => {
    expect(atob(withoutAlpha(new Uint8ClampedArray([255, 0, 10, 255, 1, 2, 3, 0])))).toBe(String.fromCharCode(255, 0, 10, 1, 2, 3));
  });

  it("keeps what somebody typed in front of what the picture shows", () => {
    expect(joined("", "Mountains at dusk.")).toBe("Mountains at dusk.");
    expect(joined("With two castles", "Mountains at dusk.")).toBe("With two castles. Mountains at dusk.");
    expect(joined("With two castles!", "Mountains at dusk.")).toBe("With two castles! Mountains at dusk.");
    expect(joined("x".repeat(1990), "Mountains at dusk.")).toHaveLength(2000);
  });
});
