import * as THREE from "three";
import type { Stand } from "../lib/designs";
import { Booth } from "./portrait";

const LENS = 22;
/** Where a face is on somebody, and how much of them shows around it, as shares of their height. */
const FACE = 0.915, BUST = 0.27;

/** Somebody on a stand, from head to foot or close to the face. */
export class PersonStand implements Stand {
  private booth: Booth;
  private camera = new THREE.PerspectiveCamera(LENS, 1, 0.05, 100);

  constructor(renderer: THREE.WebGLRenderer, private model: THREE.Object3D, private height: number) {
    this.booth = new Booth(renderer, model);
  }

  draw({ turn, near }: { turn: number; near: number }, wide: number, tall: number): HTMLCanvasElement {
    const { box, table } = this.booth, { camera, height } = this, top = Math.max(box.max.y, height), aspect = wide / tall;
    const reach = Math.max(-box.min.x, box.max.x, -box.min.z, box.max.z), tan = Math.tan(THREE.MathUtils.degToRad(LENS / 2));
    const whole = Math.max(top / 2 / tan, reach / (tan * aspect)) * 1.08 + reach * 0.4, bust = (height * BUST) / 2 / tan / Math.min(1, aspect * 1.25);
    const middle = THREE.MathUtils.lerp(top / 2, height * FACE, near), away = THREE.MathUtils.lerp(whole, bust, near);
    table.rotation.y = turn;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    camera.position.set(0, middle + away * 0.05 * (1 - near), away);
    camera.lookAt(0, middle, 0);
    return this.booth.take(camera, wide, tall);
  }

  dispose() {
    this.booth.dispose();
    // What they wear is drawn with surfaces that the people of the world share.
    this.model.traverse((part) => {
      if (part instanceof THREE.Mesh) part.geometry.dispose();
      if (part instanceof THREE.SkinnedMesh) part.skeleton.dispose();
    });
  }
}
