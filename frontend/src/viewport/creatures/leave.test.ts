import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { SceneObject } from "../../types";
import { toGlb } from "../worldExport";
import { finished, type Model } from "./build";
import { coatsOf } from "./den";
import { isBeast, Leavers } from "./leave";
import { boneName, movesOf, type Moves } from "./moves";
import { creatureKey, sculpt, type CreatureRecipe } from "./recipe";
import { unwrap } from "./unwrap";

// Its pictures are drawn on a graphics card, which a test hasn't got.
vi.mock("./skinPictures", () => ({ skinPictures: () => ({ BaseColor: null, Normal: null, ORM: null, Hair: null }) }));

/** Enough of the browser's file reader for the exporter. */
class Reader {
  result: ArrayBuffer | null = null;
  onloadend: (() => void) | null = null;
  readAsArrayBuffer(blob: Blob) { void blob.arrayBuffer().then((data) => { this.result = data; this.onloadend?.(); }); }
}

const recipe = (kind: string) => ({ params: { kind }, materials: { body: "#9c9184", trim: "#d6cbb8", glass: "#3d342c", glow: "#c99a35" } }) as unknown as CreatureRecipe;
const thing = (kind: string, tall: number, more: Partial<SceneObject> = {}) => ({
  id: kind, label: `Old ${kind}`, kind: "prop", prop_kind: "creature", position: [4, 1, -2], rotation_y: 0.7, size: [tall, tall, tall * 1.5], color: "#9c9184", accent: "#d6cbb8",
  asset: { archetype: "creature", ...recipe(kind) }, parts: { foe: { attacks: [{ how: "strike" }, { how: "charge" }, { how: "strike" }] } }, ...more,
}) as unknown as SceneObject;
const moved = (kind: string, tall: number) => { const key = creatureKey(recipe(kind)), model = finished(sculpt(key)), object = thing(kind, tall); return { model, ...movesOf(model, coatsOf(key, model), object.parts!.foe!, object) }; };

beforeEach(() => { vi.stubGlobal("FileReader", Reader); });
afterEach(() => { vi.unstubAllGlobals(); });

describe("the movements of a creature", () => {
  let wolf: Moves & { model: Model }, dragon: typeof wolf;
  beforeAll(() => { wolf = moved("wolf", 1); dragon = moved("dragon", 3); }, 60_000);

  it("has a clip for everything it does, each way of fighting once, and flying only with wings", () => {
    expect(wolf.clips.map(({ name }) => name)).toEqual(["Stand", "Walk", "Run", "Wait", "Roar", "Strike", "Charge", "Hit", "Sleep", "Fall"]);
    expect(dragon.clips.map(({ name }) => name)).toEqual(expect.arrayContaining(["Hover", "Fly", "Airstrike", "Aircharge"]));
    for (const { name } of dragon.clips) expect(name).not.toContain(" ");
    expect(wolf.speeds.Run).toBeGreaterThan(wolf.speeds.Walk * 2);
  });

  it("ends what repeats where it began", () => {
    for (const name of ["Stand", "Walk", "Run", "Wait", "Sleep"]) for (const { name: bone, times, values } of THREE.AnimationClip.findByName(wolf.clips, name)!.tracks) {
      const size = values.length / times.length;
      for (let k = 0; k < size; k++) expect(values[values.length - size + k], `${name} ${bone}`).toBeCloseTo(values[k], 5);
    }
  });

  it("keeps every bone out of the ground, also when it falls or sleeps", () => {
    for (const [{ root, clips }, tall] of [[wolf, 1], [dragon, 3]] as const) {
      const mixer = new THREE.AnimationMixer(root), at = new THREE.Vector3();
      for (const clip of clips) {
        mixer.stopAllAction();
        mixer.clipAction(clip).play();
        for (let time = 0; time < clip.duration; time += 0.1) {
          mixer.setTime(time);
          root.updateMatrixWorld(true);
          root.traverse((bone) => { expect(bone.getWorldPosition(at).y, `${bone.name} in ${clip.name} at ${time.toFixed(1)}`).toBeGreaterThan(-0.06 * tall); });
        }
      }
      mixer.stopAllAction();
    }
  });

  it("names its bones as other programs do", () => {
    expect(boneName("armAL")).toBe("upperarm_L");
    expect(new Set(wolf.bones.map(({ name }) => name)).size).toBe(wolf.bones.length);
    for (const { name } of wolf.bones) expect(name).toMatch(/^[a-z][a-z0-9_]*(_[LR])?$/);
  });
});

describe("a skin laid out flat", () => {
  it("keeps every face, inside the picture and apart from the others", () => {
    const model = finished(sculpt(creatureKey(recipe("wolf")))), source = model.parts[0].levels[1], side = 1024;
    const { geometry, used } = unwrap(source, side, 8), uv = geometry.attributes.uv, index = geometry.index!.array;
    expect(index.length).toBe(source.index!.count);
    for (const value of uv.array) { expect(value).toBeGreaterThanOrEqual(0); expect(value).toBeLessThanOrEqual(1); }
    expect(used).toBeGreaterThan(0.35);
    // Each dot of the picture belongs to one face at most.
    const taken = new Uint8Array(side * side);
    let dots = 0, twice = 0;
    for (let i = 0; i < index.length; i += 3) {
      const [ax, ay, bx, by, cx, cy] = [0, 1, 2].flatMap((k) => [uv.getX(index[i + k]) * side, uv.getY(index[i + k]) * side]), area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (Math.abs(area) < 1e-6) continue;
      for (let y = Math.floor(Math.min(ay, by, cy)); y <= Math.max(ay, by, cy); y++) for (let x = Math.floor(Math.min(ax, bx, cx)); x <= Math.max(ax, bx, cx); x++) {
        const px = x + 0.5, py = y + 0.5, u = ((bx - px) * (cy - py) - (by - py) * (cx - px)) / area, v = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) / area;
        if (u <= 0.001 || v <= 0.001 || u + v >= 0.999) continue;
        dots++;
        if (taken[y * side + x]) twice++;
        taken[y * side + x] = 1;
      }
    }
    expect(dots).toBeGreaterThan(side * side * 0.35);
    expect(twice / dots).toBeLessThan(0.002);
  }, 30_000);
});

describe("a creature that leaves", () => {
  it("opens again with its skeleton, its skin and its movements, where it stands and as tall as it is", async () => {
    const leavers = new Leavers(null as unknown as THREE.WebGLRenderer, 512, 1), { group, clips } = await leavers.bring(thing("wolf", 1.4));
    group.traverse((part) => { if (part instanceof THREE.Mesh) for (const one of [part.material].flat() as THREE.MeshStandardMaterial[]) one.map = one.normalMap = one.roughnessMap = one.metalnessMap = one.emissiveMap = null; });
    group.animations = clips;
    const file = await toGlb(group), read = await new Promise<GLTF>((done, failed) => void file.arrayBuffer().then((data) => new GLTFLoader().parse(data, "", done, failed)));
    expect(read.animations.map(({ name }) => name)).toEqual(clips.map(({ name }) => name));
    const skins: THREE.SkinnedMesh[] = [], all = new THREE.Box3(), mixer = new THREE.AnimationMixer(read.scene);
    read.scene.traverse((part) => { if (part instanceof THREE.SkinnedMesh) skins.push(part); });
    mixer.clipAction(THREE.AnimationClip.findByName(read.animations, "Stand")!).play();
    mixer.setTime(1);
    read.scene.updateMatrixWorld(true);
    for (const skin of skins) { skin.skeleton.update(); skin.computeBoundingBox(); all.union(skin.boundingBox!.clone().applyMatrix4(skin.matrixWorld)); }
    expect(skins[0].skeleton.bones.length).toBeGreaterThan(20);
    expect(all.min.y).toBeGreaterThan(0.95);
    expect(all.min.y).toBeLessThan(1.05);
    expect(all.max.y - all.min.y).toBeGreaterThan(1.2);
    expect(all.max.y - all.min.y).toBeLessThan(1.8);
    const middle = all.getCenter(new THREE.Vector3());
    expect(Math.hypot(middle.x - 4, middle.z + 2)).toBeLessThan(0.6);
    expect(read.scene.getObjectByName("Old_wolf")?.userData.height_m).toBe(1.4);
    leavers.dispose();
  }, 60_000);

  it("shares its shape and its skin with others like it, and takes only the clips that are asked for", async () => {
    const leavers = new Leavers(null as unknown as THREE.WebGLRenderer, 512, 1), one = await leavers.bring(thing("slime", 1), { only: ["Stand", "Walk"], title: (name) => `Blob ${name}` }), other = await leavers.bring(thing("slime", 1, { id: "second", position: [0, 0, 0] }));
    expect(one.clips.map(({ name }) => name)).toEqual(["Blob Stand", "Blob Walk"]);
    const skin = ({ group }: typeof one) => group.children.find((part): part is THREE.SkinnedMesh => part instanceof THREE.SkinnedMesh)!;
    expect(skin(one).geometry).toBe(skin(other).geometry);
    expect(skin(one).skeleton).not.toBe(skin(other).skeleton);
    leavers.dispose();
  }, 60_000);

  it("is only for the bodies that the studio models itself", () => {
    expect(isBeast(thing("wolf", 1))).toBe(true);
    expect(isBeast(thing("wolf", 1, { prop_kind: "bench" } as Partial<SceneObject>))).toBe(false);
    expect(isBeast(thing("wolf", 1, { asset: { archetype: "own_model" } } as unknown as Partial<SceneObject>))).toBe(false);
  });
});
