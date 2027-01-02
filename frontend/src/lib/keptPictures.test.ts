import { describe, expect, it } from "vitest";
import { keepPicture, keptPictures } from "./keptPictures";

describe("pictures that this PC has drawn before", () => {
  it("are left out where nothing can be kept, and nothing stops because of it", async () => {
    expect(typeof indexedDB).toBe("undefined");
    await keepPicture("cottage", "data:image/png;base64,AAAA", "v1");
    expect(await keptPictures("v1")).toEqual([]);
  });
});
