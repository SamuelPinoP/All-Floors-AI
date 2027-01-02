import { describe, expect, it } from "vitest";
import { Trodden, type Tread } from "./trodden";

const ground = () => 2, eye = { x: 0, z: 0 };
const at = (key: string, x: number, z: number, y = 2): Tread => ({ key, x, y, z, wide: 0.5 });

describe("what presses the grass", () => {
  it("presses from where it was to where it is, so a runner leaves no gaps", () => {
    const trodden = new Trodden(true);
    expect(trodden.steps([at("you", 1, 1)], eye, ground)).toMatchObject([{ ax: 1, az: 1, x: 1, z: 1 }]);
    expect(trodden.steps([at("you", 1.4, 1)], eye, ground)).toMatchObject([{ ax: 1, az: 1, x: 1.4, z: 1 }]);
  });

  it("leaves no line behind whoever was put somewhere else", () => {
    const trodden = new Trodden(true);
    trodden.steps([at("you", 1, 1)], eye, ground);
    expect(trodden.steps([at("you", 15, 1)], eye, ground)).toMatchObject([{ ax: 15, x: 15 }]);
  });

  it("does nothing in the air, on a bridge or far away", () => {
    const trodden = new Trodden(true);
    expect(trodden.steps([at("jumps", 1, 1, 3), at("far", 60, 0), at("walks", 3, 0)], eye, ground)).toHaveLength(1);
    // Coming down somewhere else, it starts there.
    expect(trodden.steps([at("jumps", 2, 1)], eye, ground)).toMatchObject([{ ax: 2, x: 2 }]);
  });

  it("keeps the nearest ones in a crowd", () => {
    const steps = new Trodden(true).steps(Array.from({ length: 60 }, (_, i) => at(`${i}`, 20 - i * 0.3, 0)), eye, ground);
    expect(steps).toHaveLength(24);
    expect(Math.max(...steps.map(({ x }) => Math.abs(x)))).toBeLessThan(10);
  });
});
