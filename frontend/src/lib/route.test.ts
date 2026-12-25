import { describe, expect, it } from "vitest";
import { readRoute, routeHash } from "./route";

describe("route", () => {
  it("opens the world in the address", () => {
    expect(readRoute(routeHash({ view: "world", id: "p_12ab" }))).toEqual({ view: "world", id: "p_12ab" });
  });

  it("goes home for anything else", () => {
    for (const hash of ["", "#", "#/", "#/world/", "#/world/../x", "#/settings"]) {
      expect(readRoute(hash)).toEqual({ view: "home" });
    }
  });
});
