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
  constructor(size = 1024) { this.data = new Float32Array(size); }
  /** Two, three or four numbers at once. */
  add(a: number, b: number, c?: number, d?: number) {
    if (this.length + 4 > this.data.length) {
      const bigger = new Float32Array(this.data.length * 2);
      bigger.set(this.data);
      this.data = bigger;
    }
    const { data } = this;
    data[this.length++] = a;
    data[this.length++] = b;
    if (c !== undefined) data[this.length++] = c;
    if (d !== undefined) data[this.length++] = d;
  }
  /** Everything in another list. */
  addAll(other: Numbers) {
    const length = this.length + other.length;
    if (length + 4 > this.data.length) {
      const bigger = new Float32Array(Math.max(length + 4, this.data.length * 2));
      bigger.set(this.data);
      this.data = bigger;
    }
    this.data.set(other.data.subarray(0, other.length), this.length);
    this.length = length;
  }
  /** Give back the room that isn't used. */
  trim() { this.data = this.data.slice(0, this.length); }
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

/** The lists that solid parts go in: the outside, the rooms inside, what stands in those, and both sides of doors that can open. */
export type Layer = "walls" | "inside" | "stuff" | "leaves" | "backs";
/** How much light reaches a corner in a room: from outside, and from the lamps. */
export type Shade = (at: Point, normal: Point) => [number, number];
const HALF_LIT: [number, number] = [0.5, 0.5];
/** What the leaves of a door are made of. */
export interface LeafLook { leaf: Paint; metal: Paint; fine: number }
const solids = () => ({ position: new Numbers(), normal: new Numbers(), uv: new Numbers(), paint: new Numbers(), shine: new Numbers() });

/** The corners of a wall: how far along it, how high, and how far out of it. */
type Faces = { back?: boolean; bottom?: boolean; top?: boolean; sides?: boolean };

/** Every part of one or more buildings, sorted by how it is drawn. */
export class Shape {
  private solid: Record<Layer, ReturnType<typeof solids>> = { walls: solids(), inside: solids(), stuff: solids(), leaves: solids(), backs: solids() };
  private panes = { position: new Numbers(), normal: new Numbers(), pane: new Numbers(), room: new Numbers(), coat: new Numbers() };
  private lights = { position: new Numbers(), color: new Numbers() };
  private clear = { position: new Numbers(), normal: new Numbers() };
  private glazing = { position: new Numbers(), normal: new Numbers() };
  private sheets = { position: new Numbers(), normal: new Numbers() };
  private layer: Layer = "walls";
  /** Works out the light in the rooms of the building that is being drawn, in its own metres. */
  shade: Shade | null = null;
  /** Where parts go within the building: a turn and a move. */
  private spot = { x: 0, y: 0, z: 0, cos: 1, sin: 0 };
  readonly glows: Glow[] = [];
  /** What each door of the building that is being drawn is made of, from its left end to its right. */
  hung: LeafLook[] = [];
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

  /** A door that opens belongs here. Its leaves are drawn when the building is done. */
  hang(look: LeafLook) { this.hung.push(look); }

  /** Everything that `draw` adds goes in another list. */
  into(layer: Layer, draw: () => void) {
    const before = this.layer;
    this.layer = layer;
    draw();
    this.layer = before;
  }

  /** Everything that `draw` adds stands at a spot of the building, turned by `turn` radians. */
  within(x: number, y: number, z: number, turn: number, draw: () => void) {
    const before = this.spot, cos = Math.cos(turn), sin = Math.sin(turn);
    const [px, py, pz] = this.local([x, y, z]);
    this.spot = { x: px, y: py, z: pz, cos: before.cos * cos - before.sin * sin, sin: before.sin * cos + before.cos * sin };
    draw();
    this.spot = before;
  }
  private local([x, y, z]: Point): Point {
    const { spot } = this;
    return [spot.x + spot.cos * x + spot.sin * z, spot.y + y, spot.z - spot.sin * x + spot.cos * z];
  }

  /** Light the surroundings from here, in the building's own metres. */
  glow([x, y, z]: Point, colour: THREE.Color, power: number, reach: number, halo = false) {
    const at = new THREE.Vector3().copy(this.at).addScaledVector(this.x, x).addScaledVector(this.y, y).addScaledVector(this.z, z);
    this.glows.push({ at: at.toArray(), colour, power, reach, halo });
  }

  private get lists(): Numbers[] {
    const { solid, panes, lights, clear, sheets, glazing } = this;
    return [...Object.values(solid), panes, lights, clear, sheets, glazing].flatMap((part) => Object.values(part));
  }

  /** Everything that another shape holds. That one stays as it is. */
  take(other: Shape) {
    const from = other.lists;
    this.lists.forEach((list, i) => list.addAll(from[i]));
  }

  /** Nothing more is added, so it needs no room to grow. */
  finish(): this {
    for (const list of this.lists) list.trim();
    return this;
  }

  /** How many triangles each list holds so far. */
  get counts() {
    const triangles = (list: Numbers) => list.length / 3 / 4 * 2, { solid } = this;
    return {
      walls: triangles(solid.walls.position), panes: triangles(this.panes.position), lights: triangles(this.lights.position), clear: triangles(this.clear.position),
      inside: triangles(solid.inside.position), stuff: triangles(solid.stuff.position), leaves: triangles(solid.leaves.position), backs: triangles(solid.backs.position), sheets: triangles(this.sheets.position), glazing: triangles(this.glazing.position),
    };
  }

  private put(list: Numbers, corner: Point) {
    const { at, x: r, y: u, z: f, spot } = this, y = spot.y + corner[1];
    const x = spot.x + spot.cos * corner[0] + spot.sin * corner[2], z = spot.z - spot.sin * corner[0] + spot.cos * corner[2];
    list.add(at.x + r.x * x + u.x * y + f.x * z, at.y + r.y * x + u.y * y + f.y * z, at.z + r.z * x + u.z * y + f.z * z);
  }
  private point(list: Numbers, across: number, y: number, ahead: number) {
    const { x: r, y: u, z: f, spot } = this, x = spot.cos * across + spot.sin * ahead, z = -spot.sin * across + spot.cos * ahead;
    list.add(r.x * x + u.x * y + f.x * z, r.y * x + u.y * y + f.y * z, r.z * x + u.z * y + f.z * z);
  }

  /** Four corners, counter-clockwise from outside. `uv` holds the metres along and up at each, and `lit` the light in a room where it's known already. */
  face(corners: [Point, Point, Point, Point], { wall, colour }: Paint, uv?: [number, number][], normal?: Point, smooth?: Point[], lit?: [number, number][]) {
    const [a, b, c, d] = corners, px = c[0] - a[0], py = c[1] - a[1], pz = c[2] - a[2], qx = d[0] - b[0], qy = d[1] - b[1], qz = d[2] - b[2];
    let nx = normal ? normal[0] : py * qz - pz * qy, ny = normal ? normal[1] : pz * qx - px * qz, nz = normal ? normal[2] : px * qy - py * qx;
    const length = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1, layer = WALLS.indexOf(wall), list = this.solid[this.layer], { spot } = this;
    nx /= length; ny /= length; nz /= length;
    const inside = this.layer === "inside" || this.layer === "stuff" || this.layer === "backs";
    const across = uv ? 0 : Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), up = uv ? 0 : Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    for (let i = 0; i < 4; i++) {
      const corner = corners[i], own = smooth?.[i], fx = own ? own[0] : nx, fy = own ? own[1] : ny, fz = own ? own[2] : nz;
      this.put(list.position, corner);
      this.point(list.normal, fx, fy, fz);
      if (uv) list.uv.add(uv[i][0], uv[i][1]);
      else list.uv.add(i === 1 || i === 2 ? across : 0, i > 1 ? up : 0);
      list.paint.add(colour.r, colour.g, colour.b, layer);
      if (!inside) continue;
      const shine = lit?.[i] ?? this.shade?.(this.local(corner), [spot.cos * fx + spot.sin * fz, fy, -spot.sin * fx + spot.cos * fz]) ?? HALF_LIT;
      list.shine.add(shine[0], shine[1]);
    }
  }

  /**
   * A box with rounded edges, lit as one soft shape. The grain of its wood runs along `grain`.
   * With `round` 0 its edges are sharp, which takes a fifth of the parts.
   */
  soft(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, look: Paint, round = 0.02, grain: 0 | 1 | 2 = 1, open: { bottom?: boolean; back?: boolean } = {}) {
    const low = [x0, y0, z0], high = [x1, y1, z1], r = Math.min(round, (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2);
    const map = ([x, y, z]: Point, axis: number): [number, number] => {
      const at = [x, y, z], along = axis === grain ? (axis + 1) % 3 : grain;
      return [at[3 - axis - along], at[along]];
    };
    // Each corner has three points, one on each face that meets there.
    const point = (axis: number, sign: number[]): Point => sign.map((side, i) => (side > 0 ? high[i] - (i === axis ? 0 : r) : low[i] + (i === axis ? 0 : r))) as Point;
    const facing = (axis: number, sign: number): Point => [0, 1, 2].map((i) => (i === axis ? sign : 0)) as Point;
    const add = (points: { at: Point; way: Point }[], axis: number) => {
      const [a, b, c] = points.map(({ at }) => at), u = b.map((value, i) => value - a[i]), v = c.map((value, i) => value - a[i]);
      const way = [0, 1, 2].map((i) => points.reduce((sum, item) => sum + item.way[i], 0)), cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const list = cross[0] * way[0] + cross[1] * way[1] + cross[2] * way[2] < 0 ? [points[0], points[3], points[2], points[1]] : points;
      this.face(list.map(({ at }) => at) as [Point, Point, Point, Point], look, list.map(({ at }) => map(at, axis)), undefined, list.map((item) => item.way));
    };
    for (let axis = 0; axis < 3; axis++) for (const side of [-1, 1]) {
      if (open.bottom && axis === 1 && side < 0 || open.back && axis === 2 && side < 0) continue;
      const [b, c] = [(axis + 1) % 3, (axis + 2) % 3];
      add([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => { const sign = [0, 0, 0]; sign[axis] = side; sign[b] = p; sign[c] = q; return { at: point(axis, sign), way: facing(axis, side) }; }), axis);
    }
    if (r < 0.004) return;
    for (let along = 0; along < 3; along++) for (const p of [-1, 1]) for (const q of [-1, 1]) {
      const [a, b] = [(along + 1) % 3, (along + 2) % 3], sign = (end: number) => { const all = [0, 0, 0]; all[along] = end; all[a] = p; all[b] = q; return all; };
      if (open.bottom && (a === 1 && p < 0 || b === 1 && q < 0) || open.back && (a === 2 && p < 0 || b === 2 && q < 0)) continue;
      add([{ at: point(a, sign(-1)), way: facing(a, p) }, { at: point(a, sign(1)), way: facing(a, p) }, { at: point(b, sign(1)), way: facing(b, q) }, { at: point(b, sign(-1)), way: facing(b, q) }], a);
    }
    for (const p of [-1, 1]) for (const q of [-1, 1]) for (const s of [-1, 1]) {
      if (open.bottom && q < 0 || open.back && s < 0) continue;
      const sign = [p, q, s], corner = [0, 1, 2].map((axis) => ({ at: point(axis, sign), way: facing(axis, sign[axis]) }));
      add([...corner, corner[2]], 0);
    }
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

  /** Clear glass that shows what is behind it, such as a railing or a car's window. `window` is for one with a room behind it. */
  screen(corners: [Point, Point, Point, Point], normal: Point, window = false) {
    const list = this.layer === "leaves" ? this.sheets : window ? this.glazing : this.clear;
    for (const corner of corners) {
      this.put(list.position, corner);
      this.point(list.normal, ...normal);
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
    const { solid, panes, lights, clear, sheets, glazing } = this, part = (list: Numbers, size = 3) => ({ list, size });
    const made = ({ position, normal, uv, paint, shine }: ReturnType<typeof solids>) => Shape.build({ position: part(position), normal: part(normal), uv: part(uv, 2), paint: part(paint, 4), ...(shine.length ? { shine: part(shine, 2) } : {}) });
    return {
      walls: made(solid.walls),
      panes: Shape.build({ position: part(panes.position), normal: part(panes.normal), pane: part(panes.pane, 2), room: part(panes.room, 4), coat: part(panes.coat, 4) }),
      lights: Shape.build({ position: part(lights.position), color: part(lights.color) }),
      clear: Shape.build({ position: part(clear.position), normal: part(clear.normal) }),
      inside: made(solid.inside),
      stuff: made(solid.stuff),
      leaves: made(solid.leaves),
      backs: made(solid.backs),
      sheets: Shape.build({ position: part(sheets.position), normal: part(sheets.normal) }),
      glazing: Shape.build({ position: part(glazing.position), normal: part(glazing.normal) }),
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

  screen(u0: number, v0: number, u1: number, v1: number, o: number, window = false) {
    this.shape.screen([this.at(u0, v0, o), this.at(u1, v0, o), this.at(u1, v1, o), this.at(u0, v1, o)], this.normal, window);
  }
}

/** The four sides of a block, front (+z) first, then right, back and left. */
export function sidesOf(shape: Shape, x: number, y: number, z: number, w: number, d: number): [Side, Side, Side, Side] {
  return [
    new Side(shape, [x - w / 2, y, z + d / 2], [1, 0], w), new Side(shape, [x + w / 2, y, z + d / 2], [0, -1], d),
    new Side(shape, [x + w / 2, y, z - d / 2], [-1, 0], w), new Side(shape, [x - w / 2, y, z - d / 2], [0, 1], d),
  ];
}
