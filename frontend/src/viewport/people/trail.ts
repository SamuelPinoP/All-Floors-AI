import * as THREE from "three";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import type { SceneObject } from "../../types";
import type { Ground, Spot } from "./ground";

const COLOR = 0xe9b76b;

/** Everywhere somebody goes on their walk, starting at home. */
export function legs({ position, person }: SceneObject): [Spot, Spot][] {
  const home: Spot = [position[0], position[2]], stops = [home, ...(person?.route ?? [])];
  const found = stops.slice(1).map((stop, i): [Spot, Spot] => [stops[i], stop]);
  if (person?.route_ends === "round" && stops.length > 2) found.push([stops[stops.length - 1], home]);
  return found;
}

/** The walk of the person who is selected, drawn on the ground the way they will really go. */
export class Trail {
  private scene = new THREE.Scene();
  private line = new LineMaterial({ color: COLOR, linewidth: 3.5, dashed: true, dashSize: 0.9, gapSize: 0.5, depthTest: false, depthWrite: false, toneMapped: false, transparent: true });
  private path = new LineSegments2(new LineSegmentsGeometry(), this.line);
  private dots = new THREE.Points(new THREE.BufferGeometry(),
    new THREE.PointsMaterial({ color: COLOR, size: 10, sizeAttenuation: false, depthTest: false, toneMapped: false, transparent: true }));

  constructor(private height: (x: number, z: number) => number) {
    this.path.frustumCulled = this.dots.frustumCulled = false;
    this.scene.add(this.path, this.dots);
    this.show(null);
  }

  get visible(): boolean { return this.path.visible || this.dots.visible; }

  /** Shows the walk of one person, or none. The ground is only asked for when there is a walk to show. */
  show(object: SceneObject | null, ground?: () => Ground) {
    const walks = object?.person?.doing === "walk" && object.person.route?.length ? object : null;
    this.path.visible = this.dots.visible = false;
    if (!walks || !ground) return;
    const lines: number[] = [], stops: number[] = [], lift = 0.12;
    for (const [from, to] of legs(walks)) {
      const way = ground().way(from, to);
      stops.push(to[0], this.height(...to) + lift, to[1]);
      // A place that can't be reached has a mark, and no line that goes there.
      if (!way) continue;
      for (let i = 1; i < way.length; i++) {
        const [ax, az] = way[i - 1], [bx, bz] = way[i], parts = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 1.5));
        const at = (k: number) => {
          const x = ax + ((bx - ax) * k) / parts, z = az + ((bz - az) * k) / parts;
          return [x, this.height(x, z) + lift, z];
        };
        for (let k = 0; k < parts; k++) lines.push(...at(k), ...at(k + 1));
      }
    }
    this.path.geometry.dispose();
    this.path.geometry = new LineSegmentsGeometry().setPositions(lines);
    this.path.computeLineDistances();
    this.path.visible = lines.length > 0;
    this.dots.geometry.dispose();
    this.dots.geometry = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(stops, 3));
    this.dots.visible = true;
  }

  render(renderer: THREE.WebGLRenderer, camera: THREE.Camera) {
    if (!this.visible) return;
    renderer.autoClear = false;
    renderer.render(this.scene, camera);
    renderer.autoClear = true;
  }

  dispose() {
    this.path.geometry.dispose();
    this.line.dispose();
    this.dots.geometry.dispose();
    (this.dots.material as THREE.Material).dispose();
  }
}
