import { beforeEach, describe, expect, it } from "vitest";
import * as THREE from "three";
import type { Preview, SceneObject } from "../../types";
import { atmosphereFromLighting } from "../atmosphere";
import { skyState } from "../skyModel";
import { bodiesIn, BOX, CROWN, landPicture, ROOF } from "./bodies";
import { Bounce, boxAround } from "./bounce";

const object = (more: Partial<SceneObject>): SceneObject => ({
  id: "a", label: "Thing", kind: "prop", category: "props", position: [0, 10, 0], size: [2, 2, 2], rotation_y: 0, color: "#ff0000", accent: "#ffffff", emissive: 0, ...more,
});
const land = (height: (x: number, z: number) => number, objects: SceneObject[] = [], more = {}) => {
  const resolution = 33, size_m = 320, heights: number[] = [];
  for (let z = 0; z < resolution; z++) for (let x = 0; x < resolution; x++) heights.push(height((x / 32 - 0.5) * size_m, (z / 32 - 0.5) * size_m));
  return { objects, roads: [], terrain: { resolution, size_m, heights, water_level_m: 0 }, water: { visible: false, level_m: 0, kind: "none", coverage: 0 }, ...more } as unknown as Preview;
};

describe("the box light bounces in", () => {
  const cells: [number, number] = [112, 48];
  it("stays where it is for small steps, and moves by whole steps so that probes keep their places", () => {
    const first = boxAround({ x: 3, z: -5 }, 20, 26, cells);
    expect(first.cell).toBe(1);
    expect(boxAround({ x: 9, z: -9 }, 21, 26, cells, first)).toEqual(first);
    const next = boxAround({ x: 40, z: -5 }, 20, 26, cells, first);
    expect(next.corner[0]).toBeGreaterThan(first.corner[0]);
    for (const box of [first, next]) for (const axis of [0, 2]) expect(Math.abs(box.corner[axis] % 16)).toBe(0);
    // The viewer is always well inside.
    expect(40 - next.corner[0]).toBeGreaterThan(30);
    expect(next.corner[0] + 112 - 40).toBeGreaterThan(30);
  });

  it("grows for a view from far away and reaches below the viewer's ground", () => {
    const wide = boxAround({ x: 0, z: 0 }, 100, 240, cells);
    expect(wide.cell).toBeGreaterThanOrEqual(4);
    expect(wide.cell * 112).toBeGreaterThan(480);
    const near = boxAround({ x: 0, z: 0 }, 100, 26, cells);
    expect(near.corner[1]).toBeLessThan(100);
    expect(near.corner[1] + 48 * 1.25).toBeGreaterThan(130);
  });
});

describe("what light bounces off", () => {
  it("knows walls and roofs in their colours, crowns, and leaves out what is thin", () => {
    const house = object({ kind: "building", size: [12, 9, 8], color: "#b3241c", asset: { archetype: "house_gabled", params: { roof: "gable", floors: 2, style: "classic" }, materials: { body: "#b3241c" } } as unknown as SceneObject["asset"] });
    const tree = object({ kind: "tree", species: "broadleaf", size: [6, 10, 6] });
    const bodies = bodiesIn(land(() => 10, [house, tree, object({ kind: "streetlight", size: [0.4, 5, 0.4] }), object({ size: [2, 0.4, 0.5] })]));
    expect(bodies.map(({ form }) => form)).toEqual([BOX, ROOF, CROWN]);
    const [walls, roof] = bodies;
    expect(walls.colour.r).toBeGreaterThan(walls.colour.b * 5);
    // Walls end where the roof begins, and the roof at the top of the house.
    expect(walls.at[1] + walls.half[1]).toBeCloseTo(roof.at[1] - roof.half[1]);
    expect(roof.at[1] + roof.half[1]).toBeCloseTo(19);
  });

  it("finds the deck of a bridge but no road that lies on the ground", () => {
    const road = { id: "r", label: "Road", width_m: 6, points: [[-60, 12, 0], [-20, 12, 0], [20, 12, 0], [60, 12, 0]] };
    const bodies = bodiesIn(land((x) => Math.abs(x) < 15 ? 0 : 11.8, [], { roads: [road] }));
    expect(bodies).toHaveLength(1);
    expect(bodies[0].at[0]).toBeCloseTo(0);
    expect(bodies[0].half[0]).toBeCloseTo(20.3);
  });

  it("keeps the height of mountains exact and the colour of what covers them", () => {
    const preview = land((x) => 612.4 + x * 0.1), n = 33 * 33, cover = new Uint8Array(n * 4), use = new Uint8Array(16 * 16 * 4);
    for (let i = 0; i < n; i++) cover[i * 4 + 3] = 255;
    const { land: heights, paint } = landPicture(preview, cover, use, Array(7).fill("#ffffff"), 0), data = heights.image.data as unknown as Uint16Array;
    const back = THREE.DataUtils.fromHalfFloat;
    for (const i of [0, 100, 500]) expect(back(data[i * 4]) + back(data[i * 4 + 1])).toBeCloseTo(preview.terrain.heights[i], 1);
    // Snow is nearly white.
    expect((paint.image.data as unknown as Uint8Array)[0]).toBeGreaterThan(230);
  });
});

describe("bounced light", () => {
  let drawn: number, target: THREE.WebGLRenderTarget | null;
  const renderer = {
    autoClear: true, shadowMap: { needsUpdate: false }, getRenderTarget: () => null, setRenderTarget: (next: THREE.WebGLRenderTarget | null) => { target = next; },
    render: () => { if (target) drawn++; },
  } as unknown as THREE.WebGLRenderer;
  const settings = atmosphereFromLighting({ time_of_day: "day", weather: "clear", direction: [0.6, 0.7, 0.4], fog_density: 0.1, rain: false } as Parameters<typeof atmosphereFromLighting>[0]);
  const n = 33 * 33, surface = { cover: new Uint8Array(n * 4), use: new Uint8Array(16 * 16 * 4), look: { base: 0, tints: Array(7).fill("#ffffff"), bare: 0, layers: 0 } };
  const make = () => {
    const bounce = new Bounce(renderer, { cells: [32, 16], rays: 4 }, new THREE.SpotLight(), new THREE.DirectionalLight());
    bounce.apply(skyState(settings, 320), [0.2, 0.2, 0.2], false);
    return bounce;
  };
  const at = new THREE.Vector3(0, 10, 0);
  beforeEach(() => { drawn = 0; target = null; });

  it("does nothing without a world, shows in the first frame of one, and rests once it has settled", () => {
    const bounce = make();
    bounce.update(at, 6, 0, 0);
    expect(drawn).toBe(0);
    expect(bounce.light.color.r).toBe(0);
    bounce.setWorld(land(() => 10), surface, () => 10);
    bounce.update(at, 6, 0, 0);
    expect(drawn).toBeGreaterThan(16);
    expect(bounce.light.color.r).toBe(1);
    expect(bounce.light.map).not.toBeNull();
    for (let i = 0; i < 100; i++) bounce.update(at, 6, 0, 0);
    drawn = 0;
    for (let i = 0; i < 50; i++) bounce.update(at, 6, 0, 0);
    expect(drawn).toBe(0);
  });

  it("spreads the work over frames while the sun moves, and starts afresh when snow has settled", () => {
    const bounce = make();
    bounce.setWorld(land(() => 10), surface, () => 10);
    bounce.update(at, 6, 0, 0);
    const whole = drawn;
    bounce.finish();
    drawn = 0;
    bounce.apply(skyState({ ...settings, hour: 15 }, 320), [0.2, 0.2, 0.2], true);
    bounce.update(at, 6, 0, 0);
    expect(drawn).toBeGreaterThan(0);
    expect(drawn).toBeLessThan(whole / 4);
    bounce.finish();
    drawn = 0;
    bounce.update(at, 6, 0.8, 0);
    expect(drawn).toBeGreaterThan(16);
    bounce.dispose();
    expect(bounce.light.map).toBeNull();
  });
});
