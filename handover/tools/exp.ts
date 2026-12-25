import * as THREE from "three";
import { Library } from "../all-floors-ai/frontend/src/viewport/people/library";
import { Tailor } from "../all-floors-ai/frontend/src/viewport/people/tailor";
import { EXPLORER } from "../all-floors-ai/frontend/src/viewport/character/look";
import { personModel, toGlb } from "../all-floors-ai/frontend/src/viewport/worldExport";
export async function run(read: any, settled: any, looks: any[]) {
  const tailor = new Tailor(new Library(read)); const out: any[] = [];
  for (const [i, look] of looks.entries()) {
    const l: any = { ...EXPLORER, age: "adult", carries: "nothing", ...look };
    const body = await tailor.dress({ look: l, height: 1.75, face: "p" + i, detail: "near" }); await settled();
    const { group, clips } = personModel({ id: "p" + i, label: "Person " + i, kind: "person", position: [i, 0, 0], rotation_y: 0, size: [0.5, 1.75, 0.4], person: l } as any, body);
    group.animations = clips; out.push(await toGlb(group));
  }
  return out;
}
