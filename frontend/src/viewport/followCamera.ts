import * as THREE from "three";
import type { SceneObject } from "../types";
import { hollowOf, insideOf, type Block } from "./buildings/rooms";

interface Wall { x: number; y: number; z: number; cos: number; sin: number; half: THREE.Vector3 }

/** A box that belongs to an object, a little larger than it is, so the camera never touches it. */
function wallAt({ position: [x, y, z], rotation_y }: SceneObject, { x0, y0, z0, x1, y1, z1 }: Block): Wall {
  const cos = Math.cos(rotation_y), sin = Math.sin(rotation_y), ax = (x0 + x1) / 2, az = (z0 + z1) / 2;
  return { x: x + cos * ax + sin * az, y: y + (y0 + y1) / 2, z: z - sin * ax + cos * az, cos, sin, half: new THREE.Vector3(x1 - x0, y1 - y0, z1 - z0).multiplyScalar(0.5).addScalar(0.18) };
}

const FIELD = 58;
const EYES = 1.62;
/** With less space than this behind the player, the camera looks for a better place. */
const NARROW = 2.2;
/** A lamp close by fills the whole view, so the camera stays this far below them, in metres. */
const UNDER_LAMPS = 0.55;

/** The camera of Play: behind the player's shoulder, or in their eyes. Never in the ground or a wall. */
export class FollowCamera {
  /** Everything the camera could be in. `rooms` go up to where their lamps hang. */
  private near: { object: SceneObject; reach: number; walls: Wall[] | null; rooms: Wall[] | null }[] = [];
  /** What of it is around the player now. */
  private here: typeof this.near = [];
  private doors: Wall[] = [];
  private distance = 4.4;
  /** How far the view is over the right shoulder, and how much lower than asked, now. */
  private aside = 0;
  private tilt = 0;
  private height: number | null = null;
  private speed = 0;
  private bob = 0;
  /** How much the view is about an enemy: 0 not at all, 1 while a spell is cast. The player moves aside, and it comes closer. */
  focus = 0;
  private focused = 0;

  /** Trees don't count: you can look through leaves, and trunks are thin. */
  setWalls(objects: SceneObject[]) {
    this.near = objects.filter((object) => object.kind !== "tree" && object.size[1] > 1.2 && Math.max(object.size[0], object.size[2]) > 1)
      .map((object) => ({ object, reach: Math.hypot(object.size[0], object.size[2]) / 2 + 3, walls: null, rooms: null }));
    this.height = null;
  }

  /** What is around a spot. The walls and rooms of a building are worked out when somebody first comes near. */
  private around(x: number, z: number, far: number) {
    return this.near.filter(({ object: { position }, reach }) => Math.hypot(x - position[0], z - position[2]) < reach + far).map((one) => {
      if (one.walls) return one;
      const { object } = one, { size: [w, h, d] } = object, inside = hollowOf(object);
      // A building that can be walked into is its walls, what is over them, and tall furniture.
      one.walls = inside ? inside.blocks.filter(({ y0, y1, low }) => !low && (y1 - y0 > 1.2 || y0 > 1.5)).map((block) => wallAt(object, block)) : [wallAt(object, { x0: -w / 2, x1: w / 2, y0: 0, y1: h, z0: -d / 2, z1: d / 2 })];
      one.rooms = (insideOf(object)?.storeys ?? []).flatMap(({ floor, rooms }) => rooms.map(({ x0, z0, x1, z1, lamps }) =>
        wallAt(object, { x0, z0, x1, z1, y0: floor, y1: Math.min(...lamps.map(([, y]) => y)) - UNDER_LAMPS })));
      return one;
    });
  }

  /** The doors that are closed. The camera follows through an open one. */
  setDoors(doors: SceneObject[]) {
    this.doors = doors.map((door) => { const [w, h, d] = door.size; return wallAt(door, { x0: -w / 2, x1: w / 2, y0: 0, y1: h, z0: -d / 2, z1: d / 2 }); });
  }

  /** The player is somewhere else at once, so the camera doesn't glide there. */
  jump() { this.height = null; }

  /** Metres along a ray to the first wall, or `far`. */
  private clear(from: THREE.Vector3, way: THREE.Vector3, far: number): number {
    let nearest = far;
    for (const list of [this.doors, ...this.here.map(({ walls }) => walls!)]) for (const wall of list) {
      const dx = from.x - wall.x, dz = from.z - wall.z;
      if (Math.hypot(dx, dz) > wall.half.length() + far) continue;
      const at = [wall.cos * dx - wall.sin * dz, from.y - wall.y, wall.sin * dx + wall.cos * dz];
      const to = [wall.cos * way.x - wall.sin * way.z, way.y, wall.sin * way.x + wall.cos * way.z], half = wall.half.toArray();
      let enter = 0, leave = nearest;
      for (let axis = 0; axis < 3; axis++) {
        if (Math.abs(to[axis]) < 1e-6) { if (Math.abs(at[axis]) > half[axis]) leave = -1; continue; }
        const a = (-half[axis] - at[axis]) / to[axis], b = (half[axis] - at[axis]) / to[axis];
        enter = Math.max(enter, Math.min(a, b));
        leave = Math.min(leave, Math.max(a, b));
      }
      if (enter <= leave) nearest = enter;
    }
    return nearest;
  }

  update(camera: THREE.PerspectiveCamera, delta: number, body: THREE.Vector3, yaw: number, pitch: number, speed: number, firstPerson: boolean, ground: (x: number, z: number) => number, surface = ground,
    /** The water at a spot, and whether the player is under it. The camera stays on their side of its surface. */
    water: { at: (x: number, z: number) => number | null; under: boolean } | null = null) {
    const follow = (rate: number) => delta > 0 ? 1 - Math.exp(-delta * rate) : 1;
    // Small bumps in the ground don't shake the view, but it never lags far behind a fall.
    this.height = this.height === null ? body.y : THREE.MathUtils.clamp(this.height + (body.y - this.height) * follow(11), body.y - 0.5, body.y + 0.5);
    this.speed += (speed - this.speed) * follow(5);
    this.focused += (this.focus - this.focused) * follow(3.5);
    const field = FIELD + THREE.MathUtils.smoothstep(this.speed, 4.6, 7.5) * 6;
    if (Math.abs(camera.fov - field) > 0.01) {
      camera.fov = field;
      camera.updateProjectionMatrix();
    }
    const sin = Math.sin(yaw), cos = Math.cos(yaw), flat = Math.cos(pitch), back = new THREE.Vector3(sin * flat, Math.sin(pitch), cos * flat);
    if (firstPerson) {
      this.bob += delta * this.speed * 1.6;
      const step = Math.sin(this.bob * 2) * 0.018 * Math.min(1, this.speed / 3);
      camera.position.set(body.x - sin * 0.12, this.height + EYES + step, body.z - cos * 0.12);
      camera.lookAt(camera.position.x - back.x, camera.position.y - back.y, camera.position.z - back.z);
      return;
    }
    this.here = this.around(body.x, body.z, 6);
    const shoulder = new THREE.Vector3(body.x, this.height + 1.46, body.z), far = 4.4 - 0.9 * this.focused;
    // A little to the right, unless a wall is there, so the player doesn't hide what is ahead.
    const right = new THREE.Vector3(cos, 0, -sin);
    let aside = Math.max(0, this.clear(shoulder, right, 0.55 + 0.5 * this.focused) - 0.1), tilt = 0;
    const behind = (side: number, lean: number) => {
      const lower = pitch - lean;
      return this.clear(shoulder.clone().addScaledVector(right, side), new THREE.Vector3(sin * Math.cos(lower), Math.sin(lower), cos * Math.cos(lower)), far);
    };
    let best = behind(aside, 0);
    if (best < NARROW) {
      // Past an open door there is a wall right behind that shoulder, and none straight behind.
      const straight = behind(0, 0);
      if (straight > best + 0.4) { aside = 0; best = straight; }
      // On stairs the edge of the floor above is behind, and the steps lead down under it.
      for (const lean of [0.35, 0.7]) if (best < NARROW && behind(aside, lean) > best + 0.8) { tilt = lean; best = behind(aside, lean); }
    }
    this.aside = aside < this.aside ? aside : this.aside + (aside - this.aside) * follow(6);
    this.tilt += (tilt - this.tilt) * follow(9);
    shoulder.addScaledVector(right, this.aside);
    back.set(sin * Math.cos(pitch - this.tilt), Math.sin(pitch - this.tilt), cos * Math.cos(pitch - this.tilt));
    let room = this.clear(shoulder, back, far);
    for (let i = 1; i <= 8; i++) {
      const away = room * i / 8, x = shoulder.x + back.x * away, z = shoulder.z + back.z * away;
      if (shoulder.y + back.y * away < ground(x, z) + 0.32) { room = Math.max(0.6, room * (i - 1) / 8); break; }
    }
    // Come in at once, go back out gently.
    this.distance = room < this.distance ? room : this.distance + (room - this.distance) * follow(3.2);
    camera.position.copy(shoulder).addScaledVector(back, this.distance);
    camera.position.y = Math.max(camera.position.y, surface(camera.position.x, camera.position.z) + 0.3);
    for (const { x, y, z, cos: c, sin: s, half } of this.here.flatMap(({ rooms }) => rooms!)) {
      const dx = camera.position.x - x, dz = camera.position.z - z, over = camera.position.y - (y + half.y);
      if (over > 0 && shoulder.y > y - half.y && shoulder.y < y + half.y + 1 && Math.abs(c * dx - s * dz) < half.x && Math.abs(s * dx + c * dz) < half.z) camera.position.y = Math.max(shoulder.y - 0.1, y + half.y);
    }
    const level = water?.at(camera.position.x, camera.position.z) ?? null;
    if (level !== null) camera.position.y = water!.under ? Math.min(camera.position.y, Math.max(level - 0.22, ground(camera.position.x, camera.position.z) + 0.12)) : Math.max(camera.position.y, level + 0.25);
    camera.lookAt(shoulder);
  }
}
