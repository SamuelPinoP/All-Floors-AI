import { expect, it } from "vitest";
import { fileName } from "./saveFile";

it("turns a world's name into a file name", () => {
  expect(fileName("  The Old Mill: day 2!", "world")).toBe("the-old-mill-day-2");
  expect(fileName("Añil/../etc", "world")).toBe("añil-etc");
  expect(fileName("???", "world")).toBe("world");
});
