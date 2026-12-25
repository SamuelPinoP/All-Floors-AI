import { beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { atmosphereFromLighting } from "./atmosphere";
import { Clouds, coverLimit, createCloudUniforms } from "./clouds";
import { skyState } from "./skyModel";
import { CLOUD_MARK } from "./worldShading";

const settings = atmosphereFromLighting({ time_of_day: "day", weather: "clear", direction: [0.6, 0.7, 0.4], fog_density: 0.1, rain: false } as Parameters<typeof atmosphereFromLighting>[0]);
const detail = { picture: [80, 20] as [number, number], steps: 4, noise: 4, shade: 8 };

describe("clouds", () => {
  let drawn: { target: THREE.WebGLRenderTarget; from: number; to: number }[], target: THREE.WebGLRenderTarget | null;
  const renderer = {
    autoClear: true, shadowMap: { needsUpdate: false }, getRenderTarget: () => null, setRenderTarget: (next: THREE.WebGLRenderTarget | null) => { target = next; },
    render: () => { if (target) drawn.push({ target, from: target.scissor.x, to: target.scissor.x + target.scissor.z }); },
  } as unknown as THREE.WebGLRenderer;
  const wind = new THREE.Vector2(1, 0);
  const make = () => {
    const uniforms = createCloudUniforms(), clouds = new Clouds(renderer, uniforms, detail);
    clouds.apply(skyState(settings, 800), 800, false);
    drawn = [];
    return { uniforms, clouds };
  };
  beforeEach(() => { drawn = []; target = null; });

  it("go from a clear sky to a closed layer without a jump", () => {
    let before = coverLimit(0);
    expect(before).toBeGreaterThan(0.85);
    for (let cloud = 0.02; cloud <= 1; cloud += 0.02) {
      const now = coverLimit(cloud);
      expect(now).toBeLessThan(before);
      expect(before - now).toBeLessThan(0.05);
      before = now;
    }
    expect(before).toBeLessThan(0);
  });

  it("show something in the first frame, and draw the sharp picture a strip at a time", () => {
    const { uniforms, clouds } = make();
    clouds.update(0.016, wind);
    const quick = uniforms.cloudTo.value!;
    expect(drawn.some(({ target: at }) => at.texture === quick)).toBe(true);
    const sharp = drawn.filter(({ target: at }) => at.width === 80);
    expect(sharp).toHaveLength(1);
    expect(sharp[0].to - sharp[0].from).toBeLessThan(5);
    drawn = [];
    for (let i = 1; i < 40; i++) clouds.update(0.016, wind);
    // Every part of the picture has been drawn once, and it is what comes next.
    const parts = [...sharp, ...drawn.filter(({ target: at }) => at === sharp[0].target)].map(({ from, to }) => [from, to]);
    expect(parts[0][0]).toBe(0);
    parts.slice(1).forEach(([from], i) => expect(from).toBe(parts[i][1]));
    expect(parts[parts.length - 1][1]).toBe(80);
    expect(uniforms.cloudTo.value).toBe(sharp[0].target.texture);
    expect(uniforms.cloudFrom.value).toBe(quick);
  });

  it("never draw into a picture that is on screen", () => {
    const { uniforms, clouds } = make();
    for (let i = 0; i < 200; i++) {
      drawn = [];
      const shown = [uniforms.cloudFrom.value, uniforms.cloudTo.value];
      clouds.update(0.016, wind);
      if (i > 0) for (const { target: at } of drawn) expect(shown).not.toContain(at.texture);
    }
  });

  it("answer a change of the weather at once, and follow a moving sun with the next picture", () => {
    const { uniforms, clouds } = make();
    for (let i = 0; i < 90; i++) clouds.update(0.016, wind);
    const before = uniforms.cloudTo.value;
    clouds.apply(skyState({ ...settings, hour: 12.1 }, 800), 800, true);
    clouds.update(0.016, wind);
    expect(uniforms.cloudTo.value).toBe(before);
    clouds.apply(skyState({ ...settings, cloud: 0.8 }, 800), 800, false);
    clouds.update(0.016, wind);
    expect(uniforms.cloudTo.value).not.toBe(before);
    expect((uniforms.cloudTo.value!.image as { width: number }).width).toBe(20);
  });

  it("move their shadows with the wind, along the light", () => {
    const { clouds } = make(), { light } = clouds;
    expect(light.decay).toBe(CLOUD_MARK);
    const at = (x: number, y: number, z: number) => new THREE.Vector4(x, y, z, 1).applyMatrix4(light.shadow.matrix);
    clouds.update(0.016, wind);
    const way = new THREE.Vector3(...skyState(settings, 800).lightDirection).normalize();
    const ground = at(10, 0, 20), above = at(10 + way.x * 50, way.y * 50, 20 + way.z * 50);
    expect(above.x).toBeCloseTo(ground.x, 6);
    expect(above.y).toBeCloseTo(ground.y, 6);
    expect(ground.z).toBeGreaterThan(0.4);
    clouds.update(1, wind);
    // The wind blows east, so what shades a spot now came from the west.
    expect(at(10, 0, 20).x).toBeLessThan(ground.x);
    // A closed layer shades everything alike, so it throws no shadows of its own.
    clouds.apply(skyState({ ...settings, cloud: 1 }, 800), 800, false);
    clouds.update(0.016, wind);
    expect(at(0, 0, 0).z).toBe(0);
  });

  it("leave the renderer as they found it", () => {
    const { clouds } = make();
    (renderer.shadowMap as { needsUpdate: boolean }).needsUpdate = true;
    clouds.update(0.016, wind);
    clouds.finish();
    expect(target).toBeNull();
    expect(renderer.autoClear).toBe(true);
    expect(renderer.shadowMap.needsUpdate).toBe(true);
    const gone = vi.fn();
    clouds.light.addEventListener("dispose" as never, gone as never);
    clouds.dispose();
    expect(clouds.light.map).toBeNull();
  });
});
