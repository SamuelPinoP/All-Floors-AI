import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./api";

describe("answers of the studio's own server", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("takes an answer that is only done, with nothing in it", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
    await expect(api.keepDesign("p_1", "t_1", "d_1")).resolves.toBeUndefined();
  });

  it("still reads an answer with something in it", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ projects: [] }), { status: 200 })));
    await expect(api.projects()).resolves.toEqual({ projects: [] });
  });
});
