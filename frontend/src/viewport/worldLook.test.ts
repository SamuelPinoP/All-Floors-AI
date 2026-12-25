import * as THREE from "three";
import { expect, it } from "vitest";
import { applyLook, installWorldLook } from "./worldLook";

it("draws every built-in material in a look and back, and leaves the sky alone", () => {
  const wall: THREE.Material & { defines?: object; wireframe?: boolean } = new THREE.MeshStandardMaterial(), glow = new THREE.MeshBasicMaterial(), sky = new THREE.ShaderMaterial(), root = new THREE.Group();
  const shape = new THREE.BoxGeometry();
  root.add(new THREE.Mesh(shape, [wall, glow]), new THREE.InstancedMesh(shape, wall, 3), new THREE.Mesh(shape, sky));
  const before = { ...wall.defines }, version = wall.version;
  applyLook(root, "clay");
  expect(wall.defines).toEqual({ ...before, WORLD_CLAY: "" });
  expect(sky.defines).toEqual({});
  const changed = wall.version;
  expect(changed).toBeGreaterThan(version);
  applyLook(root, "clay");
  expect(wall.version).toBe(changed); // nothing is built twice
  applyLook(root, "colors");
  expect(wall.defines).toEqual({ ...before, WORLD_COLORS: "" });
  applyLook(root, "wireframe");
  expect([wall.wireframe, glow.wireframe, sky.wireframe]).toEqual([true, true, false]);
  applyLook(root, "finished");
  expect([wall.wireframe, wall.defines]).toEqual([false, before]);
});

it("finds the places in three.js where the looks go", () => {
  const chunks = { ...THREE.ShaderChunk } as Record<string, string>;
  installWorldLook(chunks);
  for (const name of ["lights_physical_fragment", "opaque_fragment", "tonemapping_fragment", "fog_fragment"]) expect(chunks[name]).toMatch(/WORLD_(CLAY|COLORS)/);
  const { fragmentShader } = THREE.ShaderLib.physical;
  const at = (name: string) => fragmentShader.indexOf(`#include <${name}>`);
  // Colour, roughness and glow are known before the clay goes over them, and the light comes after.
  expect(Math.max(at("color_fragment"), at("roughnessmap_fragment"), at("emissivemap_fragment"))).toBeLessThan(at("lights_physical_fragment"));
  expect(at("lights_physical_fragment")).toBeLessThan(at("lights_fragment_begin"));
  expect(at("lights_fragment_end")).toBeLessThan(at("opaque_fragment"));
});
