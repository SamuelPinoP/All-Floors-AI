import * as THREE from "three";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import type { FieldShape } from "../../engine/fields";
import type { Quality } from "../quality";
import type { SkyState } from "../skyModel";
import { DarkGlass } from "./darkGlass";
import { around, takeLight } from "./light";
import { EffectsPass } from "./pass";

/** Where a field stands while it's set up: the middle of its near end, and which way it runs. */
export interface FieldSpot { x: number; z: number; ahead: { x: number; z: number } }

/** The outer edges of a field, from point to point: along the ground, along its top, and up at both ends. */
export function frameLines({ long, wide, high }: FieldShape, { x, z, ahead }: FieldSpot, height: (x: number, z: number) => number): number[] {
  const parts = Math.max(1, Math.ceil(long / 3)), lines: number[] = [];
  const at = (part: number, side: number, up: number) => {
    const far = long * part / parts, px = x + ahead.x * far - ahead.z * side * wide / 2, pz = z + ahead.z * far + ahead.x * side * wide / 2;
    return [px, height(px, pz) + (up ? high : 0.06), pz];
  };
  for (const up of [0, 1]) {
    for (const side of [-1, 1]) for (let i = 0; i < parts; i++) lines.push(...at(i, side, up), ...at(i + 1, side, up));
    for (const end of [0, parts]) lines.push(...at(end, -1, up), ...at(end, 1, up));
  }
  for (const end of [0, parts]) for (const side of [-1, 1]) lines.push(...at(end, side, 0), ...at(end, side, 1));
  return lines;
}

/** A field of dark glass in the world that is being edited, so its size and darkness can be judged. It isn't part of the world. */
export class FieldPreview {
  /** Lines around the glass, which can be hard to make out from far above. They are drawn over the finished picture. */
  private frame = new THREE.Scene();
  private line = new LineMaterial({ color: 0xe9b76b, linewidth: 2.5, depthTest: false, depthWrite: false, toneMapped: false, transparent: true });
  private edges = new LineSegments2(new LineSegmentsGeometry(), this.line);
  private framed: FieldShape | null = null;
  /** Its far end can be pulled here (`fieldPull.ts`). */
  readonly knob = new THREE.Vector3();
  private ball = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshBasicMaterial({ color: 0xe9b76b, depthTest: false, depthWrite: false, toneMapped: false, transparent: true, opacity: 0.92 }));
  /** The pointer is over it. */
  lit = false;
  /** Says how long it was pulled, and whether the pull is over. */
  pulled: ((long: number, done: boolean) => void) | null = null;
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
    this.edges.frustumCulled = false;
    this.frame.add(this.edges, this.ball);
  }

  get long() { return this.shape.long; }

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

  render(renderer: THREE.WebGLRenderer, camera: THREE.Camera) {
    if (this.framed !== this.shape) {
      this.framed = this.shape;
      this.edges.geometry.dispose();
      this.edges.geometry = new LineSegmentsGeometry().setPositions(frameLines(this.shape, this.spot, this.height));
      const { spot: { x, z, ahead }, shape: { long, high } } = this, px = x + ahead.x * long, pz = z + ahead.z * long;
      this.knob.set(px, this.height(px, pz) + Math.min(high * 0.5, 1.6), pz);
    }
    // As large on the screen from near and from far.
    this.ball.visible = this.pulled !== null;
    this.ball.position.copy(this.knob);
    this.ball.scale.setScalar(this.knob.distanceTo(camera.position) * (this.lit ? 0.016 : 0.012));
    renderer.autoClear = false;
    renderer.render(this.frame, camera);
    renderer.autoClear = true;
  }

  dispose() {
    this.edges.geometry.dispose();
    this.line.dispose();
    this.ball.geometry.dispose();
    this.ball.material.dispose();
    this.glass.dispose();
    this.pass?.dispose();
    this.scene.removeFromParent();
  }
}
