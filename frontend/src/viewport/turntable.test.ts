import { expect, it } from "vitest";
import { FIRST_VIEW, fitDistance, inReach } from "./turntable";

it("steps back until all of it fits, whichever way it is turned", () => {
  const tan = Math.tan((12 * Math.PI) / 180);
  for (const [around, high, tilt, aspect] of [[5, 2, 0.3, 1.5], [0.4, 9, 0.02, 1.2], [3, 3, 1.4, 0.6]]) {
    const away = fitDistance(around, high, tilt, aspect);
    // Its nearest edge is `around` closer than its middle.
    expect(around / ((away - around * Math.cos(tilt)) * tan * aspect)).toBeLessThanOrEqual(1);
    expect(((high / 2) * Math.cos(tilt)) / ((away - around * Math.cos(tilt)) * tan)).toBeLessThanOrEqual(1);
  }
});

it("never goes under the ground or inside the model", () => {
  expect(inReach({ ...FIRST_VIEW, tilt: -1, near: 40 })).toMatchObject({ tilt: 0.02, near: 5 });
  expect(inReach({ ...FIRST_VIEW, tilt: 3, near: 0 })).toMatchObject({ tilt: 1.45, near: 0.7 });
});
