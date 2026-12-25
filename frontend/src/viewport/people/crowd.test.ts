import * as THREE from "three";
import { afterEach, describe, expect, it } from "vitest";
import type { PersonLook, SceneObject } from "../../types";
import { sculptFigure } from "../character/figure";
import { EXPLORER } from "../character/look";
import { surprise } from "../../lib/people";
import { Crowd } from "./crowd";
import { Workshop } from "./workshop";

const LOOK: PersonLook = { ...EXPLORER, age: "adult", carries: "nothing", top: "tee" };
const somebody = (id: string, change: Partial<SceneObject> = {}): SceneObject => ({
  id, label: id, kind: "person", category: "People", position: [2, 0, 3], size: [0.56, 1.75, 0.38], rotation_y: 0.5,
  color: LOOK.jacket, accent: LOOK.trim, emissive: 0, person: LOOK, ...change,
});

let crowd: Crowd;
afterEach(() => crowd?.dispose());
const bodies = () => {
  const found: THREE.SkinnedMesh[] = [];
  crowd.group.traverse((item) => { if (item instanceof THREE.SkinnedMesh) found.push(item); });
  return found;
};

describe("crowd", () => {
  it("shows people on the surface under them, and only those who are in the world", async () => {
    crowd = new Crowd(4, true);
    crowd.show([somebody("a"), somebody("b", { position: [8, 0, 0] }), { ...somebody("c"), kind: "prop" }], () => 0.25);
    await crowd.ready();
    expect(bodies()).toHaveLength(2);
    expect(crowd.targets.map((target) => target.parent!.position.y)).toEqual([0.25, 0.25]);
    expect(crowd.update(0.016, new THREE.Vector3())).toBe(true);
    expect(crowd.update(0.016, new THREE.Vector3())).toBe(false);
    crowd.show([somebody("b", { position: [1, 0, 0] })], () => 0);
    expect(bodies()).toHaveLength(1);
    expect(crowd.targets[0].parent!.position.x).toBe(1);
  });

  it("shares one body between people who differ in colour, and frees only what is theirs", async () => {
    crowd = new Crowd(4, true);
    crowd.show([somebody("a"), somebody("b", { person: { ...LOOK, jacket: "#ff0000" } })], () => 0);
    await crowd.ready();
    const [a, b] = bodies().map((body) => body.geometry);
    expect(a.attributes.position).toBe(b.attributes.position);
    expect(a.attributes.color).not.toBe(b.attributes.color);
    crowd.show([somebody("b", { person: { ...LOOK, jacket: "#ff0000" } })], () => 0);
    expect(b.attributes.position.count).toBeGreaterThan(1000);
  });

  it("keeps someone dressed while a new look is made, and ends with the newest one", async () => {
    crowd = new Crowd(4, true);
    crowd.show([somebody("a")], () => 0);
    await crowd.ready();
    const before = bodies()[0].geometry;
    for (const jacket of ["#00ff00", "#0000ff"]) crowd.preview(somebody("a", { person: { ...LOOK, jacket } }));
    expect(bodies()[0].geometry).toBe(before);
    await crowd.ready();
    const wanted = new Workshop().make({ ...LOOK, jacket: "#0000ff" }, 4).color;
    expect(bodies()[0].geometry.attributes.color.array).toEqual(wanted);
  });

  it("stands someone still for an export, life-sized and with their feet on the ground", async () => {
    crowd = new Crowd(4, true);
    crowd.show([somebody("a", { size: [0.38, 1.2, 0.26], person: { ...LOOK, age: "child" } })], () => 0);
    await crowd.ready();
    const body = crowd.still("a")!;
    body.computeBoundingBox();
    expect(body.boundingBox!.min.y).toBeCloseTo(0, 1);
    expect(body.boundingBox!.max.y).toBeCloseTo(1.2, 1);
    expect(crowd.still("nobody")).toBeNull();
  });
});

describe("clothes", () => {
  it("models every kind of top, hat, hair and shoe without holes in the weights", () => {
    const looks: Partial<PersonLook>[] = [
      { top: "dress", hairstyle: "long", body: "woman" }, { top: "coat", hat: "beanie", beard: "full" }, { top: "shirt", hat: "straw", hairstyle: "short", beard: "moustache" },
      { top: "tee", hat: "cap", hairstyle: "curly" }, { top: "jacket", hairstyle: "ponytail", carries: "scarf", shoes: "shoes" }, { hairstyle: "bald" },
    ];
    for (const change of looks) {
      const { position, color, skinWeight, index } = sculptFigure({ ...LOOK, ...change }, 4);
      expect(index.length).toBeGreaterThan(3000);
      expect([...position, ...color].every(Number.isFinite)).toBe(true);
      for (let i = 0; i < skinWeight.length; i += 4) expect(skinWeight[i] + skinWeight[i + 1] + skinWeight[i + 2] + skinWeight[i + 3]).toBeCloseTo(1, 4);
    }
  });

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
});
