import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { BLOW, Foe } from "../../engine/foes";
import type { SceneObject } from "../../types";
import type { Thud } from "../magic/earth";
import { openModel } from "../models/library";
import { Golem, stoneOf } from "./golem";

// Read from the disk, without its pictures: there is no browser here to open them.
vi.mock("../models/files", () => ({ readModel: async (name: string) => {
  const file = await readFile(`public/models/${name}`), view = new DataView(file.buffer, file.byteOffset, file.byteLength), long = view.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(file.subarray(20, 20 + long)));
  delete json.images; delete json.textures; delete json.samplers;
  json.materials = [{ name: "stone" }];
  const text = new TextEncoder().encode(JSON.stringify(json)), padded = new Uint8Array(Math.ceil(text.length / 4) * 4).fill(32), rest = file.subarray(20 + long);
  padded.set(text);
  const out = new Uint8Array(20 + padded.length + rest.length), head = new DataView(out.buffer);
  out.set(file.subarray(0, 12)); head.setUint32(8, out.length, true); head.setUint32(12, padded.length, true); head.setUint32(16, 0x4e4f534a, true);
  out.set(padded, 20); out.set(rest, 20 + padded.length);
  return out.buffer;
} }));
const { readFile } = await import("node:fs/promises" as string) as { readFile: (path: string) => Promise<Uint8Array> };
const model = await openModel("props", "stone_golem");
const flat = () => 0, eye = new THREE.Vector3(0, 2, 8);

function make() {
  const foe = new Foe({}, { id: "a", label: "Stone golem", position: [0, 0, 0], size: [2.8, 2.95, 1.3], rotation_y: 0 } as unknown as SceneObject), golem = new Golem(model, foe), thuds: Thud[] = [];
  const run = (seconds: number, each?: () => void) => { for (let t = 0; t < seconds; t += 1 / 60) { each?.(); foe.since += 1 / 60; golem.update(1 / 60, eye, flat, 0); golem.group.updateMatrixWorld(true); thuds.push(...golem.thuds); } };
  const height = (name: string) => golem.bones[name].getWorldPosition(new THREE.Vector3()).y;
  return { foe, golem, run, height, thuds };
}

describe("the stone golem", () => {
  it("has its bones and three levels of detail in the file", () => {
    expect(model.joints).toHaveLength(15);
    expect(model.levels).toHaveLength(3);
    for (const level of model.levels) expect(level.getAttribute("skinIndex")).toBeDefined();
  });

  it("keeps both feet on the ground while it rests, and steps when it walks", () => {
    const { foe, run, height, thuds } = make();
    run(2);
    expect(height("footL")).toBeLessThan(0.3);
    expect(height("footR")).toBeLessThan(0.3);
    expect(thuds).toHaveLength(0);
    foe.doing = "walk";
    run(4, () => { foe.pace = 1.7; foe.z += 1.7 / 60; });
    // One foot comes down about every two thirds of a second.
    expect(thuds.length).toBeGreaterThanOrEqual(4);
    expect(thuds.length).toBeLessThanOrEqual(8);
  });

  it("lifts its fists over its head and brings them down when the blow lands", () => {
    const { foe, run, height } = make();
    run(0.5);
    const rest = height("handR");
    foe.begin("strike");
    run(BLOW.lands * 0.7);
    const up = height("handR");
    run(BLOW.lands * 0.32);
    expect(up).toBeGreaterThan(rest + 1);
    expect(height("handR")).toBeLessThan(rest);
  });

  it("holds still while it's frozen", () => {
    const { foe, golem, run } = make();
    foe.doing = "walk";
    run(1, () => { foe.pace = 1.7; });
    foe.frozen = 2;
    run(0.1);
    const before = golem.bones.armL.quaternion.clone();
    run(0.5);
    expect(golem.bones.armL.quaternion.angleTo(before)).toBeCloseTo(0);
  });

  it("falls apart into stones that all come to rest on the ground", () => {
    const { foe, run, height, thuds } = make();
    run(0.5);
    foe.begin("beaten");
    run(3.5);
    for (const name of ["head", "chest", "hips", "handL", "handR"]) expect(height(name), name).toBeLessThan(1.1);
    expect(thuds.length).toBeGreaterThan(5);
  });
});

describe("the colours of a golem", () => {
  it("are its own, and its model's as long as nobody changed them", () => {
    const plain = stoneOf({ color: "#8d9196", accent: "#ff8a3c" });
    expect(plain.glow).toBeNull();
    expect(plain.body.toArray().every((part) => Math.abs(part - 1) < 0.01)).toBe(true);
    const ice = stoneOf({ asset: { materials: { body: "#c9dfe8", glow: "#7fe3ff" } }, color: "#8d9196", accent: "#ff8a3c" } as unknown as Parameters<typeof stoneOf>[0]);
    expect(ice.glow!.getHexString()).toBe("7fe3ff");
    expect(ice.body.b).toBeGreaterThan(ice.body.r);
    // A very dark or very light one still has its cracks and its moss.
    expect(stoneOf({ color: "#000000", accent: "" }).body.r).toBeCloseTo(0.05);
  });
});
