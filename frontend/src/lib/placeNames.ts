import type { Preview } from "../types";

/** A name that stands over a place while the whole world is looked at from outside. */
export interface PlaceName { id: string; text: string; kind: "peak" | "water" | "town" | "made" | "low"; at: [number, number, number] }

const metres = (value: number) => `${Math.round(value)} m`;
/** How far apart two peaks with names are, in world sizes, and how many of them there are. */
const APART = 0.2, PEAKS = 4, MADE = 14;

/** What has a name in a world: its highest places, waters and towns, and what somebody made. The most important come first. */
export function placeNames(preview: Preview): PlaceName[] {
  const { terrain, objects } = preview, { resolution: n, size_m: size, heights } = terrain, cell = size / (n - 1);
  const at = (index: number): [number, number, number] => [index % n * cell - size / 2, heights[index], Math.floor(index / n) * cell - size / 2];
  const names: PlaceName[] = [];

  let low = 0, high = 0;
  heights.forEach((height, index) => { if (height < heights[low]) low = index; if (height > heights[high]) high = index; });
  const relief = heights[high] - heights[low], peaks: number[] = [];
  if (relief > 12) {
    // Places that are higher than all others around them, the highest first.
    const reach = Math.max(2, Math.round(n * 0.04)), tops: number[] = [];
    for (let z = reach; z < n - reach; z += 2) for (let x = reach; x < n - reach; x += 2) {
      const here = z * n + x, height = heights[here];
      if (height < heights[low] + relief * 0.45) continue;
      let top = true;
      for (let v = -reach; v <= reach && top; v += 2) for (let u = -reach; u <= reach; u += 2) if (heights[here + v * n + u] > height) { top = false; break; }
      if (!top) continue;
      // Only every second place was looked at, so the top may be beside it.
      tops.push([-1, 0, 1].flatMap((v) => [-1, 0, 1].map((u) => here + v * n + u)).reduce((best, index) => (heights[index] > heights[best] ? index : best), here));
    }
    for (const top of [high, ...tops.sort((a, b) => heights[b] - heights[a])]) {
      const [x, , z] = at(top);
      if (peaks.length < PEAKS && peaks.every((other) => Math.hypot(at(other)[0] - x, at(other)[2] - z) > size * APART)) peaks.push(top);
    }
    peaks.forEach((top, index) => names.push({ id: `peak-${index}`, kind: "peak", text: index ? metres(heights[top]) : `Highest place, ${metres(heights[top])}`, at: at(top) }));
  }

  // Homes that stand close together are a village, a town or a city.
  const homes = objects.filter(({ kind, id }) => kind === "building" && !id.startsWith("edit_"));
  if (homes.length > 3) {
    const middle = (axis: 0 | 2) => homes.map(({ position }) => position[axis]).sort((a, b) => a - b)[homes.length >> 1];
    const top = Math.max(...homes.map(({ position, size: [, h] }) => position[1] + h));
    names.push({ id: "town", kind: "town", text: homes.length > 60 ? "City" : homes.length > 25 ? "Town" : "Village", at: [middle(0), top, middle(2)] });
  }

  const { water, ocean } = preview;
  if (ocean?.island) names.push({ id: "island", kind: "water", text: "Island", at: [ocean.island.at[0], water.level_m + 6, ocean.island.at[1]] });
  if (water.visible && water.kind.startsWith("sea")) {
    // Where the most water is: the middle of the lowest stretch of the edge.
    let deep = 0, best = Infinity;
    for (let i = 0; i < n; i++) for (const index of [i, (n - 1) * n + i, i * n, i * n + n - 1]) {
      const [x, , z] = at(index), off = Math.min(Math.abs(x), Math.abs(z)) / size;
      if (heights[index] + off * relief * 0.4 < best) { best = heights[index] + off * relief * 0.4; deep = index; }
    }
    const [x, , z] = at(deep);
    if (heights[deep] < water.level_m) names.push({ id: "sea", kind: "water", text: "Sea", at: [x * 0.86, water.level_m, z * 0.86] });
  }
  if (water.visible) (water.bodies ?? []).forEach(({ center, level_m }, index) => names.push({ id: `lake-${index}`, kind: "water", text: "Lake", at: [center[0], level_m, center[1]] }));
  const features = preview.water_features ?? [], hidden = preview.hidden_water_ids ?? [];
  for (const line of [...features, ...preview.rivers.filter(({ id }) => !hidden.includes(id) && !features.some((feature) => feature.id === id))]) {
    const [x, y, z] = line.points[line.points.length >> 1] ?? [0, 0, 0];
    if (Math.max(Math.abs(x), Math.abs(z)) <= size / 2) names.push({ id: `water-${line.id}`, kind: "water", text: line.label, at: [x, y, z] });
  }

  const made = objects.filter(({ id, kind }) => id.startsWith("edit_") && kind !== "tree" && kind !== "person")
    .sort((a, b) => b.size[0] * b.size[1] - a.size[0] * a.size[1]).slice(0, MADE);
  for (const { id, label, position, size: [, h] } of made) names.push({ id, kind: "made", text: label, at: [position[0], position[1] + h, position[2]] });
  if (relief > 12) names.push({ id: "low", kind: "low", text: `Lowest place, ${metres(heights[low])}`, at: at(low) });
  return names;
}

/** Which names have room on the screen: each keeps its place unless a more important one is there already. */
export function withRoom(spots: readonly ({ x: number; y: number; wide: number } | null)[], high = 26): boolean[] {
  const taken: { x: number; y: number; wide: number }[] = [];
  return spots.map((spot) => {
    if (!spot || taken.some((other) => Math.abs(other.x - spot.x) < (other.wide + spot.wide) / 2 + 6 && Math.abs(other.y - spot.y) < high)) return false;
    taken.push(spot);
    return true;
  });
}
