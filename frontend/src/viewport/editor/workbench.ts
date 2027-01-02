import * as THREE from "three";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import { Booth } from "../portrait";
import { boxOf, placeOf, pivotOf, poseFrom, type Draft, type Marks, type Part } from "./draft";
import { Clay, compact, type Brush } from "./clay";
import { underBrush, type Fence } from "./marks";

export type Tool = "move" | "turn" | "resize" | "point" | "sculpt" | "cut";
export interface BenchView { turn: number; tilt: number; near: number; at: THREE.Vector3 }
export interface Touch { brush: Brush; reach: number; strength: number }

const LENS = 24, MODES = { move: "translate", turn: "rotate", resize: "scale", point: "translate" } as const;
/** What is drawn over the picture reaches the screen without the change to screen colours that other colours get. */
const plain = (color: string) => new THREE.Color(color).convertLinearToSRGB();
const ACCENT = plain("#e9b76b");

interface Hooks {
  /** A part stands somewhere else now, after its handles were let go. */
  onPose: (id: string, pose: Pick<Part, "position" | "turn" | "scale">) => void;
  /** A part has another shape now, after the brush was lifted. */
  onShape: (id: string, shapes: THREE.BufferGeometry[]) => void;
  /** A part turns around another point of the model now. */
  onPoint: (id: string, point: THREE.Vector3) => void;
}

/** Draws a model in parts, with the world's own renderer, and lets the pointer pick, move and knead them. */
export class Workbench {
  readonly camera = new THREE.PerspectiveCamera(LENS, 1, 0.01, 5000);
  private model = new THREE.Group();
  private booth: Booth | null = null;
  private over = new THREE.Scene();
  private nodes = new Map<string, THREE.Group>();
  private draft: Draft = [];
  private picked: Part | null = null;
  private control: TransformControls;
  private pivot = new THREE.Object3D();
  private start = new THREE.Matrix4();
  private place = new THREE.Matrix4();
  private outline = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: ACCENT, depthTest: false, transparent: true, opacity: 0.8 }));
  private ring = new THREE.Mesh(new THREE.RingGeometry(0.94, 1, 64), new THREE.MeshBasicMaterial({ color: ACCENT, depthTest: false, transparent: true, side: THREE.DoubleSide }));
  /** Where the picked part turns and grows from. */
  private dot = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshBasicMaterial({ color: ACCENT, depthTest: false, transparent: true }));
  /** What is marked to be cut out, shown on top of the part. */
  private marked = new THREE.Group();
  private marker = new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.55, depthTest: false, side: THREE.DoubleSide });
  private ray = new THREE.Raycaster();
  private tool: Tool = "move";
  private clay: { id: string; clay: Clay; from: THREE.BufferGeometry } | null = null;
  private stroke: { last: THREE.Vector3; plane: THREE.Plane } | null = null;
  private middle = new THREE.Vector3();
  private box = new THREE.Box3();
  /** How large the model was when it was opened. */
  private size = 0;

  constructor(private renderer: THREE.WebGLRenderer, canvas: HTMLElement, private hooks: Hooks) {
    this.control = new TransformControls(this.camera, canvas);
    this.control.setSize(0.95);
    this.control.setColors(plain("#e26d5c").getHex(), plain("#86b85a").getHex(), plain("#5b9be0").getHex(), ACCENT.getHex());
    this.control.addEventListener("mouseDown", () => { this.pivot.updateMatrix(); this.start.copy(this.pivot.matrix).invert(); if (this.picked) this.place.copy(placeOf(this.picked)); });
    this.control.addEventListener("objectChange", () => {
      const node = this.picked && this.nodes.get(this.picked.id);
      if (!node) return;
      this.dot.position.copy(this.pivot.position);
      // Only the point moves then, and the part stays where it is.
      if (this.tool === "point") return;
      this.pivot.updateMatrix();
      this.now().decompose(node.position, node.quaternion, node.scale);
      this.lineUp();
    });
    this.control.addEventListener("mouseUp", () => {
      if (this.picked) if (this.tool === "point") this.hooks.onPoint(this.picked.id, this.pivot.position.clone()); else this.hooks.onPose(this.picked.id, poseFrom(this.now()));
    });
    this.ring.visible = this.outline.visible = this.dot.visible = false;
    this.over.add(this.control.getHelper(), this.pivot, this.outline, this.ring, this.marked, this.dot);
  }

  /** The handles have hold of the pointer. */
  get busy() { return this.control.dragging || this.control.axis !== null && this.tool !== "sculpt" && this.tool !== "cut"; }

  private now() { return this.pivot.matrix.clone().multiply(this.start).multiply(this.place); }

  /** Shows a model as it is after a step. */
  show(draft: Draft, picked: string | null, tool: Tool, hidden: ReadonlySet<string> = new Set()) {
    const before = this.draft;
    this.tool = tool;
    this.draft = draft;
    this.picked = draft.find(({ id }) => id === picked) ?? null;
    if (draft !== before) {
      const known = new Map(before.map((part) => [part.id, part]));
      for (const [id, node] of this.nodes) if (!draft.some((part) => part.id === id)) { this.model.remove(node); this.nodes.delete(id); }
      for (const part of draft) {
        const node = this.nodes.get(part.id) ?? new THREE.Group();
        // A part whose handles were pulled and let go stands where the draft says, also when that didn't change.
        placeOf(part).decompose(node.position, node.quaternion, node.scale);
        if (known.get(part.id)?.skins !== part.skins || !node.children.length) {
          node.clear();
          part.skins.forEach(({ geometry, surface }, i) => { const mesh = new THREE.Mesh(geometry, surface.material); mesh.userData.skin = i; node.add(mesh); });
        }
        node.name = part.id;
        this.nodes.set(part.id, node);
        this.model.add(node);
      }
      const box = boxOf(draft);
      if (draft.length && !this.box.equals(box)) {
        // The new one is made before the old one goes, so nothing has to be prepared again.
        const next = new Booth(this.renderer, this.model);
        this.booth?.dispose();
        this.booth = next;
        this.box.copy(box);
      }
      // The first look decides where the middle is, so the picture doesn't jump at every step.
      if (!this.size && draft.length) { this.size = box.getSize(new THREE.Vector3()).length() || 1; box.getCenter(this.middle); }
    }
    for (const [id, node] of this.nodes) node.visible = !hidden.has(id);
    this.ring.visible = false;
    this.dot.visible = Boolean(this.picked) && (tool === "turn" || tool === "resize" || tool === "point");
    this.dot.scale.setScalar(this.size * (tool === "point" ? 0.009 : 0.006));
    if (!this.picked || tool === "sculpt" || tool === "cut") this.control.detach(); else {
      this.pivot.position.copy(pivotOf(this.picked));
      this.dot.position.copy(this.pivot.position);
      this.pivot.quaternion.set(...this.picked.turn);
      this.pivot.scale.setScalar(1);
      this.pivot.updateMatrixWorld(true);
      this.control.setMode(MODES[tool]);
      this.control.setSpace(tool === "move" || tool === "point" ? "world" : "local");
      this.control.attach(this.pivot);
    }
    this.lineUp();
  }

  private lineUp() {
    const node = this.picked && this.nodes.get(this.picked.id);
    this.outline.visible = Boolean(node);
    if (!node) return;
    node.updateMatrixWorld(true);
    const box = new THREE.Box3();
    for (const { geometry } of this.picked!.skins) { geometry.computeBoundingBox(); box.union(geometry.boundingBox!); }
    this.outline.matrixAutoUpdate = false;
    this.outline.matrix.compose(node.position, node.quaternion, node.scale)
      .multiply(new THREE.Matrix4().compose(box.getCenter(new THREE.Vector3()), new THREE.Quaternion(), box.getSize(new THREE.Vector3()).clampScalar(1e-4, Infinity)));
  }

  /** The picture, seen from where `view` stands. */
  draw({ turn, tilt, near, at }: BenchView, wide: number, tall: number): HTMLCanvasElement | null {
    const { camera } = this, away = (this.size * 0.4) / Math.tan(THREE.MathUtils.degToRad(LENS / 2)) / Math.min(1, wide / tall) / near, middle = this.middle.clone().add(at);
    camera.aspect = wide / tall;
    camera.near = Math.max(0.002, away / 200);
    camera.far = away * 20 + this.size * 4;
    camera.updateProjectionMatrix();
    camera.position.set(Math.sin(turn) * Math.cos(tilt), Math.sin(tilt), Math.cos(turn) * Math.cos(tilt)).multiplyScalar(away).add(middle);
    camera.lookAt(middle);
    camera.updateMatrixWorld();
    this.control.getHelper().updateMatrixWorld(true);
    return this.booth?.take(camera, wide, tall, this.over) ?? null;
  }

  private hits(x: number, y: number, only?: THREE.Object3D) {
    this.ray.setFromCamera(new THREE.Vector2(x, y), this.camera);
    this.model.updateMatrixWorld(true);
    return this.ray.intersectObject(only ?? this.model, true).filter(({ object }) => object.parent?.visible);
  }

  /** What is under the pointer: `x` and `y` go from -1 to 1. */
  pick(x: number, y: number): { id: string; skin: number } | null {
    const hit = this.hits(x, y)[0];
    return hit ? { id: hit.object.parent!.name, skin: hit.object.userData.skin as number } : null;
  }

  /** The point of the picked part under the pointer, in the model. */
  spot(x: number, y: number): THREE.Vector3 | null {
    const node = this.picked && this.nodes.get(this.picked.id);
    return (node && this.hits(x, y, node)[0]?.point.clone()) || null;
  }

  /** Shows where the brush would touch. False when it isn't over the picked part. */
  hover(x: number, y: number, reach: number): boolean {
    const node = this.picked && this.nodes.get(this.picked.id), hit = node && this.hits(x, y, node)[0];
    this.ring.visible = Boolean(hit);
    if (!hit) return false;
    const out = hit.face!.normal.clone().transformDirection(hit.object.matrixWorld);
    this.ring.position.copy(hit.point).addScaledVector(out, this.size * 0.002);
    this.ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), out);
    this.ring.scale.setScalar(reach * this.size * 0.5);
    return true;
  }

  /** Shows which triangles of the picked part are marked. */
  showMarks(marks: Marks | null) {
    for (const mesh of this.marked.children) (mesh as THREE.Mesh).geometry.dispose();
    this.marked.clear();
    const part = this.picked;
    if (!part || !marks) return;
    part.skins.forEach(({ geometry }, k) => {
      if (!marks[k]?.size) return;
      const index = geometry.index, corners = [...marks[k]].flatMap((face) => [0, 1, 2].map((c) => (index ? index.getX(face * 3 + c) : face * 3 + c)));
      this.marked.add(new THREE.Mesh(compact(geometry, corners), this.marker));
    });
    this.marked.matrixAutoUpdate = false;
    this.marked.matrix.copy(placeOf(part));
    this.marked.updateMatrixWorld(true);
  }

  /** The triangles of the picked part under the brush, as far as an edge or another surface. */
  under(x: number, y: number, reach: number, fence: Fence): Set<number>[] | null {
    const part = this.picked, node = part && this.nodes.get(part.id), hit = node && this.hits(x, y, node)[0];
    if (!part || !node || !hit) return null;
    const centre = hit.point.clone().applyMatrix4(node.matrixWorld.clone().invert()), wide = reach * this.size * 0.5 / Math.cbrt(Math.abs(node.matrixWorld.determinant()) || 1);
    return underBrush(part.skins, { skin: hit.object.userData.skin as number, face: hit.faceIndex! }, centre, wide, fence);
  }

  /** One touch of the brush. The first one of a stroke says what it holds. */
  touch(x: number, y: number, { brush, reach, strength }: Touch, first: boolean): boolean {
    const part = this.picked, node = part && this.nodes.get(part.id);
    if (!part || !node) return false;
    const hit = this.hits(x, y, node)[0], inside = node.matrixWorld.clone().invert(), wide = reach * this.size * 0.5 / Math.cbrt(Math.abs(node.matrixWorld.determinant()) || 1);
    if (first) {
      if (!hit) return false;
      const from = part.skins[0].geometry;
      if (this.clay?.from !== from) this.clay = { id: part.id, clay: new Clay(part.skins.map(({ geometry }) => geometry)), from };
      this.stroke = { last: hit.point.clone(), plane: new THREE.Plane().setFromNormalAndCoplanarPoint(this.camera.getWorldDirection(new THREE.Vector3()), hit.point) };
      if (brush === "grab") return true;
    }
    if (!this.stroke || !this.clay) return false;
    const { clay } = this.clay;
    if (brush === "grab") {
      // What is held follows the pointer in the plane it was picked up in.
      const to = this.ray.ray.intersectPlane(this.stroke.plane, new THREE.Vector3());
      if (!to) return false;
      const centre = this.stroke.last.clone().applyMatrix4(inside);
      clay.touch("grab", centre, wide, 1, to.clone().applyMatrix4(inside).sub(centre));
      this.stroke.last.copy(to);
      this.ring.position.copy(to);
    } else {
      if (!hit) return false;
      clay.touch(brush, hit.point.clone().applyMatrix4(inside), wide, strength);
    }
    clay.shaped().forEach((geometry, i) => { (node.children[i] as THREE.Mesh).geometry = geometry; });
    return true;
  }

  /** The brush is lifted: the new shape is a step of its own. */
  lift() {
    if (this.stroke && this.clay) this.hooks.onShape(this.clay.id, this.clay.clay.shaped());
    this.stroke = null;
    this.clay = null;
  }

  dispose() {
    this.control.detach();
    this.control.dispose();
    this.booth?.dispose();
    this.booth = null;
    this.outline.geometry.dispose();
    this.ring.geometry.dispose();
    this.dot.geometry.dispose();
    this.showMarks(null);
    this.marker.dispose();
  }
}
