import { describe, expect, it } from "vitest";
import { cardName, levelForRenderer, wrongCard } from "./quality";

const INTEL = "ANGLE (Intel, Intel(R) UHD Graphics (0x0000A788) Direct3D11 vs_5_0 ps_5_0, D3D11)";
const NVIDIA = "ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Laptop GPU (0x00002820) Direct3D11 vs_5_0 ps_5_0, D3D11)";
const SOFTWARE = "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)";

describe("the graphics card that draws", () => {
  it("is named without what only a programmer reads", () => {
    expect(cardName(INTEL)).toBe("Intel UHD Graphics");
    expect(cardName(NVIDIA)).toBe("NVIDIA GeForce RTX 4070 Laptop GPU");
    expect(cardName("Mali-G78")).toBe("Mali-G78");
    expect(cardName("")).toBe("");
  });

  it("is the wrong one when a laptop's NVIDIA card rests", () => {
    expect(wrongCard(INTEL, "NVIDIA GeForce RTX 4070 Laptop GPU")).toBe(true);
    expect(wrongCard(SOFTWARE, "NVIDIA GeForce RTX 4070 Laptop GPU")).toBe(true);
    expect(wrongCard(NVIDIA, "NVIDIA GeForce RTX 4070 Laptop GPU")).toBe(false);
    // A PC without a second card, and a world that hasn't been drawn yet.
    expect(wrongCard(INTEL, null)).toBe(false);
    expect(wrongCard("", "NVIDIA GeForce RTX 4070 Laptop GPU")).toBe(false);
  });

  it("decides how good the picture is at first", () => {
    expect([INTEL, NVIDIA, SOFTWARE].map(levelForRenderer)).toEqual(["medium", "high", "low"]);
  });
});
