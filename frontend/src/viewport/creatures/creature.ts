import * as THREE from "three";
import { ATTACKS, type Foe } from "../../engine/foes";
import { dyeOf, PLAIN } from "../magic/dye";
import type { Thud } from "../magic/earth";
import type { Body, Limb } from "./beast";
import { OPEN } from "./beast";
import { SHELL_COUNT, type Coat } from "./coat";
import { bend, ease, footfall, gait, placed, turnOf } from "./stride";

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const mix = THREE.MathUtils.lerp, clamp = THREE.MathUtils.clamp, around = (axis: THREE.Vector3, angle: number) => new THREE.Quaternion().setFromAxisAngle(axis, angle);
/** x bends down in front, y turns to its left, z leans to its right. */
const tilt = (x: number, y = 0, z = 0) => around(Y, y).multiply(around(X, x)).multiply(around(Z, z));

/** What a body is like, made once for all that are alike. */
export interface Model { body: Body; levels: THREE.BufferGeometry[] }

/** One creature on the screen. Every pose is worked out from what the fight says. */
export class Creature {
  readonly group = new THREE.Group();
  readonly bones: Record<string, THREE.Bone> = {};
  private rest: Record<string, THREE.Vector3>;
  private meshes: THREE.SkinnedMesh[];
  private furs: THREE.SkinnedMesh[] = [];
  private skeleton: THREE.Skeleton;
  private scale: number;
  private time = Math.random() * 30;
  private phase = Math.random();
  private pace = 0;
  private awake = 0;
  private dozes = 0;
  private lit = 1;
  private howls = Infinity;
  private lean = new THREE.Vector2();
  private leaning = new THREE.Vector2();
  /** Which way it fell, and what its tail still does by itself. */
  private falls = Math.random() < 0.5 ? 1 : -1;
  private wag = { at: 0, speed: 0, turn: 0 };
  private down = new Map<string, boolean>();
  private spread = 0;
  private beat = Math.random() * 6;
  private low = 0;
  private slope = 0;
  /** What came down in this frame. */
  thuds: Thud[] = [];

  constructor(private model: Model, private coat: Coat, readonly foe: Foe) {
    const { joints, tall } = model.body;
    this.rest = placed(model.body);
    this.scale = foe.tall / tall;
    for (const { name, parent } of joints) {
      const bone = this.bones[name] = new THREE.Bone();
      bone.name = name;
      bone.position.copy(this.rest[name]);
      if (parent) { bone.position.sub(this.rest[parent]); this.bones[parent].add(bone); } else this.group.add(bone);
    }
    this.skeleton = new THREE.Skeleton(joints.map(({ name }) => this.bones[name]), joints.map(({ at: [x, y, z] }) => new THREE.Matrix4().makeTranslation(-x, -y, -z)));
    const dress = (geometry: THREE.BufferGeometry, material: THREE.Material, casts: boolean) => {
      const mesh = new THREE.SkinnedMesh(geometry, material);
      mesh.bind(this.skeleton, new THREE.Matrix4());
      mesh.bindMode = THREE.DetachedBindMode;
      mesh.castShadow = casts;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      return mesh;
    };
    this.meshes = model.levels.map((geometry) => dress(geometry, coat.base, true));
    if (coat.shells) this.furs = model.levels.slice(0, 2).map((geometry) => {
      const layers = new THREE.InstancedBufferGeometry();
      layers.index = geometry.index;
      for (const [name, part] of Object.entries(geometry.attributes)) layers.setAttribute(name, part);
      layers.instanceCount = SHELL_COUNT;
      return dress(layers, coat.shells!, false);
    });
    this.group.scale.setScalar(this.scale);
  }

  get all(): THREE.Object3D[] { return [this.group, ...this.meshes, ...this.furs]; }

  /** The joint that is nearest to a place. */
  nearest(at: THREE.Vector3): THREE.Bone {
    let best = this.bones.chest, least = Infinity;
    const spot = new THREE.Vector3();
    for (const { name } of this.model.body.joints) {
      const away = spot.setFromMatrixPosition(this.bones[name].matrixWorld).distanceTo(at) - (name === "chest" || name === "hips" ? 0.25 : 0) * this.scale;
      if (away < least) { least = away; best = this.bones[name]; }
    }
    return best;
  }

  /** `ground` is the height of the land at a place. `eye` is where it's seen from. */
  update(delta: number, eye: THREE.Vector3, ground: (x: number, z: number) => number, coarser: number) {
    const { foe, group, coat: { look }, scale } = this, away = eye.distanceTo(group.position) / Math.max(0.4, scale), level = Math.min(this.meshes.length - 1, (away < 9 ? 0 : away < 30 ? 1 : 2) + coarser);
    this.meshes.forEach((mesh, i) => { mesh.visible = i === level; });
    // Hair thins out with the distance, and is gone where nobody could see it.
    this.furs.forEach((fur, i) => { fur.visible = i === level; });
    this.thuds = [];
    const cold = foe.frozen > 0 ? 1 : foe.chill * 0.72;
    look.frost.value += (cold - look.frost.value) * (1 - Math.exp(-delta * (cold > look.frost.value ? 7 : 1.6)));
    look.soot.value += (foe.charred - look.soot.value) * (1 - Math.exp(-delta * 6));
    look.time.value += delta;
    for (const [part, spell] of [[look.ice, foe.iced], [look.fire, foe.lit]] as const) { const { turn, full, bright } = spell ? dyeOf(spell) : PLAIN; part.value.set(turn, full, bright); }
    this.lit += ((foe.blind || foe.sleeps || foe.beaten ? 0.03 : 1) - this.lit) * (1 - Math.exp(-delta * 5));
    look.heat.value = this.lit;
    group.position.set(foe.x, foe.y, foe.z);
    group.rotation.set(0, foe.turn, 0);
    if (foe.beaten) return this.fall(delta, ground);
    // A hit bends it over like a spring that swings back.
    this.leaning.x += foe.shaken.x * 2.6; this.leaning.y += foe.shaken.z * 2.6;
    foe.shaken.x = foe.shaken.z = 0;
    const steps = Math.max(1, Math.ceil(delta / 0.016)), dt = delta / steps;
    for (let i = 0; i < steps; i++) {
      this.leaning.addScaledVector(this.lean, -150 * dt).multiplyScalar(Math.exp(-dt * 9));
      this.lean.addScaledVector(this.leaning, dt);
    }
    this.lean.clampLength(0, 0.42);
    // Frozen, it holds the pose it was caught in, and shakes before it breaks free.
    if (foe.frozen > 0) { this.bones.hips.rotation.z = foe.frozen < 0.7 ? Math.sin(this.time * 60 + foe.frozen * 90) * 0.012 * (1 - foe.frozen / 0.7) : 0; return group.updateMatrixWorld(true); }
    this.pose(delta, ground);
    if (foe.stunned > 0) {
      const hard = 0.05 * Math.min(1, foe.stunned * 2);
      for (const [i, name] of ["chest", "neck", "hips", "head"].entries()) { const bone = this.bones[name]; if (bone) { bone.rotation.z += Math.sin(look.time.value * (67 + i * 11)) * hard; bone.rotation.x += Math.sin(look.time.value * (53 + i * 17) + 1) * hard; } }
      group.updateMatrixWorld(true);
    }
  }

  private pose(delta: number, ground: (x: number, z: number) => number) {
    const { foe, bones, rest, scale, model: { body } } = this, { limbs, neck, tail, belly } = body, slow = 1 - foe.chill * 0.5, follow = (rate: number) => 1 - Math.exp(-delta * rate);
    this.time += delta * slow;
    this.pace += (foe.pace / scale - this.pace) * follow(9);
    if (foe.awake && !this.awake && foe.health === foe.full) this.howls = 0;
    this.awake += ((foe.awake ? 1 : 0) - this.awake) * follow(3);
    this.dozes += ((foe.sleeps > 0 ? 1 : 0) - this.dozes) * follow(foe.sleeps > 0 ? 1.6 : 7);
    this.howls += delta;
    const { time, dozes } = this, hangs = foe.lift > 0.1, goes = gait(this.pace, belly), { runs, trots, moves, cycle } = hangs ? { ...goes, moves: 0, runs: 0 } : goes, still = 1 - moves;
    const back = foe.reels > 0 && foe.push.x * Math.sin(foe.turn) + foe.push.z * Math.cos(foe.turn) < 0, reels = Math.min(1, foe.reels * 2.5) * (back ? -1 : 1);
    this.phase = (this.phase + (back ? 1 - delta * moves / cycle * 1.5 : delta * moves / cycle)) % 1;
    const round = this.phase * Math.PI * 2, breath = Math.sin(time * (1.5 + 2.2 * this.awake) * (1 - 0.5 * dozes));
    // What it does when it attacks: it draws back, throws itself forward, and comes back to its stance.
    const { how } = foe.attack, { lands, over } = ATTACKS[how], t = foe.doing === "strike" ? foe.since : -1, leaps = how === "charge" && t >= lands && !foe.spent;
    const draws = t < 0 ? 0 : ease(0, lands * 0.7, t) * (1 - ease(lands * 0.78, lands, t)), blow = t < 0 ? 0 : leaps ? 1 : ease(lands * 0.78, lands * 0.98, t) * (1 - ease(lands + 0.12, Math.min(over, lands + 0.75), t));
    const howl = ease(0.05, 0.35, this.howls) * (1 - ease(0.9, 1.4, this.howls)), spits = how === "cast" || how === "throw";
    const cos = Math.cos(foe.turn), sin = Math.sin(foe.turn), pushed = { ahead: this.lean.x * sin + this.lean.y * cos + 0.10 * reels, side: this.lean.x * cos - this.lean.y * sin };

    // The land under its front and its back feet.
    const from = limbs.filter(({ fore }) => !fore), fores = limbs.filter(({ fore }) => fore), z = (legs: Limb[]) => legs.reduce((sum, { foot }) => sum + rest[foot].z, 0) / Math.max(1, legs.length);
    const zf = z(fores), zb = z(from), rise = (pz: number) => (hangs ? 0 : clamp((ground(foe.x + sin * pz * scale, foe.z + cos * pz * scale) - foe.y) / scale, -0.5, 0.5)), front = rise(zf), rear = rise(zb);
    this.low += ((front + rear) / 2 - this.low) * follow(12);
    this.slope += (Math.atan2(front - rear, Math.max(0.2, zf - zb)) - this.slope) * follow(12);

    // The trunk: it goes up and down with its steps, bends like a bow when it runs, and lies down to sleep.
    const gallop = Math.sin(round + 0.6) * runs, trot = Math.cos(round * 2) * (1 - runs), bow = Math.sin(round + 1.9) * runs, crouch = draws * (spits ? 0.05 : 0.20) - howl * 0.02;
    const lies = ease(0, 1, dozes) * (belly * 0.80), hips = rest.hips.clone();
    hips.y += this.low - crouch * belly * 0.55 - lies - 0.022 * moves + trot * belly * mix(0.012, 0.035, trots) * moves + gallop * belly * 0.10 + breath * 0.003 - Math.abs(pushed.side) * 0.08 + blow * (leaps ? 0.10 : 0) * belly;
    hips.z += -draws * 0.07 + blow * (leaps ? 0.06 : spits ? 0.02 : 0.15) + pushed.ahead * 0.12;
    hips.x += Math.sin(round) * 0.014 * moves * (1 - runs);
    if (hangs) hips.y += body.wings ? -Math.sin(this.beat - 0.5) * 0.06 : Math.sin(time * 2.2) * 0.03;
    bones.hips.position.copy(hips);
    const pitch = -this.slope + gallop * 0.10 + crouch * 0.5 - blow * (leaps ? 0.16 : 0.05) - howl * 0.05;
    bones.hips.quaternion.copy(tilt(pitch + bow * 0.10, Math.cos(round) * 0.05 * moves * (1 - runs), Math.sin(round) * 0.04 * moves * (1 - runs) - pushed.side * 0.5));
    bones.waist.quaternion.copy(tilt(-bow * 0.16 - crouch * 0.25 + dozes * 0.02, Math.cos(round) * -0.05 * moves * (1 - runs) + dozes * 0.10 * this.falls, 0));
    bones.chest.quaternion.copy(tilt(-bow * 0.14 + crouch * 0.05 + pushed.ahead * 0.25 - draws * (spits ? 0.16 : 0) + breath * 0.006, Math.cos(round) * -0.07 * moves * (1 - runs), -pushed.side * 0.5 + Math.sin(round) * -0.03 * moves));
    bones.chest.scale.set(1 + breath * 0.012, 1 + breath * 0.008, 1);

    // The head stays level while the body rocks, looks around, and goes for whoever it bites.
    const looks = Math.sin(time * 0.43) * 0.5 * still * (1 - this.awake) + Math.sin(time * 0.17 + 2) * 0.2 * still, sniffs = Math.max(0, Math.sin(time * 0.21 + 1)) ** 6 * 0.5 * still * (1 - this.awake);
    const bends = 0.10 * this.awake * (1 - runs) + 0.22 * runs + 0.08 * trots + sniffs + 0.75 * dozes - howl * 0.55 + draws * (spits ? -0.45 : -0.20) + blow * (spits ? 0.28 : 0.10) + pushed.ahead * 0.6 - gallop * 0.10;
    neck.forEach((name, i) => {
      const share = 1 / neck.length, last = i === neck.length - 1;
      bones[name].quaternion.copy(tilt(last ? -bends * 0.55 - pitch * 0.7 + breath * 0.01 + Math.sin(round * 2 + 0.8) * 0.02 * moves + dozes * 0.18 : bends * share * 1.7, looks * (last ? 0.5 : 0.35) + pushed.side * 0.3 + dozes * 0.25 * this.falls, last ? looks * 0.25 : 0));
    });
    // The clay has its mouth open: shut is a turn back.
    const pants = this.awake * (0.10 + 0.05 * Math.sin(time * 9)) + runs * 0.28, gape = clamp(Math.max(pants, howl * 0.75, draws * 0.55, t >= 0 ? ease(lands * 0.55, lands * 0.80, t) * (1 - ease(lands * 0.98, lands + 0.10, t)) * 1.25 : 0, leaps ? 1.1 : 0, spits ? blow * 1.1 : 0) - dozes * 0.3, 0, 1.4);
    if (bones.jaw) bones.jaw.quaternion.copy(around(X, OPEN * (gape - 1)));

    // The tail follows the body like a whip.
    const swings = clamp(Math.atan2(Math.sin(foe.turn - this.wag.turn), Math.cos(foe.turn - this.wag.turn)) / Math.max(delta, 0.004), -5, 5);
    this.wag.turn = foe.turn;
    this.wag.speed += (-swings * 1.2 - this.wag.at * 40 - this.wag.speed * 7) * Math.min(delta, 0.04);
    this.wag.at = clamp(this.wag.at + this.wag.speed * Math.min(delta, 0.04), -0.5, 0.5);
    tail.forEach((name, i) => {
      const late = time * 1.7 - i * 0.55, side = (Math.sin(late) * 0.05 + Math.sin(round - i * 0.6) * 0.06 * moves) * (1 - dozes) + this.wag.at * (0.5 + i * 0.2) + dozes * 0.34 * this.falls;
      bones[name].quaternion.copy(tilt(0.02 * Math.sin(late * 0.8) + (i < 2 ? 0.16 * runs + 0.10 * trots + 0.14 * this.awake * still : 0.03 * runs) + Math.cos(round * (runs > 0.5 ? 1 : 2) - i * 0.7) * 0.05 * moves - pitch * (i ? 0 : 0.6) - dozes * (i ? 0.02 : 0.25), side, 0));
    });

    if (body.wings) this.flap(delta, hangs, Math.max(howl * 0.55, leaps ? 0.85 : 0, draws * 0.35), pushed.side);
    this.group.updateMatrixWorld(true);
    for (const limb of limbs) this.step(limb, { goes: hangs ? { ...goes, moves: 0 } : goes, ground, hangs, draws, blow, leaps, spits, howl, lies });
    this.group.updateMatrixWorld(true);
  }

  /** Its wings beat in the air, and lie folded along its back on the ground. */
  private flap(delta: number, hangs: boolean, opens: number, side: number) {
    const { bones, rest, foe } = this, slow = Math.sqrt(Math.max(0.3, this.scale)), want = hangs ? 1 : opens;
    this.spread += (want - this.spread) * (1 - Math.exp(-delta * (hangs ? 4 : 5)));
    this.beat += delta * (6.4 + 2.2 * Math.min(1, foe.pace / 6)) / slow * (hangs ? 1 : 0.4);
    const open = ease(0, 1, this.spread), beats = Math.sin(this.beat) * (hangs ? 1 : 0.15), late = Math.sin(this.beat - 0.75) * (hangs ? 1 : 0.1);
    for (const [hand, sign] of [["L", 1], ["R", -1]] as const) {
      const to = (from: string, until: THREE.Vector3, x: number, y: number, z: number) => new THREE.Quaternion().setFromUnitVectors(until.clone().sub(rest[from]).normalize(), new THREE.Vector3(x * sign, y, z).normalize()).slerp(new THREE.Quaternion(), open);
      const upper = to(`wing${hand}`, rest[`wingArm${hand}`], 0.30, 0.52, -0.62), lower = to(`wingArm${hand}`, rest[`wingHand${hand}`], 0.05, 0.10, 0.80);
      const swing = around(Z, sign * ((beats * 0.62 + 0.10) * open + side * 0.4)), tips = around(Z, sign * late * 0.30 * open);
      bones[`wing${hand}`].quaternion.copy(swing).multiply(upper);
      bones[`wingArm${hand}`].quaternion.copy(upper).invert().multiply(tips).multiply(lower);
      bones[`wingHand${hand}`].quaternion.copy(around(Z, sign * late * 0.22 * open));
      for (let i = 0; i < 4; i++) {
        const tip = this.model.body.tips?.[i];
        if (!tip) continue;
        const shut = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(tip[0] * sign, tip[1], tip[2]).sub(rest[`finger${i}${hand}`]).normalize(), new THREE.Vector3((0.03 + i * 0.01) * sign, -0.16 - i * 0.05, -0.95).normalize()).slerp(new THREE.Quaternion(), open);
        bones[`finger${i}${hand}`].quaternion.copy(lower).invert().multiply(shut).multiply(around(X, -late * 0.10 * open * (1 + i * 0.3)));
      }
    }
  }

  /** One leg: where its foot is, and how the bones above it bend to reach there. */
  private step(limb: Limb, { goes, ground, hangs, draws, blow, leaps, spits, lies }: { goes: ReturnType<typeof gait>; ground: (x: number, z: number) => number; hangs: boolean; draws: number; blow: number; leaps: boolean; spits: boolean; howl: number; lies: number }) {
    const { foe, bones, rest, scale, dozes } = this, { upper, lower, end, foot, side, fore } = limb, stands = rest[foot], at = stands.clone();
    const fall = footfall(this.phase + turnOf(limb, goes), goes, this.pace);
    let heel = fall.heel, { up } = fall;
    at.z += fall.ahead * goes.moves;
    // A paw strikes out with the bite, and both front legs reach ahead in a leap.
    if (fore && blow && !spits) { const claws = leaps ? 1 : side === this.falls ? 1 : 0.25; at.z += blow * claws * 0.24; up += blow * claws * (leaps ? 0.20 : 0.16); heel += blow * claws * 0.5; }
    if (!fore && leaps) at.z -= 0.16;
    if (fore) at.z += draws * (spits ? 0 : 0.06);
    at.x += Math.sign(stands.x) * (draws * 0.03 + dozes * 0.035);
    if (dozes) at.z += dozes * (fore ? 0.10 : 0.10);
    const wx = foe.x + (Math.cos(foe.turn) * at.x + Math.sin(foe.turn) * at.z) * scale, wz = foe.z + (-Math.sin(foe.turn) * at.x + Math.cos(foe.turn) * at.z) * scale;
    const land = hangs ? 0 : clamp((ground(wx, wz) - foe.y) / scale, -0.5, 0.5);
    if (hangs) { at.y = stands.y - 0.02 + Math.sin(this.time * 2.2 + side) * 0.02 + 0.16; at.z += fore ? -0.10 : -0.18; heel = 1.1; } else at.y = stands.y + land + up;
    if (fall.down && this.down.get(foot) === false && goes.moves > 0.4) this.thuds.push({ at: new THREE.Vector3(wx, foe.y + land * scale, wz), hard: clamp(0.02 + 0.045 * (scale - 0.6) + 0.05 * goes.runs, 0.02, 0.35) });
    this.down.set(foot, fall.down);
    if (fall.down) at.y += heel * 0.02;
    // From the foot back up to where the bending bones end.
    const shank = rest[foot].clone().sub(rest[end]), leans = heel * (fore ? 0.9 : 0.55) - lies * (fore ? 0 : 1.15) + lies * (fore ? 1.9 : 0), hold = around(X, leans);
    const goal = at.sub(shank.applyQuaternion(hold)), top = bones[upper], parent = top.parent as THREE.Bone;
    // The goal is in the creature's own frame, the leg hangs in its parent's.
    const into = this.group.matrixWorld.clone().premultiply(parent.matrixWorld.clone().invert());
    goal.applyMatrix4(into);
    const own = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(into));
    const [first, second] = bend([rest[upper], rest[lower], rest[end]], top.position, goal);
    top.quaternion.copy(first);
    bones[lower].quaternion.copy(first).invert().multiply(second);
    const held = own.multiply(hold);
    bones[end].quaternion.copy(second).invert().multiply(held);
    // The foot lies flat while it carries, and hangs while it swings.
    bones[foot].quaternion.copy(hold).invert().multiply(around(X, fall.down && !hangs ? heel * 0.35 - this.slope * 0.6 : heel * 0.9));
  }

  /** Its legs give way, it rolls onto its side, and in the end the ground takes it. */
  private fall(delta: number, ground: (x: number, z: number) => number) {
    const { foe, bones, group, scale, model: { body: { limbs, neck, tail, belly } }, rest } = this, t = foe.since, side = this.falls, follow = 1 - Math.exp(-delta * 7);
    const sags = ease(0, 0.45, t), rolls = Math.min(1, Math.max(0, t - 0.16) / 0.62) ** 2, settles = t > 0.78 ? Math.exp(-(t - 0.78) * 7) * Math.sin((t - 0.78) * 19) * 0.07 : 0, sinks = ease(4.8, 7, t);
    const height = rest.hips.y, over = (rolls * 1.50 + settles) * side, wide = belly * 0.36;
    if (t > 0.74 && !this.down.get("body")) { this.down.set("body", true); this.thuds.push({ at: new THREE.Vector3(foe.x, foe.y, foe.z), hard: clamp(0.25 * scale, 0.1, 0.6) }); }
    const turn = (bone: THREE.Bone | undefined, to: THREE.Quaternion) => bone?.quaternion.slerp(to, follow);
    bones.hips.position.lerp(new THREE.Vector3(side * 0.10 * rolls, mix(height - sags * belly * 0.40, wide, rolls), rest.hips.z), Math.min(1, follow * 2.2));
    turn(bones.hips, tilt(0.10 * (1 - rolls), 0.1 * side * rolls, -over));
    turn(bones.waist, tilt(0.05, 0.06 * side, -0.05 * side)); turn(bones.chest, tilt(0.10, 0.10 * side, 0.06 * side));
    neck.forEach((name, i) => turn(bones[name], tilt(i === neck.length - 1 ? 0.15 : 0.16, 0.10 * side, 0.12 * side)));
    turn(bones.jaw, around(X, -OPEN * 0.45));
    tail.forEach((name, i) => turn(bones[name], tilt(-0.05, 0.12 * side * (i % 2 ? 1 : 0.6), 0.04)));
    for (const { upper, lower, end, foot, side: own, fore } of limbs) {
      const under = own === side ? 1 : 0;
      turn(bones[upper], tilt(fore ? -0.35 - 0.25 * under : 0.25 - 0.3 * under, 0, own * (0.05 - 0.14 * (1 - under)) + side * 0.06));
      turn(bones[lower], tilt(fore ? 0.55 + 0.2 * under : 0.20, 0, 0)); turn(bones[end], tilt(fore ? 0.55 : -0.1, 0, 0)); turn(bones[foot], tilt(0.5, 0, 0));
    }
    const low = (ground(foe.x, foe.z) - foe.y) / scale;
    group.position.y = foe.y + (low - sinks * belly * 1.1) * scale;
    group.updateMatrixWorld(true);
  }

  dispose() {
    this.group.removeFromParent();
    for (const mesh of [...this.meshes, ...this.furs]) mesh.removeFromParent();
    this.coat.base.dispose();
    this.coat.shells?.dispose();
    this.skeleton.dispose();
  }
}
