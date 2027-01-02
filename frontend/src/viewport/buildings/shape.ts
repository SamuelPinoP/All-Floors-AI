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
  /** Somebody gave the walls of this building a surface of their own, so no single bricks belong on them. */
  covered = false;
  /** Small things that only somebody at the door can make out: drawn with the rest, left out, or nothing but those. */
  details: "with" | "without" | "only" = "with";
  private detail = false;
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
  hang(look: LeafLook) { if (!this.skipped) this.hung.push(look); }

  /** What `draw` adds can only be made out by somebody who stands close. */
  near(draw: () => void) {
    if (this.details === "without") return;
    this.detail = true;
    draw();
    this.detail = false;
  }
  private get skipped() { return this.details === "only" && !this.detail; }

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
    if (this.skipped) return;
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
    if (this.skipped) return;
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
   * With `round` 0 its edges are sharp, which takes a fifth of the parts. `against` is a side nobody sees,
   * such as the one on a wall: which axis, and which end of it. `place` says where on its surface each corner is.
   */
  soft(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, look: Paint, round = 0.02, grain: 0 | 1 | 2 = 1, open: { bottom?: boolean; back?: boolean; against?: [number, number] } = {}, place?: (at: Point, axis: number) => [number, number]) {
    if (this.skipped) return;
    const shut = (axis: number, end: number) => open.bottom && axis === 1 && end < 0 || open.back && axis === 2 && end < 0 || open.against?.[0] === axis && open.against[1] === end;
    const low = [x0, y0, z0], high = [x1, y1, z1], r = Math.min(round, (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2);
    const map = place ?? (([x, y, z]: Point, axis: number): [number, number] => {
      const at = [x, y, z], along = axis === grain ? (axis + 1) % 3 : grain;
      return [at[3 - axis - along], at[along]];
    });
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
      if (shut(axis, side)) continue;
      const [b, c] = [(axis + 1) % 3, (axis + 2) % 3];
      add([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => { const sign = [0, 0, 0]; sign[axis] = side; sign[b] = p; sign[c] = q; return { at: point(axis, sign), way: facing(axis, side) }; }), axis);
    }
    if (r < 0.004) return;
    for (let along = 0; along < 3; along++) for (const p of [-1, 1]) for (const q of [-1, 1]) {
      const [a, b] = [(along + 1) % 3, (along + 2) % 3], sign = (end: number) => { const all = [0, 0, 0]; all[along] = end; all[a] = p; all[b] = q; return all; };
      if (shut(a, p) || shut(b, q)) continue;
      add([{ at: point(a, sign(-1)), way: facing(a, p) }, { at: point(a, sign(1)), way: facing(a, p) }, { at: point(b, sign(1)), way: facing(b, q) }, { at: point(b, sign(-1)), way: facing(b, q) }], a);
    }
    for (const p of [-1, 1]) for (const q of [-1, 1]) for (const s of [-1, 1]) {
      if (shut(0, p) || shut(1, q) || shut(2, s)) continue;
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

  /** A round tube through points, such as a lamp's arm or a pipe. */
  tube(path: Point[], radius: number, look: Paint, sides: number) {
    if (this.skipped) return;
    const on = path.map((point) => new THREE.Vector3(...point)), rings: [Point, Point][][] = [];
    const first = on[1].clone().sub(on[0]).normalize(), side = new THREE.Vector3(Math.abs(first.y) > 0.9 ? 1 : 0, Math.abs(first.y) > 0.9 ? 0 : 1, 0).cross(first).normalize();
    on.forEach((point, i) => {
      const along = on[Math.min(on.length - 1, i + 1)].clone().sub(on[Math.max(0, i - 1)]).normalize();
      side.addScaledVector(along, -side.dot(along)).normalize();
      const other = along.clone().cross(side);
      rings.push(Array.from({ length: sides }, (_, j) => {
        const a = j / sides * Math.PI * 2, out = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(other, Math.sin(a));
        return [point.clone().addScaledVector(out, radius).toArray(), out.toArray()];
      }));
    });
    let run = 0;
    for (let i = 1; i < rings.length; i++) {
      const next = run + on[i].distanceTo(on[i - 1]);
      for (let j = 0; j < sides; j++) {
        const k = (j + 1) % sides, [a, na] = rings[i - 1][j], [b, nb] = rings[i - 1][k], [c, nc] = rings[i][k], [d, nd] = rings[i][j];
        const u = (n: number) => n / sides * Math.PI * 2 * radius;
        this.face([a, b, c, d], look, [[u(j), run], [u(j + 1), run], [u(j + 1), next], [u(j), next]], undefined, [na, nb, nc, nd]);
      }
      run = next;
    }
  }

  pane(corners: [Point, Point, Point, Point], normal: Point, along: [number, number][], room: Room, coat: THREE.Color, strength: number) {
    if (this.skipped) return;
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
    if (this.skipped) return;
    for (const corner of corners) {
      this.put(this.lights.position, corner);
      this.lights.color.add(colour.r, colour.g, colour.b);
    }
  }

  /** Clear glass that shows what is behind it, such as a railing or a car's window. `window` is for one with a room behind it. */
  screen(corners: [Point, Point, Point, Point], normal: Point, window = false) {
    if (this.skipped) return;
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

/** How long and how high a brick is with its mortar, in metres: the picture in wallSurfaces.ts has eight by twenty-four of them on a tile. */
export const BRICK = [0.225, 0.075] as const;

/** One flat side of a building. `u` runs to the right seen from outside, `v` up, `o` out of the wall. */
export class Side {
  readonly normal: Point;
  /** How far plaster is rounded off at the corners of the building, in metres. All four sides of it have to agree. */
  round = 0;
  constructor(readonly shape: Shape, private start: Point, private right: [number, number], readonly width: number) {
    this.normal = [-right[1], 0, right[0]];
  }

  at(u: number, v: number, o = 0): Point {
    const [rx, rz] = this.right;
    return [this.start[0] + rx * u - rz * o, this.start[1] + v, this.start[2] + rz * u + rx * o];
  }

  /**
   * Where on its picture a metre along the wall is. Bricks are made a hair longer or shorter, so that a wall ends with
   * half a brick in the rows that start with a whole one. Then the rows go on around the corner.
   */
  on(u: number, look: Paint) {
    if (look.wall !== "brick" || this.width < 2) return u;
    return u / this.width * BRICK[0] * (Math.round(this.width / BRICK[0] - 0.5) + 0.5);
  }

  quad(u0: number, v0: number, u1: number, v1: number, look: Paint, o = 0) {
    if (u1 - u0 < 1e-4 || v1 - v0 < 1e-4) return;
    const a = this.on(u0, look), b = this.on(u1, look);
    this.shape.face([this.at(u0, v0, o), this.at(u1, v0, o), this.at(u1, v1, o), this.at(u0, v1, o)], look, [[a, v0], [b, v0], [b, v1], [a, v1]], this.normal);
  }

  /** The corner where this side ends and the next one begins, rounded off. */
  turn(v0: number, v1: number, look: Paint, steps = 3) {
    const { round: r, width, normal } = this, [rx, rz] = this.right;
    const at = (i: number, v: number) => { const a = i / steps * Math.PI / 2; return this.at(width - r + r * Math.sin(a), v, r * Math.cos(a) - r); };
    const way = (i: number): Point => { const a = i / steps * Math.PI / 2, c = Math.cos(a), s = Math.sin(a); return [normal[0] * c + rx * s, 0, normal[2] * c + rz * s]; };
    for (let i = 0; i < steps; i++) {
      const u = (n: number) => width - r + n / steps * Math.PI / 2 * r;
      this.shape.face([at(i, v0), at(i + 1, v0), at(i + 1, v1), at(i, v1)], look, [[u(i), v0], [u(i + 1), v0], [u(i + 1), v1], [u(i), v1]], undefined, [way(i), way(i + 1), way(i + 1), way(i)]);
    }
  }

  /** A box on the wall with rounded edges. The grain of its wood runs along `u`, `v` or `o`. With `free` it's closed at the back too. */
  soft(u0: number, v0: number, o0: number, u1: number, v1: number, o1: number, look: Paint, round = 0.012, grain: "u" | "v" | "o" = "u", free = false, place?: (at: Point, axis: number) => [number, number]) {
    const axis = this.normal[0] ? 0 : 2, a = this.at(u0, v0, free ? o0 : o0 - round), b = this.at(u1, v1, o1);
    this.shape.soft(Math.min(a[0], b[0]), a[1], Math.min(a[2], b[2]), Math.max(a[0], b[0]), b[1], Math.max(a[2], b[2]), look, round,
      grain === "v" ? 1 : grain === "o" ? axis : axis === 0 ? 2 : 0, free ? {} : { against: [axis, -Math.sign(this.normal[axis])] }, place);
  }

  /** Something round that stands out of the wall, such as a button or a cap, with a rounded rim. */
  boss(u: number, v: number, o0: number, o1: number, radius: number, look: Paint, sides = 12, rim = 0.3) {
    const r = Math.min(radius, Math.abs(o1 - o0)) * rim, [rx, rz] = this.right, { normal: n } = this;
    const ring = (i: number, out: number, o: number) => { const a = i / sides * Math.PI * 2; return this.at(u + Math.cos(a) * out, v + Math.sin(a) * out, o); };
    const way = (i: number, lean: number): Point => { const a = i / sides * Math.PI * 2, c = Math.cos(a) * Math.cos(lean), s = Math.sin(lean); return [rx * c + n[0] * s, Math.sin(a) * Math.cos(lean), rz * c + n[2] * s]; };
    for (let i = 0; i < sides; i++) {
      const j = i + 1;
      this.shape.face([ring(i, radius, o0), ring(j, radius, o0), ring(j, radius, o1 - r), ring(i, radius, o1 - r)], look, undefined, undefined, [way(i, 0), way(j, 0), way(j, 0.3), way(i, 0.3)]);
      this.shape.face([ring(i, radius, o1 - r), ring(j, radius, o1 - r), ring(j, radius - r, o1), ring(i, radius - r, o1)], look, undefined, undefined, [way(i, 0.3), way(j, 0.3), way(j, 1.3), way(i, 1.3)]);
      this.shape.face([ring(i, radius - r, o1), ring(j, radius - r, o1), this.at(u, v, o1), this.at(u, v, o1)], look, undefined, n);
    }
  }

  /** A wall with a sloping top, such as a gable: heights at the left, the middle and the right. */
  gable(v0: number, rise: number, look: Paint, u0 = 0, u1 = this.width) {
    const mid = (u0 + u1) / 2, [a, b, c] = [u0, u1, mid].map((u) => this.on(u, look));
    this.shape.face([this.at(u0, v0), this.at(u1, v0), this.at(mid, v0 + rise), this.at(mid, v0 + rise)], look, [[a, v0], [b, v0], [c, v0 + rise], [c, v0 + rise]], this.normal);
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
