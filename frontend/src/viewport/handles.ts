import * as THREE from "three";
import type { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { moved, resized, turned, type Pose } from "./poses";

export type HandleMode = "move" | "turn" | "resize";

const MODES = { move: "translate", turn: "rotate", resize: "scale" } as const;
const ACCENT = 0xe9b76b;
/** How far the pointer travels, in pixels, before a press on an object becomes a drag. */
const SLACK = 4;

interface Hooks {
  /** Show the poses while a drag goes on. */
  onChange: (poses: Pose[]) => void;
  /** A drag ended somewhere new. */
  onDone: (from: Pose[], to: Pose[]) => void;
  /** A drag was given up. */
  onCancel: () => void;
  /** What the drag has done so far, in words, or null when it is over. */
  onNote: (note: string | null) => void;
}

interface World {
  ground: (x: number, z: number) => number;
  half: number;
}

const metres = (value: number) => `${value.toFixed(1)} m`;

/** The corners of a box, as short lines. */
function cornerLines([w, h, d]: Pose["size"]): number[] {
  const points: number[] = [], pad = 0.15, reach = Math.min(w, h, d) * 0.3 + 0.2;
  for (const x of [-1, 1]) for (const y of [0, 1]) for (const z of [-1, 1]) {
    const corner = [x * (w / 2 + pad), y ? h + pad : 0, z * (d / 2 + pad)];
    [-x, y ? -1 : 1, -z].forEach((way, axis) => {
      const end = [...corner];
      end[axis] += way * reach;
      points.push(...corner, ...end);
    });
  }
  return points;
}

/** The selection's outline and the handles that move, turn and resize it, drawn over the finished picture. */
export class Handles {
  private scene = new THREE.Scene();
  private control: TransformControls;
  private pivot = new THREE.Object3D();
  private outlines = new THREE.Group();
  private line = new LineMaterial({ color: ACCENT, linewidth: 2.5, depthTest: false, depthWrite: false, toneMapped: false, transparent: true });
  private spot = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 48).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: ACCENT, depthTest: false, toneMapped: false, transparent: true }));
  private mode: HandleMode = "move";
  private saved: Pose[] = [];
  private shown: Pose[] = [];
  private world: World = { ground: () => 0, half: 1 };
  private middle: [number, number] = [0, 0];
  private enabled = true;
  private snapping = true;
  /** Steps used while snapping: metres, radians, and parts of the size. */
  private steps = { move: 1, turn: Math.PI / 12, resize: 0.1 };
  private held = false;
  private dragging = false;
  /** Where on the ring a turn started. */
  private turnedFrom: number | null = null;
  /** The camera stands still from the press until the pointer is let go. */
  private blocking = false;
  private grabbed: { pointer: number; x: number; y: number; point: THREE.Vector3; started: boolean } | null = null;
  private raycaster = new THREE.Raycaster();

  constructor(private camera: THREE.PerspectiveCamera, private canvas: HTMLCanvasElement, private orbit: OrbitControls, private hooks: Hooks) {
    this.control = new TransformControls(camera, canvas);
    this.control.setSize(1.15);
    this.control.setColors(0xe26d5c, 0x86b85a, 0x5b9be0, ACCENT);
    const helper = this.control.getHelper();
    // Without the parts that lift and slide at once, which fight with following the ground.
    const parts = helper.children[0] as unknown as Record<"gizmo" | "picker", Record<string, THREE.Object3D>>;
    for (const set of [parts.gizmo, parts.picker]) {
      for (const [group, names] of [[set.translate, ["XY", "YZ", "XYZ"]], [set.scale, ["XY", "YZ"]]] as const) {
        for (const child of [...group.children]) if ((names as readonly string[]).includes(child.name)) child.removeFromParent();
      }
    }
    // The controls draw hairlines, a second set of heads and half a ring. Make them easy to see and to hold.
    for (const child of [...parts.gizmo.translate.children, ...parts.gizmo.scale.children] as THREE.Mesh[]) {
      const axis = ["X", "Y", "Z"].indexOf(child.name);
      if (axis < 0) continue;
      child.geometry.computeBoundingBox();
      const { min, max } = child.geometry.boundingBox!, head = min.getComponent(axis) > 0.3;
      if (max.getComponent(axis) < 0.05) child.removeFromParent();
      else child.geometry.scale(...[0, 1, 2].map((side) => (side === axis ? 1 : head ? 1.25 : 2)) as [number, number, number]);
    }
    const ring = parts.gizmo.rotate.children.find((child) => child.name === "Y") as THREE.Mesh | undefined;
    if (ring) {
      ring.geometry.dispose();
      ring.geometry = new THREE.TorusGeometry(0.5, 0.014, 8, 96).rotateX(Math.PI / 2);
    }
    this.spot.visible = false;
    this.scene.add(this.pivot, this.outlines, this.spot, helper);
    this.control.addEventListener("mouseDown", () => { this.held = true; this.start(); this.turnedFrom = this.pointerAngle(); });
    this.control.addEventListener("objectChange", () => this.follow());
    this.control.addEventListener("mouseUp", () => this.finish());
    canvas.addEventListener("pointermove", this.onMove);
    canvas.addEventListener("pointerup", this.onUp);
    canvas.addEventListener("pointercancel", this.onLost);
    this.applyMode();
  }

  select(poses: Pose[], world: World) {
    if (this.dragging) this.cancel();
    this.saved = this.shown = poses;
    this.world = world;
    this.outline();
    this.rest();
  }

  setMode(mode: HandleMode) {
    if (this.dragging) this.cancel();
    this.mode = mode;
    this.applyMode();
  }

  setSteps(move: number, turn: number) {
    this.steps = { ...this.steps, move, turn };
    this.applyMode();
  }

  setSnap(on: boolean) {
    this.snapping = on;
    this.applyMode();
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    this.control.enabled = on;
  }

  /** Whether a handle took this press, so it isn't also a click on the scene. Asking clears it. */
  took(): boolean {
    const held = this.held;
    this.held = false;
    return held;
  }

  get holding(): boolean {
    return this.held;
  }

  /** Starts dragging the selection by one of its objects, held at `point`. */
  grab(event: PointerEvent, point: THREE.Vector3) {
    if (!this.enabled || !this.saved.length) return;
    this.grabbed = { pointer: event.pointerId, x: event.clientX, y: event.clientY, point: point.clone(), started: false };
    this.block();
  }

  /** Gives up a drag and puts the selection back. Returns false when nothing is being dragged. */
  cancel(): boolean {
    if (!this.dragging) return false;
    this.control.dragging = false;
    this.control.axis = null;
    this.stop();
    this.shown = this.saved;
    this.hooks.onCancel();
    this.outline();
    this.rest();
    return true;
  }

  /** A ring on the ground where a thing being dragged in will land. */
  mark(point: [number, number, number] | null) {
    this.spot.visible = point !== null;
    if (!point) return;
    this.spot.position.set(...point);
    this.spot.scale.setScalar(Math.max(1, this.camera.position.distanceTo(this.spot.position) * 0.025));
  }

  /** Call after the scene is drawn. */
  render(renderer: THREE.WebGLRenderer) {
    if (!this.saved.length && !this.spot.visible) return;
    renderer.autoClear = false;
    renderer.render(this.scene, this.camera);
    renderer.autoClear = true;
  }

  dispose() {
    this.canvas.removeEventListener("pointermove", this.onMove);
    this.canvas.removeEventListener("pointerup", this.onUp);
    this.canvas.removeEventListener("pointercancel", this.onLost);
    this.control.detach();
    this.control.dispose();
    this.clearOutline();
    this.line.dispose();
    this.spot.geometry.dispose();
    (this.spot.material as THREE.Material).dispose();
  }

  private applyMode() {
    const snap = this.snapping, turn = this.mode === "turn";
    this.control.setMode(MODES[this.mode]);
    this.control.setSpace(this.mode === "resize" ? "local" : "world");
    this.control.showX = this.control.showZ = !turn;
    this.control.setTranslationSnap(snap ? this.steps.move : null);
    this.control.setRotationSnap(snap ? this.steps.turn : null);
    this.control.setScaleSnap(snap ? this.steps.resize : null);
  }

  /** Puts the handles at the middle of the selection. */
  private rest() {
    const poses = this.saved;
    if (!poses.length) {
      this.control.detach();
      return;
    }
    const mean = (axis: number) => poses.reduce((sum, pose) => sum + pose.position[axis], 0) / poses.length;
    this.middle = [mean(0), mean(2)];
    this.pivot.position.set(this.middle[0], poses.length > 1 ? this.world.ground(...this.middle) : mean(1), this.middle[1]);
    this.pivot.rotation.set(0, poses.length > 1 ? 0 : poses[0].rotation_y, 0);
    this.pivot.scale.setScalar(1);
    this.pivot.updateMatrixWorld();
    if (this.control.object !== this.pivot) this.control.attach(this.pivot);
  }

  private block() {
    this.blocking = true;
    this.orbit.enabled = false;
  }

  private start() {
    this.dragging = true;
    this.block();
  }

  /** The handles moved the pivot: work out the poses from it. */
  private follow() {
    if (!this.dragging) return;
    const { ground, half } = this.world, many = this.saved.length > 1;
    const height = many ? ground(...this.middle) : this.saved[0].position[1];
    if (this.mode === "move") {
      const { x, y, z } = this.pivot.position;
      this.slide(x - this.middle[0], this.control.axis === "Y" ? y - height : 0, z - this.middle[1]);
    } else if (this.mode === "turn") {
      // The controls turn at a fixed speed. Following the pointer around the ring feels like holding it.
      const now = this.pointerAngle();
      if (now === null || this.turnedFrom === null) return;
      const by = Math.atan2(Math.sin(now - this.turnedFrom), Math.cos(now - this.turnedFrom));
      const angle = this.snapping ? Math.round(by / this.steps.turn) * this.steps.turn : by;
      this.show(turned(this.saved, this.middle, angle, ground, half), `${Math.round((angle * 180) / Math.PI)}°`);
    } else {
      const scale = this.pivot.scale.toArray().map((value) => Math.max(0.05, value)) as Pose["size"];
      // Things that face different ways only grow evenly.
      const even = scale.reduce((most, value) => (Math.abs(value - 1) > Math.abs(most - 1) ? value : most), 1);
      const poses = resized(this.saved, this.middle, many ? [even, even, even] : scale, ground, half);
      this.show(poses, many ? `${Math.round(even * 100)}%` : poses[0].size.map((value) => value.toFixed(1)).join(" × ") + " m");
    }
  }

  /** The direction from the middle of the selection to the pointer, on the ground. */
  private pointerAngle(): number | null {
    const { origin, direction } = this.control.getRaycaster().ray, middle = this.pivot.position;
    if (Math.abs(direction.y) < 0.02) return null;
    const far = (middle.y - origin.y) / direction.y;
    return Math.atan2(origin.x + direction.x * far - middle.x, origin.z + direction.z * far - middle.z);
  }

  private slide(x: number, up: number, z: number) {
    const poses = moved(this.saved, [x, up, z], this.world.ground, this.world.half);
    const [dx, dz] = [0, 2].map((axis) => poses[0].position[axis] - this.saved[0].position[axis]);
    this.show(poses, up ? `${up > 0 ? "Up" : "Down"} ${metres(Math.abs(up))}` : metres(Math.hypot(dx, dz)));
    const at = this.middle[0] + dx, to = this.middle[1] + dz;
    this.pivot.position.set(at, poses.length > 1 ? this.world.ground(at, to) + up : poses[0].position[1], to);
  }

  private show(poses: Pose[], note: string) {
    this.shown = poses;
    this.outline();
    this.hooks.onChange(poses);
    this.hooks.onNote(note);
  }

  private stop() {
    this.dragging = false;
    this.grabbed = null;
    this.hooks.onNote(null);
  }

  private finish() {
    if (!this.dragging) return;
    this.stop();
    if (this.shown !== this.saved) this.hooks.onDone(this.saved, this.shown);
  }

  private onMove = (event: PointerEvent) => {
    const grabbed = this.grabbed;
    if (!grabbed || event.pointerId !== grabbed.pointer) return;
    if (!grabbed.started) {
      if (Math.hypot(event.clientX - grabbed.x, event.clientY - grabbed.y) < SLACK) return;
      grabbed.started = true;
      this.start();
    }
    const rect = this.canvas.getBoundingClientRect();
    this.raycaster.setFromCamera(new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1), this.camera);
    const at = this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -grabbed.point.y), new THREE.Vector3());
    if (!at) return;
    const by = at.sub(grabbed.point), step = (value: number, from: number) =>
      this.snapping ? Math.round((from + value) / this.steps.move) * this.steps.move - from : value;
    this.slide(step(by.x, this.middle[0]), 0, step(by.z, this.middle[1]));
  };

  private onUp = (event: PointerEvent) => {
    if (this.blocking) this.orbit.enabled = true;
    this.blocking = false;
    if (!this.grabbed || event.pointerId !== this.grabbed.pointer) return;
    const { started } = this.grabbed;
    this.grabbed = null;
    // A press that never moved is a click, and the scene handles that.
    if (started) this.held = true;
    this.finish();
  };

  private onLost = (event: PointerEvent) => {
    this.cancel();
    this.onUp(event);
  };

  private clearOutline() {
    for (const child of this.outlines.children) (child as LineSegments2).geometry.dispose();
    this.outlines.clear();
  }

  private outline() {
    this.clearOutline();
    for (const pose of this.shown) {
      const lines = new LineSegments2(new LineSegmentsGeometry().setPositions(cornerLines(pose.size)), this.line);
      lines.position.set(...pose.position);
      lines.rotation.y = pose.rotation_y;
      this.outlines.add(lines);
    }
  }
}
