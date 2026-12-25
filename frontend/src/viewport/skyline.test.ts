import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import type { Preview } from "../types";
import { Reflections } from "./reflections";
import { farCity, Skyline } from "./skyline";

const city = (theme: string, buildings: number) => ({
  theme, terrain: { size_m: 800, seed: 5 }, water: { visible: true, level_m: 0 },
  objects: Array.from({ length: buildings }, () => ({ kind: "building" })),
}) as unknown as Preview;
const flat = () => 4;

describe("the city beyond the ground you can edit", () => {
  it("stands around it and never on it", () => {
    const towers = farCity(city("cyberpunk", 12), flat);
    expect(towers.length).toBeGreaterThan(300);
    for (const { x, z, w, d } of towers) expect(Math.max(Math.abs(x) - w / 2, Math.abs(z) - d / 2)).toBeGreaterThan(400);
    expect(farCity(city("cyberpunk", 12), flat)).toEqual(towers);
  });

  it("is left out of the country, the sea and steep slopes", () => {
    expect(farCity(city("natural", 12), flat)).toEqual([]);
    expect(farCity(city("cyberpunk", 2), flat)).toEqual([]);
    expect(farCity(city("cyberpunk", 12), () => -3)).toEqual([]);
    expect(farCity(city("cyberpunk", 12), (x) => 500 + x)).toEqual([]);
  });

  it("is drawn in one call", () => {
    const towers = farCity(city("cyberpunk", 12), flat), { mesh } = new Skyline(towers);
    expect(mesh.count).toBe(towers.length);
    expect(mesh.geometry.getAttribute("tower").count).toBe(towers.length);
  });
});

describe("reflections", () => {
  const renderer = { getDrawingBufferSize: (size: THREE.Vector2) => size.set(800, 450), getRenderTarget: () => null, setRenderTarget: vi.fn(), clear: vi.fn(), render: vi.fn(), shadowMap: { autoUpdate: true } };
  const draw = (scale: number, height: number) => {
    const reflections = new Reflections(renderer as unknown as THREE.WebGLRenderer, scale), camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 1000), hidden = new THREE.Group();
    camera.position.set(0, height, 10);
    camera.lookAt(0, 0, 0);
    renderer.render.mockClear();
    reflections.render(new THREE.Scene(), camera, [{ level: 1, away: 40 }, null, { level: 2, away: 5 }], [hidden]);
    expect(hidden.visible).toBe(true);
    return { calls: renderer.render.mock.calls.length, plane: reflections.uniforms.mirrorPlane.value.toArray(), matrix: reflections.uniforms.mirrorMatrix.value };
  };

  it("are drawn once, for the nearest surface below the viewer", () => {
    const { calls, plane, matrix } = draw(0.5, 6);
    expect(calls).toBe(1);
    expect(plane).toEqual([2, 1]);
    // A point on the surface straight ahead lies in the middle of the picture, from side to side.
    const seen = new THREE.Vector4(0, 2, 0, 1).applyMatrix4(matrix);
    expect(seen.x / seen.w).toBeCloseTo(0.5, 3);
    expect(draw(0.5, 1.5).plane[0]).toBe(1);
  });

  it("cost nothing where the quality leaves them out", () => {
    expect(draw(0, 6)).toMatchObject({ calls: 0, plane: [0, 0] });
  });
});
