import type * as Library from "@dimforge/rapier3d-deterministic-compat";
import type { SceneObject } from "../types";
import { walksAbout } from "../lib/people";
import { trunkOf } from "../lib/trees";
import type { GameWorld, Live, PlayerState } from "./gameWorld";
import type { BodyPart } from "./parts";
import type { Rapier } from "./rapier";
import { between, poseOf, type Pose } from "./tumble";

/** The land things fall on. */
export interface Ground {
  size: number;
  /** Corners along one side, and the height of each, row by row from the back. */
  resolution: number;
  heights: ArrayLike<number>;
  height(x: number, z: number): number;
  /** Streets lie a little above the land: the corners of their triangles, and which corners belong together. */
  streets?: { corners: Float32Array; triangles: Uint32Array } | null;
  /** What lies around that no object stands for, such as boulders and barrels: the middle of its foot, its size and how it's turned. */
  lying?: { foot: [number, number, number]; size: [number, number, number]; turn: number }[];
  /** The walls, floors and furniture of a building that can be walked into, or null for something that is solid all through. */
  hollow?(object: SceneObject): NonNullable<Ground["lying"]> | null;
  /** The surface of a lake or river there, or null. */
  water(x: number, z: number): number | null;
}

/** A knock this hard can be heard: metres a second gained or lost at once. */
const KNOCK = 1.1;
/** Knocks told about in one frame. A falling wall has many more, and nobody hears each of them. */
const MOST_KNOCKS = 3;

/** Time goes in steps of one size, so the same start gives the same result at any frame rate. */
export const TICK = 1 / 60;
/** A slow computer gets slower falling, not ever longer frames. */
const MOST_TICKS = 4;
/** What the player's body is: metres, kilograms and newtons. */
const TALL = 1.75, WIDE = 0.3, REACH = 0.52, HEAVY = 75, PUSH = 900;
/** What weighs more than this doesn't notice somebody running into it. */
const UNMOVED = 400;
const GRAVITY = 9.81;

interface Loose { me: Live; body: Library.RigidBody; weight: number; before: Pose; now: Pose; still: boolean; seen: number; pace: [number, number, number] }
interface Mover { me: Live; body: Library.RigidBody; from: Pose }

const upright = (turn: number) => ({ x: 0, y: Math.sin(turn / 2), z: 0, w: Math.cos(turn / 2) });
const soft = ({ kind, foliage }: SceneObject) => kind === "tree" && ["grass", "moss", "shrub"].includes(foliage?.species ?? "");

/** Everything with weight in a world that is being played. It moves the objects of the GameWorld, and draws nothing. */
export class Physics {
  private world: Library.World;
  private loose: Loose[] = [];
  private movers: Mover[] = [];
  private player: Library.RigidBody;
  private playerFrom: PlayerState | null = null;
  private left = 0;
  private leaning = new Set<Loose>();
  private knocks: { me: Live; force: number }[] = [];
  /** Told when something hits something, with how hard. */
  onKnock: ((me: Live, force: number) => void) | null = null;
  /** Whether anything is still falling or rolling. */
  busy = false;

  constructor(private library: Rapier, private game: GameWorld, objects: SceneObject[], private ground: Ground) {
    this.world = new library.World({ x: 0, y: -GRAVITY, z: 0 });
    this.world.timestep = TICK;
    this.land();
    const boxes = [...ground.lying ?? []];
    for (const object of objects) {
      const me = game.live.get(object.id), part = object.parts?.body;
      if (me && part) this.add(me, part);
      else if (object.parts?.item || soft(object) || walksAbout(object)) continue;
      else if (me) this.carry(me);
      else if (ground.hollow?.(object)) boxes.push(...ground.hollow(object)!);
      else this.world.createCollider(this.shape(object).setTranslation(...poseOf(object).middle).setRotation(upright(object.rotation_y)));
    }
    const { RigidBodyDesc, ColliderDesc } = library;
    for (const { foot: [x, y, z], size: [w, h, d], turn } of boxes) {
      this.world.createCollider(ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(x, y + h / 2, z).setRotation(upright(turn)));
    }
    this.player = this.world.createRigidBody(RigidBodyDesc.kinematicPositionBased().setTranslation(0, -1000, 0));
    this.world.createCollider(ColliderDesc.capsule(TALL / 2 - WIDE, WIDE).setFriction(0.4), this.player);
  }

  private land() {
    const { ColliderDesc, HeightFieldFlags, TriMeshFlags } = this.library, { size, resolution: n, heights, streets } = this.ground;
    if (streets?.triangles.length) this.world.createCollider(ColliderDesc.trimesh(streets.corners, streets.triangles, TriMeshFlags.FIX_INTERNAL_EDGES).setFriction(0.9));
    if (n < 2 || heights.length !== n * n) return;
    // The library goes along the columns first. It cuts each square into the same two triangles as the ground that is drawn.
    const columns = new Float32Array(n * n);
    for (let row = 0; row < n; row++) for (let column = 0; column < n; column++) columns[column * n + row] = heights[row * n + column];
    this.world.createCollider(ColliderDesc.heightfield(n - 1, n - 1, columns, { x: size, y: 1, z: size }, HeightFieldFlags.FIX_INTERNAL_EDGES).setFriction(0.9));
    // Nothing rolls off the edge of the world.
    for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      this.world.createCollider(ColliderDesc.cuboid(x ? 1 : size, 500, z ? 1 : size).setTranslation(x * (size / 2 + 0.5), 0, z * (size / 2 + 0.5)));
    }
  }

  private shape(object: SceneObject, round?: BodyPart["shape"]): Library.ColliderDesc {
    const { ColliderDesc } = this.library, [w, h, d] = object.size;
    if (round === "ball") return ColliderDesc.ball(Math.min(w, h, d) / 2);
    if (round === "barrel") return ColliderDesc.cylinder(h / 2, Math.min(w, d) / 2);
    // A tree is its trunk: the same one the player walks into.
    if (object.kind === "tree") return ColliderDesc.cylinder(h / 2, trunkOf(object));
    return ColliderDesc.cuboid(w / 2, h / 2, d / 2);
  }

  private add(me: Live, part: BodyPart) {
    const { RigidBodyDesc, CoefficientCombineRule } = this.library, pose = me.fallen ?? poseOf(me.home), weight = Math.max(0.05, part.weight ?? 20), round = part.shape === "ball" || part.shape === "barrel";
    const [x, y, z, w] = pose.turned, body = this.world.createRigidBody(RigidBodyDesc.dynamic().setTranslation(...pose.middle).setRotation({ x, y, z, w })
      // Air and soft ground slow a ball down in the end.
      .setLinearDamping(0.05).setAngularDamping(round ? 0.6 : 0.2).setCcdEnabled(Math.min(...me.home.size) < 0.4));
    this.world.createCollider(this.shape(me.home, part.shape).setMass(weight).setFriction(0.65).setRestitution(Math.min(0.95, part.bounce ?? 0.05))
      .setRestitutionCombineRule(CoefficientCombineRule.Max), body);
    this.loose.push({ me, body, weight, before: pose, now: pose, still: false, seen: me.changes, pace: [0, 0, 0] });
  }

  /** A door or lift goes where its own part says, and takes along what lies on it. A rule can also make a thing go away. */
  private carry(me: Live) {
    const from = poseOf(me.object), body = this.world.createRigidBody(this.library.RigidBodyDesc.kinematicPositionBased().setTranslation(...from.middle).setRotation(upright(me.object.rotation_y)));
    this.world.createCollider(this.shape(me.home).setFriction(0.9), body);
    this.movers.push({ me, body, from });
  }

  /** One frame, after the world's own parts have moved. */
  update(delta: number, player: PlayerState) {
    for (const item of this.loose) this.sync(item);
    for (const { me, body } of this.movers) if (body.isEnabled() !== me.shown) {
      body.setEnabled(me.shown);
      // What lay on it has to notice.
      for (const item of this.loose) item.body.wakeUp();
    }
    this.left = Math.min(this.left + delta, MOST_TICKS * TICK);
    const ticks = Math.floor(this.left / TICK + 1e-6), start = this.playerFrom ?? player;
    // Somebody who was sent elsewhere didn't sweep everything on the way there.
    const jumped = Math.hypot(player.x - start.x, player.y - start.y, player.z - start.z) > 3;
    for (let i = 1; i <= ticks; i++) {
      const share = jumped ? 1 : i / ticks, x = start.x + (player.x - start.x) * share, y = start.y + (player.y - start.y) * share, z = start.z + (player.z - start.z) * share;
      const at = { x, y: y + TALL / 2 + 0.04, z };
      if (jumped || !this.playerFrom) this.player.setTranslation(at, true);
      this.player.setNextKinematicTranslation(at);
      for (const { me, body, from } of this.movers) {
        const { middle: [mx, my, mz], turned: [qx, qy, qz, qw] } = between(from, poseOf(me.object), share);
        body.setNextKinematicTranslation({ x: mx, y: my, z: mz });
        body.setNextKinematicRotation({ x: qx, y: qy, z: qz, w: qw });
      }
      this.push(player);
      this.float();
      this.world.step();
      for (const item of this.loose) this.read(item);
    }
    if (ticks) {
      this.left = Math.max(0, this.left - ticks * TICK);
      this.playerFrom = { ...player };
      for (const mover of this.movers) mover.from = poseOf(mover.me.object);
    }
    if (this.knocks.length) {
      for (const { me, force } of this.knocks.sort((a, b) => b.force - a.force).slice(0, MOST_KNOCKS)) this.onKnock?.(me, force);
      this.knocks = [];
    }
    const share = this.left / TICK;
    this.busy = false;
    for (const item of this.loose) {
      if (item.still) continue;
      this.busy = true;
      item.still = item.body.isSleeping();
      item.me.tumble(item.still ? item.now : between(item.before, item.now, share));
      item.seen = item.me.changes;
    }
  }

  /** What a rule or a saved game changed since the last frame. */
  private sync(item: Loose) {
    const { me, body } = item;
    if (item.seen === me.changes) return;
    item.seen = me.changes;
    if (body.isEnabled() !== me.shown) body.setEnabled(me.shown);
    if (me.fallen && me.fallen !== item.now) this.put(item, me.fallen);
  }

  private put(item: Loose, pose: Pose) {
    const [x, y, z, w] = pose.turned, [mx, my, mz] = pose.middle, none = { x: 0, y: 0, z: 0 };
    item.body.setTranslation({ x: mx, y: my, z: mz }, true);
    item.body.setRotation({ x, y, z, w }, true);
    item.body.setLinvel(none, true);
    item.body.setAngvel(none, true);
    item.before = item.now = pose;
    item.pace = [0, 0, 0];
    item.still = false;
  }

  private read(item: Loose) {
    if (!item.body.isEnabled() || (item.still && item.body.isSleeping())) return;
    const { x, y, z } = item.body.translation(), q = item.body.rotation(), under = this.ground.height(x, z);
    const { x: vx, y: vy, z: vz } = item.body.linvel(), [wx, wy, wz] = item.pace, force = Math.hypot(vx - wx, vy - wy, vz - wz);
    item.pace = [vx, vy, vz];
    if (force > KNOCK) this.knocks.push({ me: item.me, force });
    item.before = item.now;
    item.now = { middle: [x, y, z], turned: [q.x, q.y, q.z, q.w] };
    item.still = false;
    // Something squeezed through the ground comes back up.
    if (y < under - 0.2) this.put(item, { middle: [x, under + Math.max(...item.me.home.size) / 2, z], turned: item.now.turned });
  }

  /** The player leans on what is in the way, bumps into it when they come running, and weighs down what they stand on. */
  private push(player: PlayerState) {
    const wish = player.wish, speed = wish ? Math.hypot(wish.x, wish.z) : 0, leaning = new Set<Loose>();
    for (const item of this.loose) {
      const { me, body, weight } = item;
      if (!me.shown) continue;
      if (player.on === me.home.id) body.applyImpulseAtPoint({ x: 0, y: -HEAVY * GRAVITY * TICK, z: 0 }, { x: player.x, y: me.object.position[1] + me.object.size[1], z: player.z }, !body.isSleeping());
      if (!wish || speed < 0.1 || player.on === me.home.id) continue;
      const { position: [x, y, z], size: [w, h, d], rotation_y } = me.object, dx = player.x - x, dz = player.z - z;
      if (Math.hypot(dx, dz) > Math.hypot(w, d) / 2 + REACH || y > player.y + TALL || y + h < player.y + 0.05) continue;
      const cos = Math.cos(rotation_y), sin = Math.sin(rotation_y), px = cos * dx - sin * dz, pz = sin * dx + cos * dz;
      const nx = Math.max(-w / 2, Math.min(w / 2, px)), nz = Math.max(-d / 2, Math.min(d / 2, pz)), away = Math.hypot(px - nx, pz - nz);
      // The nearest spot on it, and the way there, turned back into the world.
      const tx = cos * (nx - px) + sin * (nz - pz), tz = -sin * (nx - px) + cos * (nz - pz), ux = wish.x / speed, uz = wish.z / speed;
      if (away > REACH || away > 0.001 && (tx * ux + tz * uz) / away < 0.35) continue;
      leaning.add(item);
      // A crate is pushed at its middle, so it slides. Hands reach no higher than the chest, so a tall thing tips over.
      const at = { x: player.x + tx, y: y + (h < 1.2 ? h / 2 : Math.max(0, Math.min(h, player.y + 1.1 - y))), z: player.z + tz };
      const going = body.linvel(), along = going.x * ux + going.z * uz, bump = !this.leaning.has(item) && weight < UNMOVED ? speed * HEAVY / (HEAVY + weight) * weight : 0;
      const most = weight * Math.max(0, speed - along), impulse = Math.min(most, Math.max(PUSH * TICK, bump - along * weight));
      if (impulse > 0) body.applyImpulseAtPoint({ x: ux * impulse, y: 0, z: uz * impulse }, at, true);
    }
    this.leaning = leaning;
  }

  /** What is lighter than water swims; the rest sinks slowly. */
  private float() {
    for (const { me, body, weight } of this.loose) {
      if (!me.shown || body.isSleeping()) continue;
      const { x, y, z } = body.translation(), level = this.ground.water(x, z), high = me.object.size[1];
      if (level === null || y - high / 2 > level) continue;
      const [w, h, d] = me.home.size, under = Math.min(1, (level - (y - high / 2)) / Math.max(0.05, high)), speed = body.linvel(), spin = body.angvel(), drag = Math.min(1, 2.2 * under * TICK);
      const lift = Math.min(w * h * d * 1000 * under, weight * 3) * GRAVITY * TICK;
      body.applyImpulse({ x: -speed.x * weight * drag, y: lift - speed.y * weight * drag, z: -speed.z * weight * drag }, true);
      body.setAngvel({ x: spin.x * (1 - drag), y: spin.y * (1 - drag), z: spin.z * (1 - drag) }, true);
    }
  }

  /** The height of the land under a spot as the library has it. For tests. */
  landAt(x: number, z: number): number | null {
    const hit = this.world.castRay(new this.library.Ray({ x, y: 1000, z }, { x: 0, y: -1, z: 0 }), 2000, true, this.library.QueryFilterFlags.ONLY_FIXED);
    return hit && 1000 - hit.timeOfImpact;
  }

  dispose() { this.world.free(); this.loose = []; this.movers = []; }
}
