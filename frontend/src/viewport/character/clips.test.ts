import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SceneObject } from "../../types";
import { make } from "../people/make";
import { library } from "../people/people.testing";
import { portionGeometry } from "../people/pictures";
import type { Outfit } from "../people/tailor";
import { personModel, toGlb } from "../worldExport";
import { CLIPS } from "./clips";
import { EXPLORER } from "./look";

/** Enough of the browser's file reader for the exporter. */
class Reader {
  result: ArrayBuffer | null = null;
  onloadend: (() => void) | null = null;
  readAsArrayBuffer(blob: Blob) { void blob.arrayBuffer().then((data) => { this.result = data; this.onloadend?.(); }); }
}

async function outfit(): Promise<Outfit> {
  const { portions, ...rig } = await make(library(), { look: { ...EXPLORER, age: "adult", carries: "nothing", top: "tee" }, height: 1.8, face: "Ada", detail: "middle" });
  return { ...rig, worn: portions.map((portion) => ({ geometry: portionGeometry(portion), material: Object.assign(new THREE.MeshStandardMaterial({ vertexColors: true }), { name: portion.picture || "extras" }) })) };
}
const ada = { id: "ada", label: "Ada", kind: "person", position: [3, 0, -2], size: [0.5, 1.8, 0.4], rotation_y: 1 } as unknown as SceneObject;

beforeEach(() => { vi.stubGlobal("FileReader", Reader); });
afterEach(() => { vi.unstubAllGlobals(); });

describe("clips for other programs", () => {
  it("writes a skeleton, a skin and every clip into a GLB that opens again as the same person", async () => {
    const { group, clips } = personModel(ada, await outfit());
    group.animations = clips;
    const file = await toGlb(group);
    const read = await new Promise<GLTF>((done, failed) => void file.arrayBuffer().then((data) => new GLTFLoader().parse(data, "", done, failed)));
    expect(read.animations.map(({ name }) => name)).toEqual(Object.keys(CLIPS));
    const skins: THREE.SkinnedMesh[] = [];
    read.scene.traverse((part) => { if (part instanceof THREE.SkinnedMesh) skins.push(part); });
    expect(skins.length).toBeGreaterThan(5);
    expect(skins[0].skeleton.bones.length).toBeGreaterThan(50);
    const box = () => {
      read.scene.updateMatrixWorld(true);
      const all = new THREE.Box3();
      for (const skin of skins) { skin.skeleton.update(); skin.computeBoundingBox(); all.union(skin.boundingBox!.clone().applyMatrix4(skin.matrixWorld)); }
      return all;
    };
    const mixer = new THREE.AnimationMixer(read.scene), play = (name: string, at: number) => {
      mixer.stopAllAction();
      mixer.clipAction(THREE.AnimationClip.findByName(read.animations, name)!).play();
      mixer.setTime(at);
      return box();
    };
    // Life-sized, on the ground, where they stand in the world.
    const stand = play("Stand", 1), middle = stand.getCenter(new THREE.Vector3());
    expect(stand.min.y).toBeCloseTo(0, 1);
    expect(stand.max.y).toBeGreaterThan(1.7);
    expect(stand.max.y).toBeLessThan(1.95);
    expect(Math.hypot(middle.x - 3, middle.z + 2)).toBeLessThan(0.25);
    expect(play("Sit", 1).max.y).toBeLessThan(1.5);
    const hand = (clip: string) => { play(clip, 1); return read.scene.getObjectByName("handR")!.getWorldPosition(new THREE.Vector3()).y; };
    expect(hand("Stand")).toBeLessThan(1);
    expect(hand("Wave")).toBeGreaterThan(1.4);
    // In a run the feet leave the ground now and then.
    const lows = Array.from({ length: 20 }, (_, i) => play("Run", i * 0.05).min.y);
    expect(Math.max(...lows)).toBeGreaterThan(0.02);
  });

  it("ends every clip where it starts, with no jump on the way", async () => {
    for (const clip of personModel(ada, await outfit()).clips) for (const track of clip.tracks) {
      const size = track.getValueSize(), { values, times } = track, last = times.length - 1;
      if (!last) continue;
      expect(times[last]).toBeCloseTo(clip.duration, 5);
      const at = (key: number) => Array.from(values.slice(key * size, (key + 1) * size));
      const apart = (a: number[], b: number[]) => size === 4 ? new THREE.Quaternion(...a).normalize().angleTo(new THREE.Quaternion(...b).normalize()) : Math.hypot(...a.map((value, i) => value - b[i]));
      expect(apart(at(0), at(last))).toBeLessThan(1e-3);
      for (let key = 1; key <= last; key++) expect(apart(at(key - 1), at(key)), `${clip.name} ${track.name} ${key}`).toBeLessThan(0.75);
    }
  });
});
