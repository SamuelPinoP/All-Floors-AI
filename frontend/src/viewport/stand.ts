import * as THREE from "three";
import type { Stand } from "../lib/designs";
import { Booth } from "./portrait";
import { fitDistance, LENS as TABLE_LENS } from "./turntable";

const LENS = 22;
/** How far from above a house is seen, in radians. */
const TILT = 0.24;
/** Where a face is on somebody, and how much of them shows around it, as shares of their height. */
const FACE = 0.915, BUST = 0.27;

/** A house or another thing on a stand, seen a little from above. All of it stays in view while it turns. */
export class ThingStand implements Stand {
  private booth: Booth;
  private camera = new THREE.PerspectiveCamera(TABLE_LENS, 1, 0.1, 5000);

  constructor(renderer: THREE.WebGLRenderer, model: THREE.Object3D) {
    this.booth = new Booth(renderer, model);
  }

  draw({ turn, near }: { turn: number; near: number }, wide: number, tall: number): HTMLCanvasElement {
    const { box, corners, table } = this.booth, { camera } = this, middle = box.getCenter(new THREE.Vector3());
    const around = corners.reduce((most, { x, z }) => Math.max(most, Math.hypot(x - middle.x, z - middle.z)), 0.01);
    const away = fitDistance(around, box.max.y - box.min.y, TILT, wide / tall) * THREE.MathUtils.lerp(1, 0.6, near);
    table.rotation.y = turn;
    table.position.set(-middle.x, 0, -middle.z).applyAxisAngle(new THREE.Vector3(0, 1, 0), turn);
    camera.aspect = wide / tall;
    camera.updateProjectionMatrix();
    camera.position.set(0, middle.y + Math.sin(TILT) * away, Math.cos(TILT) * away);
    camera.lookAt(0, middle.y, 0);
    return this.booth.take(camera, wide, tall);
  }

  /** The model stays whole: pictures of the same thing are drawn from it. */
  dispose() { this.booth.dispose(); }
}

/** A model from a file, which nothing else in the world needs. */
export class FileStand extends ThingStand {
  constructor(renderer: THREE.WebGLRenderer, private model: THREE.Object3D) { super(renderer, model); }

  dispose() {
    super.dispose();
    this.model.traverse((part) => {
      if (!(part instanceof THREE.Mesh)) return;
      part.geometry.dispose();
      for (const look of [part.material].flat() as THREE.Material[]) {
        for (const picture of Object.values(look)) if (picture instanceof THREE.Texture) picture.dispose();
        look.dispose();
      }
    });
  }
}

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
