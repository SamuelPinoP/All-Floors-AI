import * as THREE from "three";
import { bendLeg, hipDrop, step, stride } from "./gait";
import { ENDS } from "../people/hair";
import { goesAt, strokes, swimPose } from "./swimming";

export interface Motion {
  /** Metres per second over the ground. */
  speed: number;
  /** Metres above the ground, during a jump. */
  height: number;
  /** Radians the head turns to look at something, to its left and up. */
  glance?: number;
  nod?: number;
  /** What the person does while they stay where they are. */
  doing?: Doing;
  /** In a talk: whether it is their turn to speak. */
  speaking?: boolean;
  /** Metres from the ground to what they sit on. */
  seat?: number;
  /** Casting a spell: up to 1 the hands gather it, from 1 to 2 they throw it. */
  cast?: number;
  /** In deep water: how fast they go up, in metres per second, and how far their head is under it, from 0 to 1. */
  swim?: { climb: number; under: number };
}
export type Doing = "stand" | "talk" | "wave" | "sit";
export type V3 = [number, number, number];
/** A body's joints, in metres from between the feet with the person facing +z, and how tall it is. */
export interface Rig {
  joints: Record<string, V3>;
  /** Each joint and the one it hangs from, parents first. */
  bones: readonly { name: string; parent: string | null }[];
  height: number;
  /** Size of the head next to the one that was modelled. */
  head?: number;
}
/** Something worn or shown on a body, with weights for the rig's joints. */
export interface Worn { geometry: THREE.BufferGeometry; material: THREE.Material }

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1), DOWN = new THREE.Vector3(0, -1, 0);
const mix = THREE.MathUtils.lerp, ease = (from: number, to: number, value: number) => THREE.MathUtils.smoothstep(value, from, to);
/** Radians a second that an arm turns in the water at most. */
const ARM_SPEED = 9;
const around = (axis: THREE.Vector3, angle: number) => new THREE.Quaternion().setFromAxisAngle(axis, angle);
/** The height that every length and speed below was tuned for. */
export const MODEL = 1.785;
/** A number from -1 to 1 that wanders smoothly with time. */
const drift = (time: number, seed: number) => (Math.sin(time + seed * 7.1) + Math.sin(time * 1.73 + seed * 3.7) * 0.7 + Math.sin(time * 0.61 + seed * 11.3) * 0.6) / 2.3;
/** The same number from 0 to 1 for the same whole number. */
const chance = (step: number, seed: number) => { const value = Math.sin(step * 12.9898 + seed * 78.233) * 43758.5453; return value - Math.floor(value); };
const SIDES = [["L", 1], ["R", -1]] as const;

/** A limb of two bones. Its modelled pose isn't straight, so each bone first turns to hang straight down. */
interface Limb { upper: number; lower: number; first: THREE.Quaternion; second: THREE.Quaternion }

/** Someone who stands, walks, runs, jumps and looks around. Faces -z, like the rest of Play. */
export class Person {
  readonly group = new THREE.Group();
  readonly height: number;
  private bones: Record<string, THREE.Bone> = {};
  private body = new THREE.Group();
  private skeleton: THREE.Skeleton;
  private bound: THREE.Matrix4;
  private meshes: THREE.SkinnedMesh[] = [];
  private shaded = true;
  private scale: number;
  private limbs: Record<string, Limb> = {};
  private hips: THREE.Vector3;
  private hip: Record<string, THREE.Vector3> = {};
  private ankle: number;
  private speed = 0;
  private phase = 0;
  private time = Math.random() * 20;
  private air = 0;
  private crouch = 0;
  /** How hard the last landing was. The knees give in to it over a few pictures, not in one. */
  private landed = 0;
  private fall = 0;
  private lastHeight = 0;
  private slope = { left: 0, right: 0, tiltLeft: 0, tiltRight: 0 };
  private glance = 0;
  private nod = 0;
  /** How much of each thing they are doing shows, so that nothing starts or stops with a jump. */
  private acts = { talk: 0, wave: 0, sit: 0, speak: 0, cast: 0 };
  /** How much of them swims, and how many strokes they have made. */
  private water = 0;
  private strokes = 0;
  private climb = 0;
  private under = 0;
  private lying = 0;
  /** Where the arms of a swimmer are. They follow the stroke instead of being in it at once. */
  private readonly reach: Record<string, { upper: THREE.Quaternion; lower: THREE.Quaternion }> = {};
  /** How far the last spell got, kept while the arms sink again. */
  private thrown = 0;
  private met = false;
  /** How much the arms walk, run and fly. They need a moment to follow the legs, or a hand would jerk at the first step and at the last. */
  private arms = { walk: 0, run: 0, air: 0 };
  /** Every joint of the fingers, in a hand that rests and in one that is closed, and how closed they are now. */
  private readonly fingers: { bone: THREE.Bone; rest: THREE.Quaternion; closed: THREE.Quaternion }[] = [];
  private grip = 0;
  /** What makes this person move a little unlike the others. */
  private habit = Math.random();

  constructor({ joints, bones, height, head = 1 }: Rig) {
    this.height = height;
    this.scale = height / MODEL;
    const at = (name: string) => new THREE.Vector3(...joints[name]);
    for (const { name, parent } of bones) {
      const bone = this.bones[name] = new THREE.Bone();
      bone.name = name;
      bone.position.copy(at(name));
      if (parent) this.bones[parent].add(bone.translateX(-joints[parent][0]).translateY(-joints[parent][1]).translateZ(-joints[parent][2]));
    }
    this.body.add(this.bones.hips);
    this.body.rotation.y = Math.PI;
    this.body.updateMatrixWorld(true);
    this.skeleton = new THREE.Skeleton(bones.map(({ name }) => this.bones[name]));
    this.bound = this.body.matrixWorld.clone();
    this.group.add(this.body);
    this.bones.head.scale.setScalar(head);
    this.hips = at("hips").divideScalar(this.scale);
    this.ankle = joints.footL[1] / this.scale;
    const limb = (upper: string, middle: string, end: string): Limb => {
      const a = at(middle).sub(at(upper)), b = at(end).sub(at(middle)), first = new THREE.Quaternion().setFromUnitVectors(a.clone().normalize(), DOWN);
      return { upper: a.length() / this.scale, lower: b.length() / this.scale, first, second: new THREE.Quaternion().setFromUnitVectors(b.normalize(), DOWN) };
    };
    for (const [side] of SIDES) {
      this.limbs[`arm${side}`] = limb(`arm${side}`, `fore${side}`, `hand${side}`);
      this.limbs[`leg${side}`] = limb(`leg${side}`, `shin${side}`, `foot${side}`);
      this.hip[side] = at(`leg${side}`).sub(at("hips")).divideScalar(this.scale);
      this.curl(side, joints);
    }
  }

  /** Works out how each finger lies in a hand that rests, a little bent, and in one that is loosely closed, as a runner's is. */
  private curl(side: "L" | "R", joints: Rig["joints"]) {
    const at = (name: string) => new THREE.Vector3(...joints[`${name}${side}`]);
    if (!joints[`index1${side}`]) return;
    const along = at("middle3").sub(at("middle1")).normalize(), across = at("little1").sub(at("index1")).normalize();
    // Bending goes round the line across the knuckles, towards the palm.
    const axis = across.clone().multiplyScalar(side === "L" ? 1 : -1).addScaledVector(along, -across.dot(along) * (side === "L" ? 1 : -1)).normalize();
    // The body was modelled with its fingers apart. At rest they lie beside each other, and the thumb beside them.
    const palm = new THREE.Vector3().crossVectors(axis, along).normalize(), flat = (from: string, to: string) => at(to).sub(at(from)).projectOnPlane(palm).normalize();
    const beside = (from: THREE.Vector3, share: number) => new THREE.Quaternion().slerp(new THREE.Quaternion().setFromUnitVectors(from, along), share), bend = (angle: number) => around(axis, angle);
    const add = (name: string, rest: THREE.Quaternion, closed: THREE.Quaternion) => { const bone = this.bones[`${name}${side}`]; bone.quaternion.copy(rest); this.fingers.push({ bone, rest, closed }); };
    ["index", "middle", "ring", "little"].forEach((finger, i) => {
      const line = flat(`${finger}1`, `${finger}3`);
      // Fingers that close lean towards the middle one, or they would stand apart like a claw.
      const gather = (share: number) => around(palm, (side === "L" ? 1 : -1) * share * [-0.17, 0, 0.07, 0.13][i]);
      [0.24, 0.34, 0.22].forEach((angle, k) => {
        const rest = bend(angle * (0.8 + i * 0.22)), closed = bend([0.98, 1.38, 0.62][k] * (0.94 + i * 0.05));
        add(`${finger}${k + 1}`, k ? rest : rest.multiply(gather(0.5)).multiply(beside(line, 0.75)), k ? closed : closed.multiply(gather(1)).multiply(beside(line, 1)));
      });
    });
    // A thumb closes over the first two fingers.
    const over = along.clone().multiplyScalar(0.90).addScaledVector(palm, 0.28).addScaledVector(across, -0.40).normalize(), folds = new THREE.Vector3().crossVectors(along, across).normalize();
    add("thumb1", beside(flat("thumb1", "thumb3"), 0.62), new THREE.Quaternion().setFromUnitVectors(at("thumb3").sub(at("thumb1")).normalize(), over));
    add("thumb2", bend(0.14), around(folds, 0.32));
    add("thumb3", bend(0.16), around(folds, 0.60));
  }

  /** Closes both hands, from 0 for hands at rest to 1. */
  private close(share: number) {
    if (Math.abs(share - this.grip) < 0.0005) return;
    this.grip = share;
    for (const { bone, rest, closed } of this.fingers) bone.quaternion.slerpQuaternions(rest, closed, share);
  }

  /** Every joint, the hips first. */
  get joints(): readonly THREE.Bone[] { return this.skeleton.bones; }

  /** Put on another set of things to show, such as a simpler one for far away. Takes the old ones off without freeing them. Hair that isn't `soft` goes without its thin ends. */
  wear(things: readonly Worn[], soft = true) {
    for (const mesh of this.meshes) mesh.removeFromParent();
    // Hair is drawn twice: the thick of it, and then its thin ends over everything behind them.
    const all = things.flatMap((worn) => { const ends = soft && ENDS.get(worn.material); return ends ? [worn, { ...worn, material: ends }] : [worn]; });
    this.meshes = all.map(({ geometry, material }) => {
      const mesh = new THREE.SkinnedMesh(geometry, material);
      mesh.bind(this.skeleton, this.bound);
      mesh.castShadow = this.shaded && !material.transparent;
      mesh.receiveShadow = true;
      // The body moves out of the box it was modelled in.
      mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, this.height * 0.53, 0), this.height * 0.9);
      this.body.add(mesh);
      return mesh;
    });
  }

  set shadow(on: boolean) {
    if (on === this.shaded) return;
    this.shaded = on;
    for (const mesh of this.meshes) mesh.castShadow = on && !(mesh.material as THREE.Material).transparent;
  }

  /** How far through two steps they are, from 0 to 1. The left foot comes down at 0, the right one at 0.5. */
  get stepping(): number { return this.phase; }

  /** How far through a stroke they are, from 0 to 1: one hand goes in at 0, and the other at 0.5. */
  get stroke(): number { return this.strokes % 1; }

  /** `ground` gives the height of the ground under a point, in metres above the person's own feet. */
  animate(delta: number, motion: Motion, ground: (ahead: number, left: number) => number) {
    const dt = Math.min(delta, 0.1), follow = (rate: number) => 1 - Math.exp(-dt * rate);
    this.time += dt;
    // Everything below is in the size the body was modelled in.
    const { scale } = this, under = (ahead: number, left: number) => ground(ahead * scale, left * scale) / scale;
    motion = { ...motion, speed: motion.speed / scale, height: motion.height / scale };
    this.speed += (motion.speed - this.speed) * follow(9);
    if (this.speed < 0.02) this.speed = 0;
    const flying = motion.height > 0.02;
    const drop = (motion.height - this.lastHeight) / Math.max(dt, 0.001);
    if (!flying && this.air > 0.5) this.landed = Math.max(this.landed, Math.min(1, Math.abs(this.fall) / 5));
    this.fall = flying ? drop : 0;
    this.lastHeight = motion.height;
    this.air += ((flying ? 1 : 0) - this.air) * follow(flying ? 14 : 22);
    this.crouch += (this.landed - this.crouch) * follow(20);
    this.landed *= Math.exp(-dt * 8);
    this.glance += ((motion.glance ?? 0) - this.glance) * follow(4);
    this.nod += ((motion.nod ?? 0) - this.nod) * follow(4);
    const { acts, habit } = this, doing = motion.speed > 0.1 || flying ? "stand" : motion.doing ?? "stand";
    // Whoever has just come into view was doing it already.
    for (const act of ["talk", "wave", "sit"] as const) acts[act] += ((doing === act ? 1 : 0) - acts[act]) * (this.met ? follow(act === "sit" ? 3 : 5) : 1);
    const going = ease(0, 0.9, this.speed), jogging = ease(1.8, 3.8, this.speed), limber = this.met ? follow(7) : 1;
    this.arms.walk += (going - this.arms.walk) * limber;
    this.arms.run += (jogging - this.arms.run) * limber;
    this.arms.air += ((flying ? 1 : 0) - this.arms.air) * follow(flying ? 12 : 8);
    this.met = true;
    this.water += ((motion.swim ? 1 : 0) - this.water) * follow(motion.swim ? 6 : 8);
    if (motion.swim) {
      this.climb += (motion.swim.climb / scale - this.climb) * follow(4);
      this.under += (motion.swim.under - this.under) * follow(5);
      this.lying += (goesAt(this.speed, this.climb) - this.lying) * follow(3.5);
      this.strokes += dt * strokes(Math.hypot(this.speed, this.climb));
    } else if (this.water < 0.01) this.water = this.climb = this.under = this.lying = 0;
    acts.speak += ((doing === "talk" && motion.speaking ? 1 : 0) - acts.speak) * follow(4);
    acts.cast += ((motion.cast === undefined ? 0 : 1) - acts.cast) * follow(motion.cast === undefined ? 5 : 13);
    if (motion.cast !== undefined) this.thrown = motion.cast;
    this.phase = (this.phase + dt / stride(this.speed).cycle * (flying ? 0.25 : 1)) % 1;

    const { speed, phase, air, crouch, bones, time } = this, moving = ease(0, 0.9, speed), run = ease(2, 5, speed), sprint = ease(4.2, 7.5, speed), turn = Math.PI * 2;
    const swing = Math.cos(phase * turn), rest = 1 - moving, breath = Math.sin(time * 1.7);

    // Without a bench, somebody sits on the ground with their knees up.
    const { sit, talk, speak, wave } = acts, low = 1 - ease(0.12, 0.35, motion.seat ?? 0.45);

    // Feet first: where they go decides how low the hips sit.
    const feet = ([["L", 1, 0], ["R", -1, 0.5]] as const).map(([side, sign, offset]) => {
      const pace = step(speed, phase + offset), ahead = mix(mix(sign * (0.022 + habit * 0.03) + 0.004, 0.40 + low * 0.10 + sign * 0.03, sit), pace.forward + 0.01, moving), wide = sign * mix(mix(0.112 + habit * 0.025, 0.085, moving), 0.055, run);
      const rise = under(ahead, wide), tilt = Math.atan2(under(ahead + 0.09, wide) - under(ahead - 0.09, wide), 0.18);
      const key = side === "L" ? "left" : "right", tiltKey = side === "L" ? "tiltLeft" : "tiltRight";
      this.slope[key] += (THREE.MathUtils.clamp(rise, -0.42, 0.42) - this.slope[key]) * follow(16);
      this.slope[tiltKey] += (THREE.MathUtils.clamp(tilt, -0.6, 0.6) - this.slope[tiltKey]) * follow(14);
      return { side, sign, ahead, wide, up: pace.up * moving + this.slope[key] * (1 - air), pitch: pace.pitch * moving + this.slope[tiltKey] * (1 - air) };
    });
    const settle = Math.min(0, feet[0].up - step(speed, phase).up * moving, feet[1].up - step(speed, phase + 0.5).up * moving);
    // Someone who stands leans on one leg, and changes legs now and then.
    const shift = rest * (1 - sit) * THREE.MathUtils.clamp(drift(time * 0.32, habit) * 2, -1, 1) * 0.026;
    const hips = new THREE.Vector3(shift + moving * (1 - run) * Math.sin(phase * turn) * 0.018, this.hips.y - mix(0.006 + breath * 0.002, hipDrop(speed, phase), moving) + settle * (1 - air) - crouch * 0.17 - air * 0.02, this.hips.z - 0.01 * run);
    if (sit) hips.lerp(new THREE.Vector3(0, (motion.seat ?? 0.45) / scale + 0.085, -0.02), sit);
    const twist = -swing * moving * mix(0.10, 0.17, run), sway = moving * Math.sin(phase * turn) * mix(0.05, 0.035, run) - shift * 1.6;
    const gather = ease(0, 0.6, this.thrown), push = ease(1, 1.10, this.thrown), jolt = acts.cast * push * Math.sin(time * 24) * 0.05 * (1 - ease(1.6, 2, this.thrown));
    const lean = acts.cast * (push * 0.20 - gather * (1 - push) * 0.10) + moving * mix(0.035, 0.115, run) + ease(4.5, 7.5, speed) * 0.10 + crouch * 0.30 + air * 0.10 + speak * drift(time * 0.9, habit) * 0.03;
    const { water } = this, swims = water ? swimPose(speed, this.climb, this.under, this.strokes, time, this.lying) : null;
    if (swims) hips.lerp(new THREE.Vector3(0, this.hips.y + swims.rise, 0), water);
    bones.hips.position.copy(hips).multiplyScalar(scale);
    bones.hips.quaternion.copy(around(Y, twist)).multiply(around(Z, sway)).multiply(around(X, lean * 0.35 - sit * 0.16));
    bones.spine.quaternion.copy(around(X, lean * 0.4 + breath * 0.004 + sit * 0.14)).multiply(around(Z, -sway * 0.8)).multiply(around(Y, -twist * 1.0));
    bones.chest.quaternion.copy(around(X, lean * 0.35 - breath * 0.010 * rest)).multiply(around(Y, -twist * 1.1 + acts.cast * (push * 0.34 - gather * (1 - push) * 0.36))).multiply(around(Z, -sway * 0.3));
    // Heads wander while nobody is looked at, and speakers nod along with their words.
    const busy = Math.max(talk, Math.min(1, Math.abs(this.glance) * 4)), idle = rest * (1 - busy * 0.8);
    const look = this.glance + idle * drift(time * 0.42, habit + 1) * 0.42, down = -this.nod + rest * drift(time * 0.37, habit + 2) * 0.05 + speak * drift(time * 3.4, habit) * 0.07;
    const tilt = (rest * 0.05 + talk * 0.06) * drift(time * 0.55, habit + 3);
    bones.neck.quaternion.copy(around(X, -lean * 0.45 + down * 0.4)).multiply(around(Y, look * 0.4 + twist * 0.5)).multiply(around(Z, tilt * 0.4));
    bones.head.quaternion.copy(around(X, -lean * 0.45 + breath * 0.006 * rest + down * 0.6)).multiply(around(Y, look * 0.6 + twist * 0.5)).multiply(around(Z, tilt * 0.6));
    if (swims) {
      const { tilt: lies, roll, look: up, breath: air } = swims;
      bones.hips.quaternion.slerp(around(X, lies).multiply(around(Y, roll)), water);
      bones.spine.quaternion.slerp(around(X, -up * 0.10).multiply(around(Y, -roll * 0.12)), water);
      bones.chest.quaternion.slerp(around(X, -up * 0.16).multiply(around(Y, roll * 0.30)), water);
      bones.neck.quaternion.slerp(around(X, -up * 0.45).multiply(around(Y, -roll * 0.5 + air * 0.5)), water);
      bones.head.quaternion.slerp(around(X, -up * 0.40).multiply(around(Y, -roll * 0.4 + air * 0.5)), water);
    }
    this.face(speak);

    // A runner's hands are loosely closed, and give a little at the wrist. Water, spells and words open them.
    const runs = this.arms.run * (1 - water) * (1 - acts.cast), loose = runs * (1 - this.arms.air) * 0.10;
    this.close(runs * mix(1, 0.55, this.arms.air));

    const undo = bones.hips.quaternion.clone().invert(), to = new THREE.Vector3();
    for (const { side, sign, ahead, wide, up, pitch } of feet) {
      const leg = this.limbs[`leg${side}`], front = sign > 0;
      to.set(wide, this.ankle + up, ahead).sub(hips).applyQuaternion(undo).sub(this.hip[side]);
      const bent = bendLeg(leg, to.z, to.x, -to.y);
      // In the air the legs tuck, one ahead of the other.
      let thigh = mix(bent.thigh, front ? 0.95 : 0.12, air), knee = mix(bent.knee, front ? 1.35 : 0.95, air), spread = mix(bent.spread, sign * 0.06, air);
      const kick = swims?.legs[front ? 0 : 1];
      if (kick) { thigh = mix(thigh, kick.thigh, water); knee = mix(knee, kick.knee, water); spread = mix(spread, kick.spread, water); }
      const swung = around(Z, spread).multiply(around(X, -thigh));
      bones[`leg${side}`].quaternion.copy(swung).multiply(leg.first);
      bones[`shin${side}`].quaternion.copy(leg.first).invert().multiply(around(X, knee)).multiply(leg.second);
      const heel = around(X, thigh - knee - mix(pitch, -0.45, air) - lean * 0.35).multiply(around(Z, -spread * 0.8)).multiply(around(Y, sign * 0.10 * rest));
      if (kick) heel.slerp(around(X, kick.toes), water);
      bones[`foot${side}`].quaternion.copy(leg.second).invert().multiply(heel);

      // Arms swing against the legs. A runner's elbows stay bent and close to the body, the hands go from the hip to the chest without
      // crossing in front of it, and an elbow goes further behind the body than ahead of it.
      const { walk, run: jogs, air: aloft } = this.arms, still = 1 - walk, arm = this.limbs[`arm${side}`], beat = -(front ? swing : -swing), follows = (front ? -1 : 1) * Math.cos((phase - 0.045) * turn);
      const reach = walk * (beat * mix(0.42, mix(0.52, 0.80, sprint), jogs) - jogs * mix(0.20, 0.16, sprint));
      let out = mix(mix(0.095 + habit * 0.04, 0.10, walk) + jogs * 0.07 + breath * 0.006 * still, front ? 0.85 : 0.95, aloft), inward = walk * mix(0.12, 0.19 + follows * 0.10, jogs) * (1 - aloft) + still * 0.10;
      let bend = mix(mix(0.20 + habit * 0.12, mix(0.32 + beat * 0.28, 1.70 + follows * 0.32, jogs), walk), 0.7, aloft), forward = mix(reach, front ? 0.25 : 0.55, aloft) + still * 0.03, turned = 0;
      // Some people hold their hands together in front of them.
      const folded = rest * (1 - Math.max(sit, wave)) * (habit > 0.72 ? 1 : 0) * ease(-0.2, 0.3, drift(time * 0.16, habit + 4)) * (1 - speak);
      if (folded) { forward = mix(forward, 0.22, folded); bend = mix(bend, 0.92, folded); inward = mix(inward, 0.92, folded); }
      if (sit) { forward = mix(forward, mix(0.42, 0.95, low), sit); bend = mix(bend, mix(0.72, 0.55, low), sit); inward = mix(inward, 0.22, sit); out = mix(out, 0.10, sit); }
      // Hands say as much as words: one or both come up, open and move with what is said.
      const gesture = speak * ease(-0.5, 0.5, drift(time * 0.8, habit + sign * 1.7));
      if (gesture) {
        forward = mix(forward, 0.38 + drift(time * 2.1, sign) * 0.14, gesture);
        bend = mix(bend, 1.35 + drift(time * 2.6, sign + 2) * 0.30, gesture);
        inward = mix(inward, 0.18 + drift(time * 1.9, sign + 4) * 0.32, gesture);
        turned = gesture * (0.7 + drift(time * 1.4, sign + 6) * 0.4);
      }
      // A spell: one hand rises and gathers it while the other steadies, then the arm throws.
      if (acts.cast) {
        const { cast } = acts;
        forward = mix(forward, front ? 0.55 + gather * 0.40 - push * 0.55 : mix(0.95 + gather * 1.55, 1.50 + jolt, push), cast);
        bend = mix(bend, front ? 0.95 - gather * 0.25 : mix(1.15 - gather * 0.75, 0.08, push), cast);
        out = mix(out, front ? 0.40 + gather * 0.18 : mix(0.28, 0.05, push), cast);
        inward = mix(inward, 0.10, cast);
        turned = mix(turned, front ? 1.1 : 0.5, cast);
      }
      // The shoulder sinks as the arm comes down from the pose it was modelled in, and lifts with it in the air.
      const waves = front ? 0 : wave, drop = around(Z, -sign * mix(mix(0.24, -0.06, aloft), -0.18, waves));
      const upper = around(X, -forward).multiply(around(Z, sign * out)), lower = around(Y, -sign * inward).multiply(around(X, -bend)).multiply(around(Z, -sign * out * 0.5)).multiply(around(Y, sign * turned));
      if (waves) {
        const raised = around(X, -0.30).multiply(around(Z, sign * 1.45)), open = around(Z, sign * (2.72 + Math.sin(time * 9.5) * 0.30)).multiply(around(X, 0.12)).multiply(around(Y, sign * Math.PI / 2));
        lower.slerp(raised.clone().invert().multiply(open), waves);
        upper.slerp(raised, waves);
      }
      if (swims) {
        const aim = motion.swim ? swims.arms[front ? 0 : 1] : { upper, lower }, arms = this.reach[side] ??= { upper: upper.clone(), lower: lower.clone() };
        arms.upper.rotateTowards(aim.upper, dt * ARM_SPEED);
        arms.lower.rotateTowards(aim.lower, dt * ARM_SPEED);
        // A shoulder goes up with its arm.
        drop.slerp(around(Z, sign * 0.10), water * (1 - acts.cast));
        upper.copy(arms.upper.clone().slerp(upper, acts.cast));
        lower.copy(arms.lower.clone().slerp(lower, acts.cast));
      } else delete this.reach[side];
      bones[`collar${side}`].quaternion.copy(drop);
      bones[`arm${side}`].quaternion.copy(drop.invert()).multiply(upper).multiply(arm.first);
      bones[`fore${side}`].quaternion.copy(arm.first).invert().multiply(lower).multiply(arm.second);
      bones[`hand${side}`].quaternion.copy(arm.second).invert().multiply(around(X, 0.06 - gesture * 0.25 + sit * 0.25 + loose * follows)).multiply(around(Z, sign * waves * Math.sin(time * 9.5 - 0.6) * 0.16)).multiply(arm.second);
    }
  }

  /** Whether the eyes are closed just now, which spoils a picture. */
  blinks = false;

  /** Blinks, eyes that jump from one thing to the next, and a mouth that speaks. */
  private face(speak: number) {
    const { bones, time, habit } = this;
    if (!bones.lidL) return;
    const beat = Math.floor(time / 3.1 + habit * 5), into = (time / 3.1 + habit * 5 - beat) * 3.1 - chance(beat, habit) * 2.4, shut = into > 0 && into < 0.22 ? Math.sin((into / 0.22) * Math.PI) : 0;
    this.blinks = shut > 0;
    const glance = Math.floor(time * 0.9 + habit * 9), side = (chance(glance, habit) - 0.5) * 0.22, up = (chance(glance, habit + 1) - 0.5) * 0.10;
    for (const [name] of SIDES) {
      bones[`lid${name}`].quaternion.setFromAxisAngle(X, 0.07 - up * 0.6 + shut * 0.48);
      bones[`under${name}`].quaternion.setFromAxisAngle(X, -0.03 - shut * 0.12);
      bones[`eye${name}`].quaternion.copy(around(Y, side)).multiply(around(X, -up));
    }
    bones.jaw.quaternion.setFromAxisAngle(X, speak * Math.max(0, 0.05 + drift(time * 11, habit) * 0.11));
  }

  dispose() {
    this.group.removeFromParent();
    this.skeleton.dispose();
  }
}
