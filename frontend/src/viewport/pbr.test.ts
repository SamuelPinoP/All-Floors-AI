import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { defaultMaterial } from "../components/MaterialEditor";
import { projectGeometry, projectedUV, projectTerrainUV, transformUV } from "./pbr";

describe("material UV projection", () => {
  it("scales, rotates and offsets a face in local coordinates", () => {
    const material = { ...defaultMaterial(), uv_scale: [2, 3] as [number, number],
      uv_offset: [0.1, 0.2] as [number, number], uv_rotation: 90 };
    const uv = projectedUV([0, 2, 0], [0, 0, 1], [2, 4, 2], material);
    expect(uv[0]).toBeCloseTo(-1.4);
    expect(uv[1]).toBeCloseTo(1.2);
    expect(transformUV(0, 0, material)).toEqual([0.1, 0.2]);
  });

  it("writes UVs for object and terrain geometry", () => {
    const object = new THREE.BoxGeometry(2, 4, 2).toNonIndexed();
    projectGeometry(object, [2, 4, 2], defaultMaterial());
    expect(object.getAttribute("uv").count).toBe(object.getAttribute("position").count);
    const terrain = new THREE.PlaneGeometry(2, 2);
    projectTerrainUV(terrain, { ...defaultMaterial(), uv_scale: [2, 2] });
    expect(terrain.getAttribute("uv").getX(1)).toBe(2);
    object.dispose(); terrain.dispose();
  });
});
