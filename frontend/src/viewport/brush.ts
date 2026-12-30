import * as THREE from "three";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";

export type GroundSpot = [x: number, z: number];

export interface BrushTool {
  /** "paint" follows the pointer while it is pressed. "points" takes one spot for each press. */
  kind: "paint" | "points";
  /** Metres from the middle to the ring. */
  radius: number;
  /** Red, for taking away. */
  erase?: boolean;
  /** How many marks each touch leaves, to show about how much will grow. */
  marks?: number;
  /** Shows the stroke so far while it is painted. */
  onPaint?: (path: GroundSpot[]) => void;
  /** Spots to keep marked, like the points of a path so far. */
  spots?: Array<[number, number, number]>;
}

const PAINT = 0xe9b76b, ERASE = 0xe26d5c;
/** The most touches one stroke is made of, so it stays one quick change. */
const LONGEST = 40;

/** A round brush on the ground. While it is out, the left button paints and the right one still looks around. */
export class Brush {
  private scene = new THREE.Scene();
  private tool: BrushTool | null = null;
  private stroke: GroundSpot[] | null = null;
  private line = new LineMaterial({ color: PAINT, linewidth: 2.5, depthTest: false, depthWrite: false, toneMapped: false, transparent: true });
  private ring = new LineSegments2(new LineSegmentsGeometry(), this.line);
  private dots = new THREE.Points(new THREE.BufferGeometry(),
    new THREE.PointsMaterial({ color: PAINT, size: 5, sizeAttenuation: false, depthTest: false, toneMapped: false, transparent: true }));

  constructor(
    private container: HTMLElement,
    /** The ground under a point of the page. */
    private spot: (clientX: number, clientY: number) => [number, number, number] | null,
    private ground: (x: number, z: number) => number,
    private onStroke: (path: GroundSpot[]) => void,
    /** Called when the brush comes out or goes away. */
    private onHold: (held: boolean) => void,
    /** Where on the ground the pointer is, while the brush is out. */
    private onSpot: (at: [number, number, number] | null) => void = () => {},
  ) {
    this.ring.frustumCulled = this.dots.frustumCulled = false;
    this.scene.add(this.ring, this.dots);
    this.clear();
    // On the way down, so a press never reaches the camera or the things in the scene.
    container.addEventListener("pointerdown", this.onDown, true);
    container.addEventListener("pointermove", this.onMove, true);
    window.addEventListener("pointerup", this.onUp, true);
    window.addEventListener("pointercancel", this.onUp, true);
  }

  use(tool: BrushTool | null) {
    if (Boolean(tool) !== Boolean(this.tool)) this.onHold(Boolean(tool));
    this.tool = tool;
    if (!tool) {
      this.stroke = null;
      this.clear();
      return;
    }
    if (tool.spots) this.putDots(tool.spots.flatMap(([x, y, z]) => [x, y + 0.3, z]), 9);
    const color = tool.erase ? ERASE : PAINT;
    this.line.color.set(color);
    (this.dots.material as THREE.PointsMaterial).color.set(color);
  }

  /** One touch of the brush, without a pointer. Returns false while the brush is away. */
  touch(clientX: number, clientY: number): boolean {
    if (!this.tool) return false;
    const at = this.spot(clientX, clientY);
    if (!at) return true;
    this.ring.visible = true;
    this.drawRing(at[0], at[2]);
    this.onStroke([[at[0], at[2]]]);
    return true;
  }

  /** Takes the marks of the last stroke away, once what it planted is there. */
  clear() {
    this.ring.visible = this.dots.visible = false;
  }

  render(renderer: THREE.WebGLRenderer, camera: THREE.Camera) {
    if (!this.tool || (!this.ring.visible && !this.dots.visible)) return;
    renderer.autoClear = false;
    renderer.render(this.scene, camera);
    renderer.autoClear = true;
  }

  dispose() {
    this.container.removeEventListener("pointerdown", this.onDown, true);
    this.container.removeEventListener("pointermove", this.onMove, true);
    window.removeEventListener("pointerup", this.onUp, true);
    window.removeEventListener("pointercancel", this.onUp, true);
    this.ring.geometry.dispose();
    this.line.dispose();
    this.dots.geometry.dispose();
    (this.dots.material as THREE.Material).dispose();
  }

  /** Only presses on the scene itself count, not on the buttons over it. */
  private takes(event: PointerEvent): boolean {
    return this.tool !== null && event.target instanceof HTMLCanvasElement;
  }

  private onDown = (event: PointerEvent) => {
    if (!this.takes(event) || event.button !== 0) return;
    event.stopPropagation();
    const at = this.spot(event.clientX, event.clientY);
    if (!at) return;
    if (this.tool!.kind === "points") this.onStroke([[at[0], at[2]]]);
    else {
      this.stroke = [[at[0], at[2]]];
      this.drawMarks();
      this.tool!.onPaint?.(this.stroke);
    }
  };

  private onMove = (event: PointerEvent) => {
    if (!this.takes(event)) return;
    const at = this.spot(event.clientX, event.clientY);
    this.ring.visible = at !== null;
    this.onSpot(at);
    if (!at) return;
    this.drawRing(at[0], at[2]);
    if (!this.stroke) return;
    event.stopPropagation();
    const before = this.stroke;
    this.stroke = extendStroke(before, [at[0], at[2]], this.tool!.radius);
    this.drawMarks();
    if (this.stroke.length > before.length) this.tool!.onPaint?.(this.stroke);
  };

  private onUp = (event: PointerEvent) => {
    const stroke = this.stroke;
    if (!stroke) return;
    this.stroke = null;
    if (event.type === "pointercancel") this.dots.visible = false;
    else this.onStroke(stroke);
  };

  private drawRing(x: number, z: number) {
    const radius = Math.max(0.5, this.tool!.radius), points: number[] = [], sides = 72;
    const at = (i: number) => {
      const angle = (i / sides) * Math.PI * 2, px = x + Math.cos(angle) * radius, pz = z + Math.sin(angle) * radius;
      return [px, this.ground(px, pz) + 0.1, pz];
    };
    for (let i = 0; i < sides; i++) points.push(...at(i), ...at(i + 1));
    this.ring.geometry.dispose();
    this.ring.geometry = new LineSegmentsGeometry().setPositions(points);
  }

  private drawMarks() {
    const { radius, marks = 8 } = this.tool!, points: number[] = [];
    for (const [x, z] of this.stroke ?? []) for (let i = 0; i < marks; i++) {
      const angle = i * 2.399963 + x, far = Math.sqrt((i + 0.5) / marks) * radius;
      const px = x + Math.cos(angle) * far, pz = z + Math.sin(angle) * far;
      points.push(px, this.ground(px, pz) + 0.3, pz);
    }
    this.putDots(points, 5);
  }

  private putDots(points: number[], size: number) {
    this.dots.geometry.dispose();
    this.dots.geometry = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
    (this.dots.material as THREE.PointsMaterial).size = size;
    this.dots.visible = points.length > 0;
  }
}

/** Adds touches a radius apart up to the pointer, so a quick stroke has no holes. */
export function extendStroke(stroke: GroundSpot[], to: GroundSpot, radius: number): GroundSpot[] {
  const next = [...stroke], step = Math.max(0.5, radius * 1.2);
  for (;;) {
    const [x, z] = next[next.length - 1], dx = to[0] - x, dz = to[1] - z, far = Math.hypot(dx, dz);
    if (far < step || next.length >= LONGEST) return next;
    next.push([x + (dx / far) * step, z + (dz / far) * step]);
  }
}
