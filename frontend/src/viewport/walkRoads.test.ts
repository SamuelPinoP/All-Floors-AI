import { describe, expect, it } from "vitest";
import type { Preview } from "../types";
import { onSolidGround } from "./ground/pads";
import { lanesOf, RoadHeights } from "./streets/roads";
import { advance, feetOf, JOG, standing } from "./walker";
import saved from "./walkWorlds.json";

type Saved = { size_m: number; resolution: number; heights_cm: string; roads: Preview["roads"] };

/** A world that scripts/walk_worlds.py saved, with its roads laid into the land as in Play. */
function world({ size_m, resolution, heights_cm, roads }: Saved): Preview {
  const bytes = new DataView(Uint8Array.from(atob(heights_cm), (char) => char.charCodeAt(0)).buffer);
  const heights = Array.from({ length: resolution * resolution }, (_, i) => bytes.getInt16(i * 2, true) / 100);
  const preview = onSolidGround({ terrain: { size_m, resolution, heights, water_level_m: -100 }, water: { visible: false, kind: "none", level_m: 0 }, roads, rivers: [], objects: [] } as unknown as Preview);
  const streets = new RoadHeights(lanesOf(roads, preview.terrain));
  return { ...preview, street: (x, z) => streets.at(x, z)?.y ?? null };
}

/** A step short of the world's edge, where Play stops everybody. */
const inside = (at: number, size: number) => Math.max(1 - size / 2, Math.min(size / 2 - 1, at));

describe.each(Object.entries(saved as unknown as Record<string, Saved>))("the roads of %s", (_name, land) => {
  const preview = world(land), ways = land.roads.filter(({ label }) => !label.includes("turning circle"));

  it.each(ways.flatMap((road) => [[road.label, "up", road.points], [road.label, "back", [...road.points].reverse()]] as const))("can be walked from end to end: %s, %s", (_label, _way, saved) => {
    const points = saved.map(([x, y, z]) => [inside(x, land.size_m), y, inside(z, land.size_m)]);
    let walker = standing(points[0][0], points[0][2]), frames = 0, feet = NaN;
    for (const [x, , z] of points.slice(1)) for (;;) {
      const dx = x - walker.x, dz = z - walker.z, away = Math.hypot(dx, dz);
      if (away < 1) break;
      walker = advance(walker, dx / away * JOG, dz / away * JOG, false, 1 / 60, preview);
      // Nobody is thrown into the air or drops off a step on a road.
      const now = feetOf(walker), here = `${walker.x.toFixed()}, ${walker.z.toFixed()}`;
      expect(Number.isNaN(feet) ? 0 : Math.abs(now - feet), `a step at ${here}`).toBeLessThan(0.12);
      expect(walker.jump.height, `in the air at ${here}`).toBe(0);
      feet = now;
      expect(++frames, `stuck at ${here}`).toBeLessThan(points.length * 8 / JOG * 60 * 1.3);
    }
    const end = points[points.length - 1];
    expect(Math.hypot(walker.x - end[0], walker.z - end[2])).toBeLessThan(1);
  });

  it("is never steeper than somebody likes to walk, also as it is drawn", () => {
    for (const { sections } of lanesOf(land.roads, preview.terrain)) for (let i = 1; i < sections.length; i++) {
      const a = sections[i - 1], b = sections[i], run = Math.hypot(b.x - a.x, b.z - a.z);
      if (run > 0.5) expect(Math.abs(b.y - a.y) / run).toBeLessThan(0.45);
    }
  });
});

it("climbs a mountain on a road that winds", () => {
  const climb = (points: Preview["roads"][number]["points"]) => Math.max(...points.map(([, y]) => y)) - Math.min(...points.map(([, y]) => y));
  expect(Math.max(...saved["a mountain"].roads.map(({ points }) => climb(points as Preview["roads"][number]["points"])))).toBeGreaterThan(40);
});
