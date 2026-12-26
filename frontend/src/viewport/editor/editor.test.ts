import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { toWorkOn } from "../models/dress";
import { openGlb } from "../models/glbFile";
import { Clay } from "./clay";
import { added, boxOf, copied, cut, mirrored, openDraft, painted, pivotOf, posed, reshaped, split, stepBy, stepOn, stepsFrom, topOf, unpainted, without, type Draft } from "./draft";
import { readPartTalk } from "../../lib/partTalk";
import { doPartTalk } from "./talk";
import { writeDraft } from "./write";

const { readFile } = await import("node:fs/promises" as string) as { readFile: (path: string) => Promise<Uint8Array> };
const file = async (path: string) => new Uint8Array(await readFile(`public/models/${path}`)).buffer;
const car = async () => openDraft(toWorkOn(await file("cars/sedan.glb")).buffer);
const named = (draft: Draft, name: string) => draft.find((part) => part.name === name)!;

beforeAll(() => {
  // Pictures aren't looked at here, and there is no browser to open them.
  vi.stubGlobal("self", { URL: { createObjectURL: () => "", revokeObjectURL: () => undefined } });
  vi.spyOn(THREE.TextureLoader.prototype, "load").mockImplementation((_, done) => { const texture = new THREE.Texture(); done?.(texture as never); return texture as never; });
  vi.spyOn(THREE.ImageBitmapLoader.prototype, "load").mockImplementation((_, done) => { done?.({} as never); });
});

describe("a model that is edited", () => {
  it("opens as named parts, each with its surfaces and the place it turns around", async () => {
    const { draft } = await car(), door = named(draft, "Door FL");
    expect(draft.map(({ name }) => name)).toEqual(expect.arrayContaining(["Body", "Door FL", "Wheel RR", "Steering wheel"]));
    expect(door.skins.map(({ surface }) => surface.name)).toEqual(["M_Car_Paint", "M_Car_Trim", "M_Car_Glass"]);
    // A door turns at its hinge.
    expect(pivotOf(door).toArray()).toEqual(door.position);
  });

  it("leaves the lighter copies and the shapes to collide with out of a brought file", async () => {
    const { draft } = await openDraft(toWorkOn(await file("rocks/granite_boulder_a.glb")).buffer);
    expect(draft.map(({ name }) => name)).toEqual(["granite boulder a"]);
  });

  it("changes one part and keeps the older version to go back to", async () => {
    const { draft } = await car(), door = named(draft, "Door FL"), red = painted(draft, door.id, 0, { color: "#c01818" }, false);
    expect(named(red, "Door FL").skins[0].surface.look?.color).toBe("#c01818");
    expect(named(red, "Door FR")).toBe(named(draft, "Door FR"));
    expect(named(draft, "Door FL").skins[0].surface.look).toBeNull();
    const plain = unpainted(painted(red, door.id, 0, { metalness: 1 }, false), door.id, 0);
    expect(named(plain, "Door FL").skins[0].surface).toBe(door.skins[0].surface);
    const all = painted(draft, door.id, 0, { color: "#c01818" }, true);
    expect(all.filter((part) => part.skins.some(({ surface }) => surface.look)).length).toBeGreaterThan(4);
    let steps = stepOn(stepsFrom(draft), red);
    steps = stepBy(steps, -1);
    expect(steps.all[steps.at]).toBe(draft);
    expect(stepBy(steps, 1).at).toBe(1);
    // Something new after going back drops what was undone.
    expect(stepOn(steps, all).all).toEqual([draft, all]);
  });

  it("copies, mirrors, adds and takes away parts", async () => {
    const { draft } = await car(), door = named(draft, "Door FL"), left = boxOf([door]).getCenter(new THREE.Vector3()).x, middle = boxOf(draft).getCenter(new THREE.Vector3()).x;
    const other = mirrored(draft, door.id), there = other.draft.find(({ id }) => id === other.id)!;
    expect(boxOf([there]).getCenter(new THREE.Vector3()).x - middle).toBeCloseTo(middle - left, 3);
    expect(copied(draft, door.id).draft).toHaveLength(draft.length + 1);
    expect(without(draft, door.id)).toHaveLength(draft.length - 1);
    const more = added(draft, "ring"), ring = more.draft.find(({ id }) => id === more.id)!;
    expect(boxOf([ring]).min.y).toBeGreaterThan(boxOf(draft).max.y - 0.05);
  });

  it("cuts marked triangles out as a part of their own, and refuses all or none of them", async () => {
    const { draft } = await car(), body = named(draft, "Body"), marks = topOf(body)!, next = cut(draft, body.id, marks, "Roof")!, roof = next.draft.find(({ id }) => id === next.id)!;
    expect(roof.skins[0].geometry.index!.count / 3).toBe(marks[0].size);
    // Its other surfaces have nothing marked, so they are the file's own, untouched.
    expect(named(next.draft, "Body").skins.slice(1)).toEqual(body.skins.slice(1));
    expect(cut(draft, body.id, body.skins.map(() => new Set<number>()))).toBeNull();
    expect(cut(draft, body.id, body.skins.map(({ geometry }) => new Set(Array.from({ length: geometry.index!.count / 3 }, (_, i) => i))))).toBeNull();
  });

  it("is written with the model's own pictures and untouched shapes, byte for byte", async () => {
    const { draft, source } = await car(), door = named(draft, "Door FL"), body = named(draft, "Body");
    let next = posed(painted(draft, body.id, 0, { color: "#c01818", roughness: 0.4 }, false), door.id, { turn: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 1).toArray() as [number, number, number, number] });
    next = added(without(next, named(next, "Steering wheel").id), "box").draft;
    const { json, data } = openGlb(writeDraft(source, next, "My car").buffer), pictures = (glb: typeof source) => glb.json.images!.map(({ bufferView }) => { const { byteOffset = 0, byteLength } = glb.json.bufferViews![bufferView!]; return Array.from(glb.data.subarray(byteOffset, byteOffset + byteLength)); });
    expect(pictures({ json, data })).toEqual(pictures(source));
    const names = json.nodes!.map(({ name }) => name);
    expect(names).toContain("Box");
    expect(names).not.toContain("SteeringWheel");
    expect(json.materials!.map(({ name }) => name)).toEqual(expect.arrayContaining(["M_Car_Paint", "M_Car_Paint Body", "Box surface"]));
    // Untouched names stay as games know them.
    expect(json.nodes!.find(({ name }) => name === "Door_FL")!.rotation).toEqual(named(next, "Door FL").turn);
    // It opens again with the same parts in the same places.
    const again = await openDraft(writeDraft(source, next, "My car").buffer);
    expect(again.draft.map(({ name }) => name).sort()).toEqual(next.map(({ name }) => name).sort());
    expect(boxOf(again.draft).max.distanceTo(boxOf(next).max)).toBeLessThan(1e-4);
    await new GLTFLoader().parseAsync(writeDraft(source, next, "My car").buffer, "");
  });
});

describe("clay", () => {
  const ball = () => new THREE.SphereGeometry(1, 32, 24);
  const reach = (shapes: THREE.BufferGeometry[]) => { const box = new THREE.Box3(); for (const shape of shapes) { shape.computeBoundingBox(); box.union(shape.boundingBox!); } return box; };

  it("moves the corners that share a place together, so nothing tears", () => {
    const box = new THREE.BoxGeometry(1, 1, 1, 4, 4, 4), clay = new Clay([box]);
    clay.touch("pull", new THREE.Vector3(0.5, 0.5, 0.5), 0.6, 1);
    const [next] = clay.shaped(), at = next.getAttribute("position"), before = box.getAttribute("position"), seen = new Map<string, string>();
    for (let i = 0; i < at.count; i++) {
      const place = [before.getX(i), before.getY(i), before.getZ(i)].map((value) => value.toFixed(4)).join(), now = [at.getX(i), at.getY(i), at.getZ(i)].map((value) => value.toFixed(4)).join();
      expect(seen.get(place) ?? now).toBe(now);
      seen.set(place, now);
    }
    expect(reach([next]).max.x).toBeGreaterThan(0.52);
    // The box's flat sides away from the touch keep their hard edges.
    expect(Array.from(next.getAttribute("normal").array).filter((value) => Math.abs(Math.abs(value) - 1) < 1e-6).length).toBeGreaterThan(40);
  });

  it("smooths bumps without shrinking the part", () => {
    const rough = ball(), at = rough.getAttribute("position");
    for (let i = 0; i < at.count; i++) { const by = 1 + (Math.sin(at.getX(i) * 40) + Math.sin(at.getY(i) * 37)) * 0.02; at.setXYZ(i, at.getX(i) * by, at.getY(i) * by, at.getZ(i) * by); }
    const uneven = (shape: THREE.BufferGeometry) => { const places = shape.getAttribute("position"); let sum = 0; for (let i = 0; i < places.count; i++) sum += Math.abs(Math.hypot(places.getX(i), places.getY(i), places.getZ(i)) - 1); return sum / places.count; };
    const clay = new Clay([rough]);
    clay.smooth(8);
    const [even] = clay.shaped();
    expect(uneven(even)).toBeLessThan(uneven(rough) * 0.75);
    expect(reach([even]).max.y).toBeGreaterThan(0.95);
  });

  it("grabs, pushes in and leaves the rest alone", () => {
    const clay = new Clay([ball()]), top = new THREE.Vector3(0, 1, 0);
    clay.touch("grab", top, 0.5, 1, new THREE.Vector3(0, 0.4, 0));
    expect(reach(clay.shaped()).max.y).toBeCloseTo(1.4, 2);
    expect(reach(clay.shaped()).min.y).toBeCloseTo(-1, 4);
  });

  it("splits a part into the pieces that don't touch", async () => {
    const left = ball(), right = new THREE.BoxGeometry(1, 1, 1), shape = new THREE.BufferGeometry(), count = left.getAttribute("position").count;
    for (const [name, size] of [["position", 3], ["normal", 3], ["uv", 2]] as const) shape.setAttribute(name, new THREE.Float32BufferAttribute([...left.getAttribute(name).array, ...right.getAttribute(name).array], size));
    for (let i = count; i < shape.getAttribute("position").count; i++) shape.getAttribute("position").setX(i, shape.getAttribute("position").getX(i) + 5);
    shape.setIndex([...left.index!.array, ...Array.from(right.index!.array, (corner) => corner + count)]);
    const pieces = new Clay([shape]).pieces();
    expect(pieces.map(([one]) => one.index!.count)).toEqual([left.index!.count, right.index!.count]);
    const { draft } = await car(), wheel = named(draft, "Wheel FL"), parts = split(draft, wheel.id, new Clay(wheel.skins.map(({ geometry }) => geometry)).pieces());
    expect(parts.length).toBeGreaterThan(draft.length);
    expect(boxOf(parts).max.distanceTo(boxOf(draft).max)).toBeLessThan(1e-3);
    const same = reshaped(draft, wheel.id, new Clay(wheel.skins.map(({ geometry }) => geometry)).shaped());
    expect(boxOf(same).max.distanceTo(boxOf(draft).max)).toBeLessThan(1e-3);
  });
});

describe("a part that is asked for in words", () => {
  const ask = async (words: string, from?: Draft) => { const draft = from ?? (await car()).draft; return { before: draft, answer: doPartTalk(draft, readPartTalk(words)!, "Red car") }; };
  const done = (answer: ReturnType<typeof doPartTalk>) => { if ("missing" in answer) throw new Error(answer.missing); return answer; };

  it("paints, opens, grows and takes away what the words name", async () => {
    const { answer, before } = await ask("make the doors of this car red"), { draft, reply } = done(answer);
    expect(draft.filter(({ skins }) => skins[0].surface.look?.color === "#b3261e").map(({ name }) => name)).toEqual(["Door FL", "Door FR", "Door RL", "Door RR"]);
    expect(reply).toBe("I made the 4 doors of Red car red.");
    const one = done((await ask("paint the front left door blue", before)).answer);
    expect(one.draft.filter(({ skins }) => skins[0].surface.look).map(({ name }) => name)).toEqual(["Door FL"]);
    expect(done((await ask("make the wheels gold", before)).answer).reply).toBe("I made the 4 wheels of Red car gold.");
    expect(done((await ask("make the steering wheel red", before)).answer).reply).toBe("I made the steering wheel of Red car red.");
    const wheels = done((await ask("make the wheels bigger", before)).answer).draft, middle = (list: Draft) => boxOf([named(list, "Wheel FL")]).getCenter(new THREE.Vector3());
    expect(middle(wheels).distanceTo(middle(before))).toBeLessThan(1e-4);
    expect(done((await ask("take off the bonnet", before)).answer).draft).toHaveLength(before.length - 1);
  });

  it("opens doors away from the car and lids upwards", async () => {
    const { answer, before } = await ask("open the doors"), wide = done(answer).draft, width = (list: Draft) => boxOf(list).getSize(new THREE.Vector3()).x;
    expect(width(wide)).toBeGreaterThan(width(before) + 1);
    const lid = done((await ask("open the hood", before)).answer).draft;
    expect(boxOf([named(lid, "Bonnet")]).max.y).toBeGreaterThan(boxOf([named(before, "Bonnet")]).max.y + 0.5);
    expect(boxOf(done((await ask("close the hood", lid)).answer).draft).max.y).toBeCloseTo(boxOf(before).max.y, 3);
  });

  it.each(["sedan", "hatch", "suv", "van", "coupe"])("cuts the roof out of the body of a %s when it is meant", async (kind) => {
    const { draft, source } = await openDraft(toWorkOn(await file(`cars/${kind}.glb`)).buffer), body = named(draft, "Body"), whole = boxOf([body]), faces = (part: Draft[number]) => part.skins.reduce((sum, { geometry }) => sum + geometry.index!.count / 3, 0);
    const { answer } = await ask("make the roof of this car red", draft), next = done(answer).draft, roof = named(next, "Roof"), box = boxOf([roof]), size = box.getSize(new THREE.Vector3());
    expect(roof.skins[0].surface.look?.color).toBe("#b3261e");
    expect(named(next, "Body").skins[0].surface.look).toBeNull();
    expect(faces(roof) + faces(named(next, "Body"))).toBe(faces(body));
    // It is as wide as a roof, on top, and has none of the bonnet.
    expect(box.max.y).toBeGreaterThan(whole.max.y - 0.12);
    expect(size.x).toBeGreaterThan(0.8);
    expect(size.z).toBeLessThan((whole.max.z - whole.min.z) * 0.75);
    expect((await openDraft(writeDraft(source, next, "Car").buffer)).draft.map(({ name }) => name)).toContain("Roof");
  });

  it("knows surfaces, and says which parts there are", async () => {
    const { answer } = await ask("make the windows black");
    expect(done(answer).draft.flatMap(({ skins }) => skins).filter(({ surface }) => surface.look).every(({ surface }) => surface.name === "M_Car_Glass")).toBe(true);
    const missing = (await ask("make the chimney red")).answer;
    expect("missing" in missing && missing.missing).toContain('Red car has no part called "chimney". Its parts are body');
  });
});
