import * as THREE from "three";
import type { FieldShape } from "../../engine/fields";
import type { Quality } from "../quality";
import type { SkyState } from "../skyModel";
import { DarkGlass } from "./darkGlass";
import { around, takeLight } from "./light";
import { EffectsPass } from "./pass";

/** Where a field stands while it's set up: the middle of its near end, and which way it runs. */
export interface FieldSpot { x: number; z: number; ahead: { x: number; z: number } }

/** A field of dark glass in the world that is being edited, so its size and darkness can be judged. It isn't part of the world. */
export class FieldPreview {
  /** Drawn by `pass`, or as part of the world when there is no such pass. */
  readonly scene = new THREE.Scene();
  readonly pass: EffectsPass | null;
  private light = around();
  private glass: DarkGlass;

  constructor(quality: Quality, private camera: THREE.PerspectiveCamera, public shape: FieldShape, readonly spot: FieldSpot, private height: (x: number, z: number) => number) {
    const pictured = quality.contactSamples > 0;
    this.pass = pictured ? new EffectsPass(camera, this.scene, this.light) : null;
    if (this.pass) this.pass.enabled = true;
    this.glass = new DarkGlass(this.light, pictured);
    this.scene.add(this.glass);
  }

  update(delta: number, sky: SkyState, picture: THREE.Texture | null, whose: "friend" | "enemy" = "friend") {
    this.light.time.value += Math.min(delta, 0.1);
    takeLight(this.light, sky, picture);
    this.glass.show([{ shape: this.shape, ...this.spot, reached: this.shape.long, fallen: 0 }], this.height, this.camera.position, delta, this.shape.blinds ? whose : "friend");
  }

  /** Where somebody inside stands and looks: back along the line, to where it was cast. */
  inside(tall: number): { from: THREE.Vector3; to: THREE.Vector3 } {
    const { x, z, ahead } = this.spot, far = Math.min(this.shape.long * 0.6, 13), px = x + ahead.x * far, pz = z + ahead.z * far, ground = this.height(px, pz);
    return { from: new THREE.Vector3(px, ground + tall, pz), to: new THREE.Vector3(x - ahead.x * 3, this.height(x, z) + 1.4, z - ahead.z * 3) };
  }

  dispose() {
    this.glass.dispose();
    this.pass?.dispose();
    this.scene.removeFromParent();
  }
}
