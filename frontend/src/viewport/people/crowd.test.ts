import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PersonLook, Preview, SceneObject } from "../../types";
import { EXPLORER } from "../character/look";
import { surprise } from "../../lib/people";
import { LIES } from "../../engine/fight";
import { Foe } from "../../engine/foes";
import { Ally } from "../../engine/allies";
import { Crowd } from "./crowd";
import { Ground } from "./ground";
import { library } from "./people.testing";
import { Tailor } from "./tailor";

const LOOK: PersonLook = { ...EXPLORER, age: "adult", carries: "nothing", top: "tee" };
const somebody = (id: string, change: Partial<SceneObject> = {}): SceneObject => ({
  id, label: id, kind: "person", category: "People", position: [2, 0, 3], size: [0.56, 1.75, 0.38], rotation_y: 0.5,
  color: LOOK.jacket, accent: LOOK.trim, emissive: 0, person: LOOK, ...change,
});
const LAWN = { terrain: { size_m: 60, resolution: 3, relief_m: 0, heights: Array(9).fill(0), water_level_m: -5 }, water: { visible: false, level_m: -5 }, rivers: [], roads: [], paths: [], objects: [] } as unknown as Preview;

let crowd: Crowd, tailor: Tailor;
beforeEach(() => {
  // There are no pictures to read outside a browser.
  vi.spyOn(THREE.TextureLoader.prototype, "load").mockImplementation((_url, done) => { const texture = new THREE.Texture(); done?.(texture as never); return texture as never; });
  tailor = new Tailor(library());
  crowd = new Crowd(tailor, "middle", 10);
});
afterEach(() => { crowd.dispose(); tailor.dispose(); vi.restoreAllMocks(); });
const bodies = () => {
  const found: THREE.SkinnedMesh[] = [];
  crowd.group.traverse((item) => { if (item instanceof THREE.SkinnedMesh) found.push(item); });
  return found;
};

describe("crowd", () => {
  it("shows people on the surface under them, and only those who are in the world", async () => {
    crowd.show([somebody("a"), somebody("b", { position: [80, 0, 0] }), { ...somebody("c"), kind: "prop" }], () => 0.25);
    await crowd.ready();
    expect(bodies()).toHaveLength(2);
    expect(crowd.targets.map((target) => target.parent!.position.y)).toEqual([0.25, 0.25]);
    expect(crowd.update(0.016, new THREE.Vector3(200, 0, 0))).toBe(true);
    expect(crowd.update(0.016, new THREE.Vector3(200, 0, 0))).toBe(false);
    crowd.show([somebody("b", { position: [1, 0, 0] })], () => 0);
    expect(bodies()).toHaveLength(1);
    expect(crowd.targets[0].parent!.position.x).toBe(1);
  });

  it("puts whoever fights at the player's side where the fight says, and back home afterwards", async () => {
    const mara = somebody("mara", { parts: { ally: {} } }), ally = new Ally({}, mara), eye = new THREE.Vector3(0, 1.6, 0), at = () => crowd.targets[0].parent!;
    crowd.show([mara], () => 0.5);
    await crowd.ready();
    crowd.play(() => new Ground(LAWN as unknown as Preview));
    crowd.side([ally]);
    Object.assign(ally, { x: -4, z: 1, turn: 2, pace: 1.9, doing: "walk" });
    crowd.update(0.05, eye, eye);
    expect([at().position.x, at().position.y, at().position.z, at().rotation.y]).toEqual([-4, 0.5, 1, 2]);
    // A blow moves the arms, and whoever is down sits on the ground.
    const hips = () => bodies()[0].skeleton.bones.find(({ name }) => /hips/i.test(name))!.position.y;
    ally.pace = 0;
    ally.begin("beaten");
    const stood = hips();
    for (let i = 0; i < 60; i++) crowd.update(0.05, eye, eye);
    expect(hips()).toBeLessThan(stood * 0.5);
    crowd.side(null);
    crowd.play(null);
    expect([at().position.x, at().position.z]).toEqual([2, 3]);
  });

  it("puts an enemy where the fight has them, lets them strike and lets them sink away", async () => {
    const mara = somebody("mara", { position: [2, 0, 3] }), foe = new Foe({ moves: "float", attacks: [{ how: "cast" }] }, mara), eye = new THREE.Vector3(0, 1.6, 0), at = () => crowd.targets[0].parent!;
    crowd.show([mara], () => 0.5);
    await crowd.ready();
    crowd.play(() => new Ground(LAWN as unknown as Preview));
    crowd.side([foe]);
    Object.assign(foe, { x: -4, z: 1, turn: 2, pace: 1.9, doing: "walk" });
    crowd.update(0.05, eye, eye);
    expect([at().position.x, at().position.y, at().position.z, at().rotation.y]).toEqual([-4, 0.85, 1, 2]);
    foe.pace = 0;
    foe.begin("strike");
    for (let i = 0; i < 40; i++) { foe.since += 0.05; crowd.update(0.05, eye, eye); }
    expect(bodies()[0].skeleton.bones.every(({ quaternion }) => quaternion.toArray().every(Number.isFinite))).toBe(true);
    foe.begin("beaten");
    foe.since = LIES - 1;
    crowd.update(0.05, eye, eye);
    expect(at().visible).toBe(true);
    foe.since = LIES;
    crowd.update(0.05, eye, eye);
    expect(at().visible).toBe(false);
    // Afterwards everybody is back.
    crowd.side(null);
    expect(at().visible).toBe(true);
    crowd.play(null);
  });

  it("shows somebody who isn't in the world, facing forward with their feet on the ground", async () => {
    const model = await crowd.alone(somebody("design", { size: [0.55, 1.8, 0.4] })), box = new THREE.Box3(), eyes = new THREE.Box3();
    model.updateMatrixWorld(true);
    model.traverse((part) => {
      if (!(part instanceof THREE.SkinnedMesh)) return;
      part.skeleton.update();
      // Measured where the skeleton has put them, not where they were modelled.
      const around = new THREE.Box3().setFromObject(part, true);
      box.union(around);
      if ((part.material as THREE.Material).name.startsWith("eyes")) eyes.union(around);
    });
    expect(box.isEmpty()).toBe(false);
    expect(crowd.has("design")).toBe(false);
    expect(box.min.y).toBeCloseTo(0, 1);
    expect(box.max.y).toBeGreaterThan(1.7);
    expect(box.max.y).toBeLessThan(1.95);
    // Objects face +z, and so does whoever looks at them from the front.
    expect(eyes.max.z).toBeGreaterThan(0.03);
    expect(eyes.min.y / box.max.y).toBeGreaterThan(0.88);
  });

  it("dresses someone in full only while they are close", async () => {
    crowd.show([somebody("a")], () => 0);
    await crowd.ready();
    const [simple] = bodies(), freed = vi.fn();
    crowd.update(0.016, new THREE.Vector3(2, 1, 5));
    await crowd.ready();
    expect(bodies().length).toBeGreaterThan(5);
    expect(bodies().some(({ material }) => (material as THREE.MeshStandardMaterial).map)).toBe(true);
    bodies()[0].geometry.addEventListener("dispose", freed);
    crowd.update(0.016, new THREE.Vector3(60, 1, 5));
    expect(bodies().map(({ geometry }) => geometry)).toEqual([simple.geometry]);
    expect(freed).toHaveBeenCalled();
  });

  it("keeps someone dressed while a new look is made, and ends with the newest one", async () => {
    crowd.show([somebody("a")], () => 0);
    await crowd.ready();
    const before = bodies()[0].geometry, red = (hex: string) => somebody("a", { person: { ...LOOK, jacket: hex } });
    for (const jacket of ["#00ff00", "#ff0000"]) crowd.preview(red(jacket));
    expect(bodies()[0].geometry).toBe(before);
    await crowd.ready();
    await crowd.ready();
    const colours = bodies()[0].geometry.attributes.color, has = (test: (r: number, g: number, b: number) => boolean) => Array.from({ length: colours.count }, (_, i) => test(colours.getX(i), colours.getY(i), colours.getZ(i))).some(Boolean);
    expect(has((r, g, b) => r > 0.4 && g < 0.01 && b < 0.01)).toBe(true);
    expect(has((r, g, b) => g > 0.4 && r < 0.01 && b < 0.01)).toBe(false);
  });

  it("has bodies ready for an export with their pictures and skins, of one or of everybody", async () => {
    crowd.show([somebody("a", { position: [500, 0, 0] }), somebody("b")], () => 0);
    const one = await crowd.outfits("middle", "a");
    expect([...one.keys()]).toEqual(["a"]);
    expect(one.get("a")!.worn.every(({ geometry }) => geometry.attributes.skinIndex)).toBe(true);
    expect(one.get("a")!.worn.some(({ material }) => (material as THREE.MeshStandardMaterial).map)).toBe(true);
    expect((await crowd.outfits("middle")).size).toBe(2);
  });

  it("lets two who talk look at each other, one on a bench sit on it, and others greet the player", async () => {
    const doing = (what: PersonLook["doing"]) => ({ person: { ...LOOK, doing: what } });
    crowd.show([somebody("a", { position: [0, 0, 0], rotation_y: 0, ...doing("talk") }), somebody("b", { position: [1.2, 0, 0.4], ...doing("talk") }), somebody("c", { position: [20, 0, 0], ...doing("sit") }), somebody("d", { position: [40, 0, 0], rotation_y: 0 }),
      { ...somebody("bench"), kind: "prop", person: undefined, asset: { archetype: "bench" } as SceneObject["asset"], position: [20.4, 0, 0], size: [2.2, 0.9, 0.7] }], () => 0);
    await crowd.ready();
    const bone = (id: string, name: string) => crowd.targets.find((target) => target.userData.objectId === id)!.parent!.getObjectByName(name)!, far = new THREE.Vector3(20, 60, 0);
    for (let i = 0; i < 60; i++) crowd.update(1 / 30, far, new THREE.Vector3(40, 0, 3));
    crowd.group.updateMatrixWorld(true);
    // To the left, where b stands.
    expect(new THREE.Euler().setFromQuaternion(bone("a", "head").quaternion, "YXZ").y).toBeGreaterThan(0.3);
    expect(bone("c", "hips").getWorldPosition(new THREE.Vector3()).y).toBeLessThan(0.62);
    expect(bone("d", "handR").getWorldPosition(new THREE.Vector3()).y).toBeGreaterThan(1.4);
  });

  it("lets people walk about while Play lasts, and has everyone back home afterwards", async () => {
    const all = [somebody("a", { position: [0, 0, 0], person: { ...LOOK, doing: "walk", route: [[6, 0]], route_ends: "stop" } }), somebody("b", { position: [0, 0, 9] })];
    crowd.show(all, () => 0);
    await crowd.ready();
    const at = (id: string) => crowd.targets.find((target) => target.userData.objectId === id)!.parent!.position, eye = new THREE.Vector3(0, 3, 6);
    for (let i = 0; i < 30; i++) crowd.update(1 / 30, eye);
    expect(at("a").x).toBe(0);
    crowd.play(() => new Ground(LAWN));
    for (let i = 0; i < 60; i++) crowd.update(1 / 30, eye);
    expect(at("a").x).toBeGreaterThan(1);
    // Nobody walks through somebody else, and stepping away always works.
    expect(crowd.passes(at("a").x - 1, 0, at("a").x - 0.3, 0)).toBe(false);
    expect(crowd.passes(at("a").x - 0.3, 0, at("a").x - 0.5, 0)).toBe(true);
    for (let i = 0; i < 200; i++) crowd.update(1 / 30, eye);
    expect(at("a").x).toBeCloseTo(6, 0);
    expect(crowd.now(all)[0].position[0]).toBe(at("a").x);
    expect(at("b").z).toBe(9);
    crowd.play(null);
    expect(at("a").x).toBe(0);
    expect(crowd.now(all)).toBe(all);
  });

  it("leaves the world standing when the files of people are missing", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {}), empty = new Tailor({ body: () => Promise.reject(new Error("gone")) } as never), alone = new Crowd(empty, "middle", 10);
    alone.show([somebody("a")], () => 0);
    await alone.ready();
    expect(alone.targets).toHaveLength(1);
    expect(warned).toHaveBeenCalledOnce();
    alone.dispose();
  });
});

describe("clothes", () => {
  it("surprises with clothes that fit the person", () => {
    let at = 0;
    const random = () => (at = (at * 9301 + 49297) % 233280) / 233280;
    for (let i = 0; i < 60; i++) {
      const child = surprise({ ...LOOK, age: "child" }, random), woman = surprise({ ...LOOK, body: "woman" }, random);
      expect(child.beard).toBe("none");
      expect(child.hairstyle).not.toBe("bald");
      expect(child.top).not.toBe("dress");
      expect(woman.beard).toBe("none");
    }
  });

  const place = (id: string) => crowd.targets.find((target) => target.userData.objectId === id)!.parent!.position.clone();
  /** Starts Play on an empty lawn. Returns where the first of them stands. */
  const playing = async (people: SceneObject[]) => {
    crowd.show(people, () => 0);
    await crowd.ready();
    crowd.play(() => new Ground(LAWN));
    return place(people[0].id);
  };

  it("stops to talk to the player, face to face, and goes on afterwards", async () => {
    const start = await playing([somebody("a", { person: { ...LOOK, doing: "stroll" } })]), player = new THREE.Vector3(2, 0, 5);
    for (let i = 0; i < 60 * 12; i++) crowd.update(1 / 60, player, player);
    const met = place("a");
    player.set(met.x + 1.5, 0, met.z);
    crowd.talk("a");
    for (let i = 0; i < 120; i++) crowd.update(1 / 60, player, player);
    expect(met.distanceTo(start)).toBeGreaterThan(1);
    expect(place("a").distanceTo(met)).toBeLessThan(0.05);
    expect(Math.sin(crowd.targets[0].parent!.rotation.y)).toBeCloseTo(1, 1);
    crowd.talk(null);
    for (let i = 0; i < 60 * 25; i++) crowd.update(1 / 60, new THREE.Vector3(90, 0, 90));
    expect(place("a").distanceTo(met)).toBeGreaterThan(1);
  });

  it("walks to a new place during Play instead of appearing there", async () => {
    const start = await playing([somebody("a")]), far = new THREE.Vector3(90, 0, 90);
    crowd.show([somebody("a", { position: [14, 0, 3], rotation_y: 2 })], () => 0);
    expect(place("a")).toEqual(start);
    for (let i = 0; i < 60; i++) crowd.update(1 / 60, far);
    expect(place("a").distanceTo(start)).toBeGreaterThan(0.2);
    expect(place("a").distanceTo(start)).toBeLessThan(3);
    for (let i = 0; i < 60 * 20; i++) crowd.update(1 / 60, far);
    expect(place("a").toArray()).toEqual([14, 0, 3]);
    expect(crowd.targets[0].parent!.rotation.y).toBe(2);
  });
});
