import { beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { atmosphereFromLighting } from "./atmosphere";
import { skyState } from "./skyModel";
import type { Preview } from "../types";
import { flash, isWinter, lie, Weather, type Lying } from "./weather";

const dry: Lying = { wet: 0, snow: 0 };
const pass = (from: Lying, falling: { rain: number; snow: number }, seconds: number) => {
  let now = from;
  for (let t = 0; t < seconds; t += 0.1) now = lie(now, falling, 0.1);
  return now;
};

describe("what the weather leaves on the land", () => {
  it("is soaked within half a minute of rain, and dries slowly", () => {
    const soaked = pass(dry, { rain: 0.8, snow: 0 }, 30);
    expect(soaked.wet).toBeGreaterThan(0.85);
    expect(soaked.snow).toBe(0);
    expect(pass(soaked, dryAir, 10).wet).toBeGreaterThan(0.5);
    expect(pass(soaked, dryAir, 90).wet).toBe(0);
  });

  it("grows white as it snows, more in heavy snow, and thaws into wet ground", () => {
    const light = pass(dry, { rain: 0, snow: 0.2 }, 200), heavy = pass(dry, { rain: 0, snow: 1 }, 200);
    expect(light.snow).toBeGreaterThan(0.15);
    expect(light.snow).toBeLessThan(heavy.snow);
    expect(heavy.snow).toBe(1);
    const thaw = pass(heavy, dryAir, 30);
    expect(thaw.snow).toBeLessThan(0.6);
    expect(thaw.wet).toBeGreaterThan(0.3);
    // Rain washes snow away faster than sun melts it.
    expect(pass(heavy, { rain: 1, snow: 0 }, 10).snow).toBeLessThan(pass(heavy, dryAir, 10).snow);
  });
});
const dryAir = { rain: 0, snow: 0 };

describe("lightning", () => {
  it("lights up two or three times a second at most, and fades to nothing", () => {
    let pulses = 0, rising = false, before = 0;
    for (let t = 0; t < 1; t += 0.005) {
      const now = flash(t);
      expect(now).toBeLessThanOrEqual(1);
      if (now > before + 0.1 && !rising) pulses++;
      rising = now > before;
      before = now;
    }
    expect(pulses).toBeGreaterThan(0);
    expect(pulses).toBeLessThanOrEqual(3);
    expect(flash(2)).toBeLessThan(0.01);
  });
});

describe("rain and snow", () => {
  let drawn: { material: THREE.Material | null; hidden: boolean[] }[];
  const roof = new THREE.Mesh(), water = new THREE.Group();
  const renderer = {
    domElement: { height: 900 }, shadowMap: { autoUpdate: true, needsUpdate: true }, getRenderTarget: () => null, setRenderTarget: () => {}, clear: () => {},
    getClearColor: (colour: THREE.Color) => colour, getClearAlpha: () => 1, setClearColor: () => {},
    render: (scene: THREE.Scene) => drawn.push({ material: scene.overrideMaterial, hidden: [roof.visible, water.visible] }),
  } as unknown as THREE.WebGLRenderer;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1.6, 0.1, 100);
  const around = { scene, open: () => [water], waterLevel: () => -1 };
  const wind = { time: { value: 0 }, strength: { value: 0.4 }, direction: { value: new THREE.Vector2(1, 0) } };
  const settings = (weather: string) => atmosphereFromLighting({ time_of_day: "day", weather, direction: [0.6, 0.7, 0.4], fog_density: 0.1, rain: weather === "rain" } as Parameters<typeof atmosphereFromLighting>[0]);
  const make = (kind: string, level: "low" | "medium" = "medium") => {
    const weather = new Weather(renderer, level, new THREE.SpotLight());
    scene.add(weather.group);
    weather.apply(skyState(settings(kind), 800), settings(kind));
    return weather;
  };
  const shown = (weather: Weather) => weather.group.children.filter((child) => child.visible).length;
  beforeEach(() => { drawn = []; scene.clear(); scene.add(roof, water); camera.position.set(0, 2, 0); });

  it("open a rainy world wet and a snowy one white, and a clear one dry", () => {
    expect(make("clear").lying).toEqual(dry);
    expect(make("rain").lying.wet).toBeGreaterThan(0.8);
    const snowy = make("snow").lying;
    expect(snowy.snow).toBeGreaterThan(0.8);
  });

  it("keep a winter land white in sunshine, roofs and trees too", () => {
    const land = (snow_fraction: number, water_fraction: number) => ({ hydrology: { mask_summary: { snow_fraction, water_fraction } } }) as unknown as Preview["terrain"];
    expect(isWinter(land(0.95, 0))).toBe(true);
    expect(isWinter(land(0.5, 0.45))).toBe(true);
    // Snowy peaks above a green valley, and a world saved before the land was measured.
    expect(isWinter(land(0.35, 0.05))).toBe(false);
    expect(isWinter({} as Preview["terrain"])).toBe(false);
    const weather = make("clear");
    weather.reset(true);
    weather.apply(skyState(settings("clear"), 800), settings("clear"));
    for (let i = 0; i < 50; i++) weather.update(10, camera, wind, false, around);
    expect(weather.lying.snow).toBeGreaterThan(0.8);
    expect(weather.lying.wet).toBe(0);
  });

  it("cost nothing in dry weather", () => {
    const weather = make("clear");
    for (let i = 0; i < 20; i++) weather.update(0.016, camera, wind, false, around);
    expect(shown(weather)).toBe(0);
    expect(drawn).toHaveLength(0);
  });

  it("find roofs again only after a few steps or when something changed, and leave the scene as it was", () => {
    const weather = make("rain"), sky = scene.background = new THREE.Color("red");
    weather.update(0.016, camera, wind, false, around);
    expect(drawn).toHaveLength(1);
    // Roofs count, water doesn't.
    expect(drawn[0].hidden).toEqual([true, false]);
    expect(drawn[0].material).not.toBeNull();
    expect(scene.overrideMaterial).toBeNull();
    expect(scene.background).toBe(sky);
    expect(water.visible).toBe(true);
    camera.position.x += 3;
    weather.update(0.016, camera, wind, false, around);
    expect(drawn).toHaveLength(1);
    camera.position.x += 6;
    weather.update(0.016, camera, wind, false, around);
    expect(drawn).toHaveLength(2);
    weather.stale();
    weather.update(0.016, camera, wind, false, around);
    expect(drawn).toHaveLength(3);
  });

  it("send lightning only in storms, and never to someone who asked for less motion", () => {
    const seen = (weather: Weather) => {
      let most = 0;
      for (let i = 0; i < 900; i++) { weather.update(0.05, camera, wind, false, around); most = Math.max(most, weather.lightning); }
      return most;
    };
    expect(seen(make("rain"))).toBe(0);
    expect(seen(make("storm"))).toBeGreaterThan(0.5);
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce") }));
    expect(seen(make("storm"))).toBe(0);
    vi.unstubAllGlobals();
  });

  it("draw fewer drops on low quality, and give everything back at the end", () => {
    const count = (weather: Weather) => weather.group.children.reduce((sum, child) => sum + ((child as THREE.Mesh).geometry as THREE.InstancedBufferGeometry).instanceCount, 0);
    const low = make("rain", "low"), medium = make("rain");
    expect(count(low)).toBeLessThan(count(medium) / 3);
    const gone = vi.fn();
    for (const child of medium.group.children) (child as THREE.Mesh).geometry.addEventListener("dispose", gone);
    medium.dispose();
    expect(gone).toHaveBeenCalledTimes(3);
    expect(medium.group.parent).toBeNull();
  });
});
