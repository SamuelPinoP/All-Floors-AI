import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { PersonLook } from "../../types";
import { EXPLORER } from "../character/look";
import { build, type Built } from "./build";
import { make } from "./make";
import { library } from "./people.testing";
import { picturesOf, portionGeometry } from "./pictures";
import { recipeOf } from "./recipe";

const LOOK: PersonLook = { ...EXPLORER, age: "adult", carries: "nothing", top: "tee" }, files = library();
const BODIES = ["man", "woman"] as const;
const height = ({ portions }: Built) => portions[0].position.reduce((most, value, i) => (i % 3 === 1 ? Math.max(most, value) : most), 0);

describe("making people", () => {
  it("has pieces that were all made for this body", async () => {
    const { count } = (await files.body()).meta;
    for (const file of Object.keys(import.meta.glob("../../../public/people/*.bin"))) {
      const name = file.split("/").pop()!.replace(".bin", "");
      if (name !== "body" && name !== "features") expect((await files.piece(name)).meta.body, name).toBe(count);
    }
  });

  it("has the files for every kind of top, hair, beard, hat and shoe", async () => {
    const looks: Partial<PersonLook>[] = [];
    for (const body of BODIES) {
      for (const top of ["jacket", "coat", "shirt", "tee", "dress"] as const) looks.push({ body, top });
      for (const hairstyle of ["tousled", "short", "bun", "long", "ponytail", "curly", "bald"] as const) looks.push({ body, hairstyle });
    }
    looks.push({ beard: "full" }, { beard: "moustache" }, { hat: "cap" }, { hat: "straw" }, { hat: "beanie" }, { shoes: "shoes" }, { carries: "pack" }, { carries: "scarf" }, { age: "elder" }, { age: "child" });
    for (const change of looks) for (const face of ["a", "b", "c"]) {
      const { portions, joints } = await make(files, { look: { ...LOOK, ...change }, height: 1.7, face, detail: "far" }), count = Object.keys(joints).length;
      expect(portions).toHaveLength(1);
      const [{ position, color, skinIndex, skinWeight, index }] = portions;
      expect(index.length / 3).toBeGreaterThan(1500);
      expect(index.length / 3).toBeLessThan(5500);
      expect(position.every(Number.isFinite) && color.every(Number.isFinite)).toBe(true);
      expect(index.every((v) => v < position.length / 3)).toBe(true);
      expect(skinIndex.every((bone) => bone < count)).toBe(true);
      for (let v = 0; v < skinWeight.length; v += 4) expect(skinWeight[v] + skinWeight[v + 1] + skinWeight[v + 2] + skinWeight[v + 3]).toBe(255);
    }
  }, 60_000);

  it("makes everyone as tall as they should be, and a child's head bigger for its height", async () => {
    const head = ({ joints, height: tall }: Built) => (tall - joints.head[1]) / tall, tall = ({ joints, head: size = 1, ...built }: Built) => joints.head[1] + (height({ joints, ...built }) - joints.head[1]) * size;
    const grown = await make(files, { look: LOOK, height: 1.8, face: "a", detail: "near" }), child = await make(files, { look: { ...LOOK, age: "child" }, height: 1.1, face: "a", detail: "near" });
    expect(tall(grown)).toBeCloseTo(1.8, 1);
    expect(tall(child)).toBeCloseTo(1.1, 1);
    expect(head(child)).toBeGreaterThan(head(grown) * 1.15);
  });

  it("always gives one person the same face, and another person another one", async () => {
    const { meta } = await files.body(), face = async (name: string) => (await build(files, { ...recipeOf(LOOK, 1.8, name, meta.skins), outfit: "tee" }, "near")).portions[0].position;
    expect(await face("Ada")).toEqual(await face("Ada"));
    const [ada, ben] = [await face("Ada"), await face("Ben")];
    expect(ada.some((value, i) => Math.abs(value - ben[i]) > 0.004)).toBe(true);
  });

  it("draws hats and scarves with woven cloth, and has every picture that somebody is drawn with", async () => {
    const there = new Set(Object.keys(import.meta.glob("../../../public/people/*.webp")).map((file) => file.split("/").pop()!.replace(".webp", "")));
    const cloth: [Partial<PersonLook>, string[]][] = [[{ hat: "straw" }, ["hat-straw", "hat-cloth"]], [{ hat: "cap" }, ["hat-cloth"]], [{ hat: "beanie", carries: "scarf" }, ["hat-knit"]], [{ beard: "full", hairstyle: "short" }, []]];
    for (const [change, pictures] of cloth) for (const detail of ["near", "middle"] as const) {
      const { portions } = await make(files, { look: { ...LOOK, ...change }, height: 1.7, face: "a", detail });
      expect(portions.map(({ picture }) => picture).filter((picture) => picture.startsWith("hat-"))).toEqual(pictures);
      for (const portion of portions) {
        expect(picturesOf(portion).filter((picture) => !there.has(picture))).toEqual([]);
        if (portion.picture) expect(portion.uv).toHaveLength((portion.position.length / 3) * 2);
        for (let v = 0; v < portion.normals.length; v += 3) expect(Math.hypot(portion.normals[v], portion.normals[v + 1], portion.normals[v + 2])).toBeCloseTo(1, 3);
      }
    }
  });

  it("shows skin in an open collar, not the back of the clothes", async () => {
    const { meta } = await files.body(), outfits = Object.keys((await files.body()).arrays).filter((name) => name.endsWith(".gone")).map((name) => name.replace(".gone", ""));
    expect(outfits.length).toBeGreaterThan(12);
    for (const outfit of outfits) for (const body of BODIES) {
      const { portions, joints } = await build(files, { ...recipeOf({ ...LOOK, body }, 1.8, "a", meta.skins), outfit }, "near"), looking = new THREE.Raycaster();
      const group = new THREE.Group();
      for (const portion of portions.filter(({ picture }) => /^(skin|outfit)/.test(picture))) group.add(new THREE.Mesh(portionGeometry(portion), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })));
      const holes: string[] = [];
      for (let y = joints.neck[1] - 0.02; y > joints.hips[1] + 0.1; y -= 0.012) for (const x of [-0.021, -0.011, 0.001, 0.012, 0.022]) {
        looking.set(new THREE.Vector3(x, y, 1), new THREE.Vector3(0, 0, -1));
        const [first] = looking.intersectObject(group);
        if (!first || first.face!.normal.z < 0 && first.point.z < 0) holes.push(`${x} ${y.toFixed(2)}`);
      }
      expect(holes, `${outfit} on a ${body}`).toEqual([]);
    }
  }, 60_000);

  it("flattens hair under a hat", async () => {
    const over = async (hat: PersonLook["hat"]) => { const { meta } = await files.body(), recipe = { ...recipeOf({ ...LOOK, hat }, 1.8, "a", meta.skins), hair: "afro" }; return (await build(files, recipe, "near")).portions.find(({ picture }) => picture === "hair-afro")!.position; };
    const top = (list: Float32Array) => list.reduce((most, value, i) => (i % 3 === 1 ? Math.max(most, value) : most), 0);
    expect(top(await over("cap"))).toBeLessThan(top(await over("none")) - 0.004);
  });
});
