import * as THREE from "three";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { placed, RISES, runs, spotIn, type Field, type FieldPulled, type FieldShown } from "../../engine/fields";
import { PLAIN_LOOK } from "../../engine/spells";
import type { Quality } from "../quality";
import type { SkyState } from "../skyModel";
import { DarkGlass } from "./darkGlass";
import { dyeOf, PLAIN } from "./dye";
import { frameLines, knobsOf, trailOf, type FieldSpot, type Knob, type Side } from "./fieldFrame";
import { around, takeLight } from "./light";
import { Motes } from "./motes";
import { EffectsPass } from "./pass";
import { Spaces } from "./spaces";

/** Metres to an enemy that it's cast at, while it's set up. */
const AIMED = 10;
const GOLD = 0xe9b76b, WIND = new THREE.Vector3(0.4, 0, 0.2);

/** A field spell in the world that is being edited, so its size and its look can be judged. It isn't part of the world. */
export class FieldPreview {
  /** Lines around it, which can be hard to make out from far above. They are drawn over the finished picture. */
  private frame = new THREE.Scene();
  private line = new LineMaterial({ color: GOLD, linewidth: 2.5, depthTest: false, depthWrite: false, toneMapped: false, transparent: true });
  private edges = new LineSegments2(new LineSegmentsGeometry(), this.line);
  private field!: Field;
  private now!: FieldShown;
  /** Where it can be pulled (`fieldPull.ts`). */
  knobs: Knob[] = [];
  private ball = new THREE.SphereGeometry(1, 24, 16);
  private balls: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>[] = [];
  /** The pointer is over this one. */
  lit: Side | null = null;
  /** Says how large it was pulled, and whether the pull is over. */
  pulled: FieldPulled | null = null;
  /** Drawn by `pass`, or as part of the world when there is no such pass. */
  readonly scene = new THREE.Scene();
  readonly pass: EffectsPass | null;
  private light = around();
  private glass: DarkGlass;
  private motes: Motes;
  private spaces: Spaces;

  constructor(quality: Quality, private camera: THREE.PerspectiveCamera, shown: FieldShown, /** Where the player stands who casts it, and where they look. */ private you: FieldSpot, private height: (x: number, z: number) => number) {
    const pictured = quality.contactSamples > 0, motes = new Motes(700, this.light, pictured);
    this.pass = pictured ? new EffectsPass(camera, this.scene, this.light) : null;
    if (this.pass) this.pass.enabled = true;
    this.glass = new DarkGlass(this.light, pictured);
    this.motes = motes;
    this.scene.add(this.glass, this.motes);
    this.spaces = new Spaces({ group: this.scene, around: this.light, pictured, share: pictured ? 1 : 0.4, height, motes, lights: { set() {} }, shake() {}, wear: (spell) => { motes.dye = spell ? dyeOf(spell) : PLAIN; return spell?.look ?? PLAIN_LOOK; }, get dye() { return motes.dye; } });
    this.edges.frustumCulled = false;
    this.frame.add(this.edges);
    this.show(shown);
  }

  get shape() { return this.now.shape; }

  /** Where it stands. */
  get spot(): FieldSpot { return this.field; }

  show(shown: FieldShown) {
    if (this.now && this.now.shape === shown.shape && this.now.of === shown.of && this.now.look === shown.look) return;
    const { shape, of, look } = shown, { you, height } = this, { ahead } = you, spot = { ...placed(shape, you, ahead, { x: you.x + ahead.x * AIMED, z: you.z + ahead.z * AIMED }), ahead };
    this.now = shown;
    // All of it stands, and it never falls.
    this.field = { id: 1, shape, of, look, ...spot, age: RISES + runs(shape) + 0.01, trail: shape.outline === "path" ? trailOf(shape, spot) : undefined };
    this.edges.geometry.dispose();
    this.edges.geometry = new LineSegmentsGeometry().setPositions(frameLines(shape, spot, height));
    this.knobs = knobsOf(shape, spot, height);
    while (this.balls.length < this.knobs.length) {
      const ball = new THREE.Mesh(this.ball, new THREE.MeshBasicMaterial({ color: GOLD, depthTest: false, depthWrite: false, toneMapped: false, transparent: true, opacity: 0.92 }));
      this.balls.push(ball);
      this.frame.add(ball);
    }
  }

  update(delta: number, sky: SkyState, picture: THREE.Texture | null, whose: "friend" | "enemy" = "friend") {
    const { field, now: { shape, of }, height, camera } = this, step = Math.min(delta, 0.1), sees = shape.blinds ? whose : "friend";
    this.light.time.value += step;
    takeLight(this.light, sky, picture);
    this.glass.show(of === "dark" ? [{ ...field, come: 1, fallen: 0 }] : [], height, camera.position, delta, sees);
    this.spaces.update(step, [field], camera.position, sees);
    this.motes.update(step, camera.position, WIND);
  }

  /** Where somebody who is caught in it stands and looks: back to where it was cast, or to the middle of it. */
  inside(tall: number): { from: THREE.Vector3; to: THREE.Vector3 } {
    const { x, z, ahead } = this.spot, { shape } = this, { long, wide, outline = "line" } = shape, on = (far: number) => ({ x: x + ahead.x * far, z: z + ahead.z * far });
    const at = outline === "path" ? spotIn(this.field, 0.55, 0) : on(outline === "wall" ? wide * 0.3 : outline === "ring" ? (long - wide) / 2 : outline === "dome" ? long * 0.3 : Math.min(long * 0.6, 13));
    const to = outline === "path" ? spotIn(this.field, 0, 0) : on(outline === "wall" ? -8 : outline === "ring" || outline === "dome" ? -long * 0.3 : -3);
    return { from: new THREE.Vector3(at.x, this.height(at.x, at.z) + tall, at.z), to: new THREE.Vector3(to.x, this.height(to.x, to.z) + 1.4, to.z) };
  }

  /** From where all of it can be seen: from beside one that runs ahead, and from behind the player for the others. */
  view(aspect: number): { from: THREE.Vector3; to: THREE.Vector3 } {
    const { spot: { x, z, ahead }, shape: { long, high, outline = "line" } } = this, runs = outline === "line" || outline === "cone" || outline === "path", size = Math.max(Math.min(long, 220), high), on = runs ? size * 0.46 : 0;
    const to = new THREE.Vector3(x + ahead.x * on, 0, z + ahead.z * on), away = size * Math.max(0.62, 0.9 / aspect) + 9, [beside, back] = runs ? [0.9, 0.35] : [0.4, 0.9];
    to.y = this.height(to.x, to.z) + high * 0.4;
    return { from: new THREE.Vector3(to.x - ahead.z * away * beside - ahead.x * away * back, to.y + away * 0.4 + 3, to.z + ahead.x * away * beside - ahead.z * away * back), to };
  }

  render(renderer: THREE.WebGLRenderer, camera: THREE.Camera) {
    this.balls.forEach((ball, i) => {
      const knob = this.knobs[i];
      ball.visible = Boolean(knob) && this.pulled !== null;
      if (!knob) return;
      // As large on the screen from near and from far.
      ball.position.copy(knob.at);
      ball.scale.setScalar(knob.at.distanceTo(camera.position) * (this.lit === knob.side ? 0.016 : 0.012));
    });
    renderer.autoClear = false;
    renderer.render(this.frame, camera);
    renderer.autoClear = true;
  }

  dispose() {
    this.edges.geometry.dispose();
    this.line.dispose();
    this.ball.dispose();
    for (const { material } of this.balls) material.dispose();
    this.glass.dispose();
    this.spaces.dispose();
    this.motes.geometry.dispose();
    this.motes.material.dispose();
    this.pass?.dispose();
    this.scene.removeFromParent();
  }
}
