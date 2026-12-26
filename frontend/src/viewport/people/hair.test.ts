import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { EXPLORER } from "../character/look";
import { Person } from "../character/person";
import { ENDS, thinEnds } from "./hair";
import { make } from "./make";
import { library } from "./people.testing";
import { portionGeometry } from "./pictures";

describe("hair", () => {
  it("is drawn a second time for its thin ends, which cast no shadow and never reach a file", async () => {
    const built = await make(library(), { look: { ...EXPLORER, age: "adult" }, height: 1.7, face: "a", detail: "middle" });
    const thick = new THREE.MeshStandardMaterial({ alphaTest: 0.6, alphaToCoverage: true }), cloth = new THREE.MeshStandardMaterial();
    ENDS.set(thick, thinEnds(thick));
    const person = new Person(built), geometry = portionGeometry(built.portions[0]);
    person.wear([{ geometry, material: thick }, { geometry, material: cloth }]);
    const drawn: THREE.SkinnedMesh[] = [];
    person.group.traverse((part) => { if (part instanceof THREE.SkinnedMesh) drawn.push(part); });
    expect(drawn.map(({ material }) => material)).toEqual([thick, ENDS.get(thick), cloth]);
    person.shadow = false;
    person.shadow = true;
    expect(drawn.map(({ castShadow }) => castShadow)).toEqual([true, false, true]);
    person.wear([{ geometry, material: thick }], false);
    expect(person.group.getObjectsByProperty("type", "SkinnedMesh")).toHaveLength(1);
    const ends = ENDS.get(thick)!;
    // The ends lie over what is there and hide nothing themselves.
    expect([ends.transparent, ends.depthWrite, ends.depthFunc]).toEqual([true, false, THREE.LessDepth]);
    expect(thick.userData).toEqual({});
  });
});
