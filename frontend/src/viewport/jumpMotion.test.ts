import { describe, expect, it } from "vitest";
import { advanceJump, beginJump, GROUNDED } from "./jumpMotion";

describe("jump motion", () => {
  it("rises, falls and lands on the surface", () => {
    let motion = beginJump(GROUNDED);
    motion = advanceJump(motion, 0.2);
    expect(motion.height).toBeGreaterThan(0);
    for (let i = 0; i < 20; i++) motion = advanceJump(motion, 0.05);
    expect(motion).toEqual(GROUNDED);
  });
  it("does not jump again in the air", () => {
    const airborne = advanceJump(beginJump(GROUNDED), 0.1);
    expect(beginJump(airborne)).toBe(airborne);
  });
});
