import * as THREE from "three";
import { WALLS, type Wall } from "./wallSurfaces";

export type Point = [number, number, number];
/** What a part is made of, and its colour. */
export interface Paint { wall: Wall; colour: THREE.Color }
export const paint = (wall: Wall, colour: THREE.ColorRepresentation, light = 1): Paint => ({ wall, colour: new THREE.Color(colour).multiplyScalar(light) });

/** A list of numbers that grows without copying on every push. */
class Numbers {
  length = 0;
  private data: Float32Array;
  constructor(size = 4096) { this.data = new Float32Array(size); }
  add(...values: number[]) {
    if (this.length + values.length > this.data.length) {
      const bigger = new Float32Array(this.data.length * 2);
      bigger.set(this.data);
      this.data = bigger;
    }
    for (const value of values) this.data[this.length++] = value;
  }
  done(): Float32Array { return this.data.slice(0, this.length); }
}

export interface Room {
  /** Width, height and depth in metres. */
  size: Point;
  /** Where the room's lower left corner is, seen from outside, on the wall. */
  u: number;
  v: number;
  /** Whole part: what kind of room (see glass.ts). The rest makes it one of a kind. */
  mark: number;
}

/** A lamp, in world metres: it lights the ground and the walls around it. */
export interface Glow {
  at: Point;
  colour: THREE.Color;
  /** Light on the ground one metre below. */
  power: number;
  /** Metres on the ground from the lamp to where its light ends. */
  reach: number;
  /** The bulb is in sight, so it gets a soft shine around it. */
  halo?: boolean;
  /** The object it belongs to. */
  id?: string;
}

/** The corners of a wall: how far along it, how high, and how far out of it. */
type Faces = { back?: boolean; bottom?: boolean; top?: boolean; sides?: boolean };

/** Every part of one or more buildings, sorted by how it is drawn. */
export class Shape {
  private walls = { position: new Numbers(), normal: new Numbers(), uv: new Numbers(), paint: new Numbers() };
  private panes = { position: new Numbers(), normal: new Numbers(), pane: new Numbers(), room: new Numbers(), coat: new Numbers() };
  private lights = { position: new Numbers(), color: new Numbers() };
  private clear = { position: new Numbers(), normal: new Numbers() };
  readonly glows: Glow[] = [];
  private at = new THREE.Vector3();
  private x = new THREE.Vector3(1, 0, 0);
  private y = new THREE.Vector3(0, 1, 0);
  private z = new THREE.Vector3(0, 0, 1);

  /** Where the next parts go. `up` leans them, such as a car on a hill. */
  place(position: readonly number[], turn: number, up?: Point) {
    this.at.set(position[0], position[1], position[2]);
    this.y.set(...(up ?? [0, 1, 0])).normalize();
    this.x.set(Math.cos(turn), 0, -Math.sin(turn));
    this.z.crossVectors(this.x, this.y).normalize();
    this.x.crossVectors(this.y, this.z);
  }

  /** Light the surroundings from here, in the building's own metres. */
  glow([x, y, z]: Point, colour: THREE.Color, power: number, reach: number, halo = false) {
    const at = new THREE.Vector3().copy(this.at).addScaledVector(this.x, x).addScaledVector(this.y, y).addScaledVector(this.z, z);
    this.glows.push({ at: at.toArray(), colour, power, reach, halo });
  }

  /** How many triangles each list holds so far. */
  get counts() {
    const triangles = (list: Numbers) => list.length / 3 / 4 * 2;
    return { walls: triangles(this.walls.position), panes: triangles(this.panes.position), lights: triangles(this.lights.position), clear: triangles(this.clear.position) };
  }

  private put(list: Numbers, [x, y, z]: Point) {
    const { at, x: r, y: u, z: f } = this;
    list.add(at.x + r.x * x + u.x * y + f.x * z, at.y + r.y * x + u.y * y + f.y * z, at.z + r.z * x + u.z * y + f.z * z);
  }
  private point(list: Numbers, x: number, y: number, z: number) {
    const { x: r, y: u, z: f } = this;
    list.add(r.x * x + u.x * y + f.x * z, r.y * x + u.y * y + f.y * z, r.z * x + u.z * y + f.z * z);
  }

  /** Four corners, counter-clockwise from outside. `uv` holds the metres along and up at each. */
  face(corners: [Point, Point, Point, Point], { wall, colour }: Paint, uv?: [number, number][], normal?: Point, smooth?: Point[]) {
    const [a, b, c, d] = corners, p = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], q = [d[0] - b[0], d[1] - b[1], d[2] - b[2]];
    let n: Point = normal ?? [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
    const length = Math.hypot(...n) || 1;
    n = [n[0] / length, n[1] / length, n[2] / length];
    const across = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), up = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    const metres = uv ?? [[0, 0], [across, 0], [across, up], [0, up]], layer = WALLS.indexOf(wall);
    corners.forEach((corner, i) => {
      this.put(this.walls.position, corner);
      this.point(this.walls.normal, ...(smooth?.[i] ?? n));
      this.walls.uv.add(metres[i][0], metres[i][1]);
      this.walls.paint.add(colour.r, colour.g, colour.b, layer);
    });
  }

  /** Faces that share corners, shaded as one curved surface where they meet at less than `limit` radians. */
  curved(faces: { corners: [Point, Point, Point, Point]; look: Paint; uv?: [number, number][] }[], limit = 0.6) {
    const flat = faces.map(({ corners: [a, b, c, d] }) => new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]).cross(new THREE.Vector3(d[0] - b[0], d[1] - b[1], d[2] - b[2])));
    const units = flat.map((normal) => normal.clone().normalize()), meeting = new Map<string, number[]>(), least = Math.cos(limit);
    const key = (p: Point) => p.map((value) => Math.round(value * 500)).join();
    faces.forEach(({ corners }, i) => { for (const corner of new Set(corners.map(key))) meeting.set(corner, [...(meeting.get(corner) ?? []), i]); });
    faces.forEach(({ corners, look, uv }, i) => {
      if (flat[i].lengthSq() < 1e-12) return;
      this.face(corners, look, uv, undefined, corners.map((corner) => {
        const sum = new THREE.Vector3();
        for (const other of meeting.get(key(corner))!) if (units[other].dot(units[i]) > least) sum.add(flat[other]);
        return sum.normalize().toArray() as Point;
      }));
    });
  }

  /** A box between two corners. The side against a wall is left out unless asked for. */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, look: Paint, { back = true, bottom = false, top = true, sides = true }: Faces = {}) {
    this.face([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], look, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
    if (back) this.face([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], look, [[-x1, y0], [-x0, y0], [-x0, y1], [-x1, y1]]);
    if (sides) {
      this.face([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], look, [[-z1, y0], [-z0, y0], [-z0, y1], [-z1, y1]]);
      this.face([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], look, [[z0, y0], [z1, y0], [z1, y1], [z0, y1]]);
    }
    if (top) this.face([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], look, [[x0, -z1], [x1, -z1], [x1, -z0], [x0, -z0]]);
    if (bottom) this.face([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], look, [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]);
  }

  /** An upright round post. */
  post(x: number, y0: number, y1: number, z: number, radius: number, look: Paint, sides = 8, top = radius) {
    for (let i = 0; i < sides; i++) {
      const a = i / sides * Math.PI * 2, b = (i + 1) / sides * Math.PI * 2;
      const at = (angle: number, r: number, y: number): Point => [x + Math.cos(angle) * r, y, z - Math.sin(angle) * r];
      this.face([at(a, radius, y0), at(b, radius, y0), at(b, top, y1), at(a, top, y1)], look,
        [[a * radius, y0], [b * radius, y0], [b * radius, y1], [a * radius, y1]]);
      if (top > 0.02) this.face([at(a, top, y1), at(b, top, y1), [x, y1, z], [x, y1, z]], look, undefined, [0, 1, 0]);
    }
  }

  pane(corners: [Point, Point, Point, Point], normal: Point, along: [number, number][], room: Room, coat: THREE.Color, strength: number) {
    corners.forEach((corner, i) => {
      this.put(this.panes.position, corner);
      this.point(this.panes.normal, ...normal);
      this.panes.pane.add(along[i][0] - room.u, along[i][1] - room.v);
      this.panes.room.add(...room.size, room.mark);
      this.panes.coat.add(coat.r, coat.g, coat.b, strength);
    });
  }

  /** A part that shines by itself when the lamps are on. */
  light(corners: [Point, Point, Point, Point], colour: THREE.Color) {
    for (const corner of corners) {
      this.put(this.lights.position, corner);
      this.lights.color.add(colour.r, colour.g, colour.b);
    }
  }

  /** Clear glass that shows what is behind it, such as a railing or a car's window. */
  screen(corners: [Point, Point, Point, Point], normal: Point) {
    for (const corner of corners) {
      this.put(this.clear.position, corner);
      this.point(this.clear.normal, ...normal);
    }
  }

  private static build(parts: Record<string, { list: Numbers; size: number }>): THREE.BufferGeometry | null {
    const count = parts.position.list.length / 3;
    if (!count) return null;
    const geometry = new THREE.BufferGeometry(), index = new Uint32Array(count / 4 * 6);
    for (const [name, { list, size }] of Object.entries(parts)) geometry.setAttribute(name, new THREE.BufferAttribute(list.done(), size));
    for (let quad = 0; quad < count / 4; quad++) index.set([0, 1, 2, 0, 2, 3].map((corner) => quad * 4 + corner), quad * 6);
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    geometry.computeBoundingSphere();
    return geometry;
  }

  /** The finished lists; null where nothing was added. */
  build() {
    const { walls, panes, lights, clear } = this, part = (list: Numbers, size = 3) => ({ list, size });
    return {
      walls: Shape.build({ position: part(walls.position), normal: part(walls.normal), uv: part(walls.uv, 2), paint: part(walls.paint, 4) }),
      panes: Shape.build({ position: part(panes.position), normal: part(panes.normal), pane: part(panes.pane, 2), room: part(panes.room, 4), coat: part(panes.coat, 4) }),
      lights: Shape.build({ position: part(lights.position), color: part(lights.color) }),
      clear: Shape.build({ position: part(clear.position), normal: part(clear.normal) }),
    };
  }
}

/** One flat side of a building. `u` runs to the right seen from outside, `v` up, `o` out of the wall. */
export class Side {
  readonly normal: Point;
  constructor(readonly shape: Shape, private start: Point, private right: [number, number], readonly width: number) {
    this.normal = [-right[1], 0, right[0]];
  }

  at(u: number, v: number, o = 0): Point {
    const [rx, rz] = this.right;
    return [this.start[0] + rx * u - rz * o, this.start[1] + v, this.start[2] + rz * u + rx * o];
  }

  quad(u0: number, v0: number, u1: number, v1: number, look: Paint, o = 0) {
    if (u1 - u0 < 1e-4 || v1 - v0 < 1e-4) return;
    this.shape.face([this.at(u0, v0, o), this.at(u1, v0, o), this.at(u1, v1, o), this.at(u0, v1, o)], look, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], this.normal);
  }

  /** A wall with a sloping top, such as a gable: heights at the left, the middle and the right. */
  gable(v0: number, rise: number, look: Paint, u0 = 0, u1 = this.width) {
    const mid = (u0 + u1) / 2;
    this.shape.face([this.at(u0, v0), this.at(u1, v0), this.at(mid, v0 + rise), this.at(mid, v0 + rise)], look, [[u0, v0], [u1, v0], [mid, v0 + rise], [mid, v0 + rise]], this.normal);
  }

  box(u0: number, v0: number, o0: number, u1: number, v1: number, o1: number, look: Paint, { back = false, bottom = true, top = true, sides = true }: Faces = {}) {
    const { at, shape } = { at: this.at.bind(this), shape: this.shape };
    shape.face([at(u0, v0, o1), at(u1, v0, o1), at(u1, v1, o1), at(u0, v1, o1)], look, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
    if (back) shape.face([at(u1, v0, o0), at(u0, v0, o0), at(u0, v1, o0), at(u1, v1, o0)], look);
    if (sides) {
      shape.face([at(u1, v0, o1), at(u1, v0, o0), at(u1, v1, o0), at(u1, v1, o1)], look, [[u1, v0], [u1 + o1 - o0, v0], [u1 + o1 - o0, v1], [u1, v1]]);
      shape.face([at(u0, v0, o0), at(u0, v0, o1), at(u0, v1, o1), at(u0, v1, o0)], look, [[u0 - o1 + o0, v0], [u0, v0], [u0, v1], [u0 - o1 + o0, v1]]);
    }
    if (top) shape.face([at(u0, v1, o1), at(u1, v1, o1), at(u1, v1, o0), at(u0, v1, o0)], look, [[u0, 0], [u1, 0], [u1, o1 - o0], [u0, o1 - o0]]);
    if (bottom) shape.face([at(u0, v0, o0), at(u1, v0, o0), at(u1, v0, o1), at(u0, v0, o1)], look);
  }

  light(u0: number, v0: number, u1: number, v1: number, o: number, colour: THREE.Color) {
    this.shape.light([this.at(u0, v0, o), this.at(u1, v0, o), this.at(u1, v1, o), this.at(u0, v1, o)], colour);
  }

  pane(u0: number, v0: number, u1: number, v1: number, o: number, room: Room, coat: THREE.Color, strength: number) {
    this.shape.pane([this.at(u0, v0, o), this.at(u1, v0, o), this.at(u1, v1, o), this.at(u0, v1, o)], this.normal, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], room, coat, strength);
  }

  screen(u0: number, v0: number, u1: number, v1: number, o: number) {
    this.shape.screen([this.at(u0, v0, o), this.at(u1, v0, o), this.at(u1, v1, o), this.at(u0, v1, o)], this.normal);
  }
}

/** The four sides of a block, front (+z) first, then right, back and left. */
export function sidesOf(shape: Shape, x: number, y: number, z: number, w: number, d: number): [Side, Side, Side, Side] {
  return [
    new Side(shape, [x - w / 2, y, z + d / 2], [1, 0], w), new Side(shape, [x + w / 2, y, z + d / 2], [0, -1], d),
    new Side(shape, [x + w / 2, y, z - d / 2], [-1, 0], w), new Side(shape, [x - w / 2, y, z - d / 2], [0, 1], d),
  ];
}
