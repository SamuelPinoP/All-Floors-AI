import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { Wings } from "./wings";

/** A graphics card that needs a while for every look, and says when it has one. */
function card() {
  const known = new Map<object, Record<string, unknown>>(), programs: { usedTimes: number; ready: boolean; isReady: () => boolean }[] = [], sent: THREE.Texture[] = [];
  const get = (thing: object) => { if (!known.has(thing)) known.set(thing, {}); return known.get(thing)!; };
  let target: unknown = null;
  const built: unknown[] = [];
  const renderer = {
    info: { programs }, properties: { get }, getRenderTarget: () => target, setRenderTarget: (to: unknown) => { target = to; },
    initTexture: (texture: THREE.Texture) => { sent.push(texture); get(texture).__version = texture.version; },
    compile: (scene: THREE.Object3D) => {
      built.push(target);
      scene.traverse((object) => {
        const material = (object as THREE.Mesh).material as THREE.Material | undefined;
        if (!material || get(material).programs) return;
        const program = { usedTimes: 1, ready: false, isReady: () => program.ready };
        programs.push(program);
        Object.assign(get(material), { programs: new Map([[material.uuid, program]]), currentProgram: program });
      });
    },
  } as unknown as THREE.WebGLRenderer;
  return { renderer, programs, sent, built, finish: () => { for (const program of programs) program.ready = true; } };
}
const camera = new THREE.PerspectiveCamera(), picture = {} as THREE.WebGLRenderTarget;
const thing = (material: THREE.Material = new THREE.MeshStandardMaterial()) => new THREE.Mesh(new THREE.BoxGeometry(), material);
const seen = (object: THREE.Object3D) => object.layers.test(camera.layers);
const texture = () => { const one = new THREE.DataTexture(new Uint8Array(4), 1, 1); one.needsUpdate = true; return one; };

describe("what is new in a world", () => {
  it("shows once the graphics card can draw it, and the world goes on meanwhile", () => {
    const { renderer, finish, built, programs } = card(), wings = new Wings(renderer), scene = new THREE.Scene(), first = thing();
    scene.add(first);
    wings.usher(scene, camera, picture);
    expect([seen(first), wings.waiting]).toEqual([false, { done: 0, total: 1 }]);
    // Its look is built for what the world is drawn into, and that is put back.
    expect([built, renderer.getRenderTarget()]).toEqual([[picture], null]);
    wings.usher(scene, camera, picture);
    expect([seen(first), built.length]).toEqual([false, 1]);
    finish();
    wings.usher(scene, camera, picture);
    expect([seen(first), wings.waiting]).toEqual([true, null]);
    // The next thing with that look is there at once, and the look stays when nothing wears it.
    const second = thing(first.material as THREE.Material);
    scene.add(second);
    wings.usher(scene, camera, picture);
    expect([seen(second), built.length, programs[0].usedTimes]).toEqual([true, 1, 2]);
  });

  it("shows a world that was just opened when all of it can be drawn", () => {
    const { renderer, programs } = card(), wings = new Wings(renderer), scene = new THREE.Scene(), things = [thing(), thing(), thing()];
    scene.add(...things);
    wings.opening = true;
    wings.usher(scene, camera, null);
    programs[0].ready = programs[1].ready = true;
    wings.usher(scene, camera, null);
    expect([things.some(seen), wings.waiting]).toEqual([false, { done: 1, total: 3 }]);
    programs[2].ready = true;
    wings.usher(scene, camera, null);
    expect([things.every(seen), wings.waiting]).toEqual([true, null]);
  });

  it("gets its pictures a few at a time", () => {
    let time = 0;
    const { renderer, finish, sent } = card(), wings = new Wings(renderer, () => time), scene = new THREE.Scene();
    const things = Array.from({ length: 6 }, () => thing(new THREE.MeshStandardMaterial({ map: texture(), normalMap: texture() })));
    renderer.initTexture = ((init) => (one: THREE.Texture) => { time += 3; init(one); })(renderer.initTexture.bind(renderer));
    scene.add(...things);
    wings.usher(scene, camera, null);
    finish();
    const shown: number[] = [];
    for (let i = 0; i < 12 && wings.waiting; i++) { wings.usher(scene, camera, null); shown.push(things.filter(seen).length); }
    expect(sent.length).toBe(12);
    expect(shown[0]).toBeLessThan(3);
    expect(shown[shown.length - 1]).toBe(6);
    // One picture that is there already is never sent again.
    const other = thing(new THREE.MeshBasicMaterial({ map: (things[0].material as THREE.MeshStandardMaterial).map }));
    scene.add(other);
    wings.usher(scene, camera, null);
    finish();
    wings.usher(scene, camera, null);
    expect([seen(other), sent.length]).toEqual([true, 12]);
  });

  it("doesn't blink when a world is put together again after a change", () => {
    const { renderer, finish, sent } = card(), wings = new Wings(renderer), scene = new THREE.Scene(), old = thing();
    scene.add(old);
    wings.usher(scene, camera, null);
    finish();
    wings.usher(scene, camera, null);
    // Something that somebody sees stays when it gets another look, built or not.
    old.material = new THREE.MeshStandardMaterial({ color: "red" });
    wings.usher(scene, camera, null);
    expect(seen(old)).toBe(true);
    // A new look that the card has built before is there in the same picture, with all its pictures.
    const fresh = thing(new THREE.MeshStandardMaterial({ map: texture() }));
    renderer.compile(fresh, camera);
    finish();
    scene.remove(old);
    scene.add(fresh);
    wings.usher(scene, camera, null, true);
    expect([seen(fresh), sent.length]).toEqual([true, 0]);
  });

  it("waits for nothing that left, and not for ever", () => {
    let time = 0;
    const { renderer } = card(), wings = new Wings(renderer, () => time), scene = new THREE.Scene(), gone = thing(), stuck = thing();
    gone.layers.enable(2);
    const layers = gone.layers.mask;
    scene.add(gone, stuck);
    wings.usher(scene, camera, null);
    scene.remove(gone);
    wings.usher(scene, camera, null);
    expect([wings.waiting, gone.layers.mask]).toEqual([{ done: 0, total: 1 }, layers]);
    time = 60_000;
    wings.usher(scene, camera, null);
    expect(seen(stuck)).toBe(true);
    // Or everything at once, when somebody can't wait.
    const late = thing();
    scene.add(late);
    wings.usher(scene, camera, null);
    expect(seen(late)).toBe(false);
    wings.open();
    expect([seen(late), wings.waiting]).toEqual([true, null]);
  });
});
