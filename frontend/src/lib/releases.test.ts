import { afterEach, describe, expect, it, vi } from "vitest";
import { checkForUpdate, isNewerRelease } from "./releases";

afterEach(() => vi.unstubAllGlobals());

describe("release versions", () => {
  it("compares numeric components", () => {
    expect(isNewerRelease("v0.10.0", "0.4.0")).toBe(true);
    expect(isNewerRelease("v1.0.0", "0.99.99")).toBe(true);
    expect(isNewerRelease("0.4.1", "v0.4.0")).toBe(true);
    expect(isNewerRelease("v0.4.0", "0.4.0")).toBe(false);
    expect(isNewerRelease("v0.3.9", "0.4.0")).toBe(false);
  });

  it("puts a preview before the finished version with the same number", () => {
    expect(isNewerRelease("v0.6.0", "0.6.0-preview.3")).toBe(true);
    expect(isNewerRelease("v0.5.9", "0.6.0-preview.3")).toBe(false);
    expect(isNewerRelease("v0.6.0-preview.3", "0.6.0")).toBe(false);
  });

  it("ignores unrecognized and prerelease tags", () => {
    expect(isNewerRelease("v0.5.0-rc.1", "0.4.0")).toBe(false);
    expect(isNewerRelease("latest", "0.4.0")).toBe(false);
    expect(isNewerRelease("v1.0.0", "unknown")).toBe(false);
  });
});

describe("update check", () => {
  it("returns the newer stable tag", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true, json: async () => ({ tag_name: "v0.5.0" }),
    }));
    expect(await checkForUpdate("0.4.0", new AbortController().signal)).toBe("v0.5.0");
  });

  it("stays quiet when the release is equal, older, or unavailable", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const signal = new AbortController().signal;
    for (const tag of ["v0.4.0", "v0.3.0", null]) {
      fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ tag_name: tag }) });
      expect(await checkForUpdate("0.4.0", signal)).toBeNull();
    }
    fetch.mockResolvedValueOnce({ ok: false });
    expect(await checkForUpdate("0.4.0", signal)).toBeNull();
    fetch.mockRejectedValueOnce(new Error("offline"));
    expect(await checkForUpdate("0.4.0", signal)).toBeNull();
  });
});
