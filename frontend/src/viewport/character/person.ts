import * as THREE from "three";
import { bendLeg, hipDrop, step, stride } from "./gait";

export interface Motion {
  /** Metres per second over the ground. */
  speed: number;
  /** Metres above the ground, during a jump. */
  height: number;
  /** Radians the head turns to look at something, to its left. */
  glance?: number;
}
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
const around = (axis: THREE.Vector3, angle: number) => new THREE.Quaternion().setFromAxisAngle(axis, angle);
/** The height that every length and speed below was tuned for. */
const MODEL = 1.785;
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
  private fall = 0;
  private lastHeight = 0;
  private slope = { left: 0, right: 0, tiltLeft: 0, tiltRight: 0 };
  private glance = 0;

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

  /** Lets the fingers hang a little bent, the way they do when a hand rests. */
  private curl(side: "L" | "R", joints: Rig["joints"]) {
    const at = (name: string) => new THREE.Vector3(...joints[`${name}${side}`]);
    if (!joints[`index1${side}`]) return;
    const along = at("middle3").sub(at("middle1")).normalize(), across = at("little1").sub(at("index1")).normalize();
    // Bending goes round the line across the knuckles, towards the palm.
    const axis = across.clone().multiplyScalar(side === "L" ? 1 : -1).addScaledVector(along, -across.dot(along) * (side === "L" ? 1 : -1)).normalize();
    ["index", "middle", "ring", "little"].forEach((finger, i) => [0.24, 0.34, 0.22].forEach((bend, k) => {
      this.bones[`${finger}${k + 1}${side}`].quaternion.setFromAxisAngle(axis, bend * (0.8 + i * 0.22));
    }));
    this.bones[`thumb2${side}`].quaternion.setFromAxisAngle(axis, 0.14);
    this.bones[`thumb3${side}`].quaternion.setFromAxisAngle(axis, 0.16);
  }

  /** Put on another set of things to show, such as a simpler one for far away. Takes the old ones off without freeing them. */
  wear(things: readonly Worn[]) {
    for (const mesh of this.meshes) mesh.removeFromParent();
    this.meshes = things.map(({ geometry, material }) => {
      const mesh = new THREE.SkinnedMesh(geometry, material);
      mesh.bind(this.skeleton, this.bound);
      mesh.castShadow = this.shaded;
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
    for (const mesh of this.meshes) mesh.castShadow = on;
  }

  /** Things made for this body as they would hang on it now, without its skeleton. */
  still(worn: readonly Worn[]): Worn[] {
    this.group.updateMatrixWorld(true);
    this.skeleton.update();
    const { bound } = this, back = new THREE.Matrix4(), point = new THREE.Vector3(), sum = new THREE.Matrix4(), turn = new THREE.Matrix3(), bones = this.skeleton.boneMatrices!;
    const local = this.group.matrixWorld.clone().invert();
    return worn.map(({ geometry, material }) => {
      const result = geometry.clone(), { position, normal, skinIndex, skinWeight } = result.attributes;
      for (let i = 0; i < position.count; i++) {
        sum.elements.fill(0);
        for (let k = 0; k < 4; k++) {
          const weight = skinWeight.getComponent(i, k);
          if (weight) for (let e = 0, from = skinIndex.getComponent(i, k) * 16; e < 16; e++) sum.elements[e] += bones[from + e] * weight;
        }
        sum.multiply(bound).premultiply(back.copy(local));
        point.fromBufferAttribute(position, i).applyMatrix4(sum);
        position.setXYZ(i, point.x, point.y, point.z);
        point.fromBufferAttribute(normal, i).applyMatrix3(turn.setFromMatrix4(sum)).normalize();
        normal.setXYZ(i, point.x, point.y, point.z);
      }
      result.deleteAttribute("skinIndex");
      result.deleteAttribute("skinWeight");
      return { geometry: result, material };
    });
  }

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
    if (!flying && this.air > 0.5) this.crouch = Math.min(1, Math.abs(this.fall) / 5);
    this.fall = flying ? drop : 0;
    this.lastHeight = motion.height;
    this.air += ((flying ? 1 : 0) - this.air) * follow(flying ? 14 : 22);
    this.crouch *= Math.exp(-dt * 7);
    this.glance += ((motion.glance ?? 0) - this.glance) * follow(4);
    this.phase = (this.phase + dt / stride(this.speed).cycle * (flying ? 0.25 : 1)) % 1;

    const { speed, phase, air, crouch, bones, time } = this, moving = ease(0, 0.9, speed), run = ease(2, 5, speed), turn = Math.PI * 2;
    const swing = Math.cos(phase * turn), rest = 1 - moving, breath = Math.sin(time * 1.7);

    // Feet first: where they go decides how low the hips sit.
    const feet = ([["L", 1, 0], ["R", -1, 0.5]] as const).map(([side, sign, offset]) => {
      const pace = step(speed, phase + offset), ahead = mix(sign * 0.022 + 0.004, pace.forward + 0.01, moving), wide = sign * mix(mix(0.118, 0.085, moving), 0.055, run);
      const rise = under(ahead, wide), tilt = Math.atan2(under(ahead + 0.09, wide) - under(ahead - 0.09, wide), 0.18);
      const key = side === "L" ? "left" : "right", tiltKey = side === "L" ? "tiltLeft" : "tiltRight";
      this.slope[key] += (THREE.MathUtils.clamp(rise, -0.42, 0.42) - this.slope[key]) * follow(16);
      this.slope[tiltKey] += (THREE.MathUtils.clamp(tilt, -0.6, 0.6) - this.slope[tiltKey]) * follow(14);
      return { side, sign, ahead, wide, up: pace.up * moving + this.slope[key] * (1 - air), pitch: pace.pitch * moving + this.slope[tiltKey] * (1 - air) };
    });
    const settle = Math.min(0, feet[0].up - step(speed, phase).up * moving, feet[1].up - step(speed, phase + 0.5).up * moving);
    const shift = rest * Math.sin(time * 0.45) * 0.014;
    const hips = new THREE.Vector3(shift + moving * (1 - run) * Math.sin(phase * turn) * 0.018, this.hips.y - mix(0.006 + breath * 0.002, hipDrop(speed, phase), moving) + settle * (1 - air) - crouch * 0.17 - air * 0.02, this.hips.z - 0.01 * run);
    const twist = -swing * moving * mix(0.10, 0.17, run), sway = moving * Math.sin(phase * turn) * mix(0.05, 0.035, run) - shift * 1.6;
    const lean = moving * mix(0.035, 0.115, run) + ease(4.5, 7.5, speed) * 0.10 + crouch * 0.30 + air * 0.10;
    bones.hips.position.copy(hips).multiplyScalar(scale);
    bones.hips.quaternion.copy(around(Y, twist)).multiply(around(Z, sway)).multiply(around(X, lean * 0.35));
    bones.spine.quaternion.copy(around(X, lean * 0.4 + breath * 0.004)).multiply(around(Z, -sway * 0.8)).multiply(around(Y, -twist * 1.0));
    bones.chest.quaternion.copy(around(X, lean * 0.35 - breath * 0.010 * rest)).multiply(around(Y, -twist * 1.1)).multiply(around(Z, -sway * 0.3));
    const look = this.glance + rest * (Math.sin(time * 0.31) * 0.22 + Math.sin(time * 0.83) * 0.06);
    bones.neck.quaternion.copy(around(X, -lean * 0.45)).multiply(around(Y, look * 0.4 + twist * 0.5));
    bones.head.quaternion.copy(around(X, -lean * 0.45 + breath * 0.006 * rest)).multiply(around(Y, look * 0.6 + twist * 0.5));

    const undo = bones.hips.quaternion.clone().invert(), to = new THREE.Vector3();
    for (const { side, sign, ahead, wide, up, pitch } of feet) {
      const leg = this.limbs[`leg${side}`], front = sign > 0;
      to.set(wide, this.ankle + up, ahead).sub(hips).applyQuaternion(undo).sub(this.hip[side]);
      const bent = bendLeg(leg, to.z, to.x, -to.y);
      // In the air the legs tuck, one ahead of the other.
      const thigh = mix(bent.thigh, front ? 0.95 : 0.12, air), knee = mix(bent.knee, front ? 1.35 : 0.95, air), spread = mix(bent.spread, sign * 0.06, air);
      const swung = around(Z, spread).multiply(around(X, -thigh));
      bones[`leg${side}`].quaternion.copy(swung).multiply(leg.first);
      bones[`shin${side}`].quaternion.copy(leg.first).invert().multiply(around(X, knee)).multiply(leg.second);
      const heel = around(X, thigh - knee - mix(pitch, -0.45, air) - lean * 0.35).multiply(around(Z, -spread * 0.8)).multiply(around(Y, sign * 0.10 * rest));
      bones[`foot${side}`].quaternion.copy(leg.second).invert().multiply(heel);

      // Arms swing against the legs, with bent elbows in a run.
      const arm = this.limbs[`arm${side}`], beat = -(front ? swing : -swing), reach = moving * beat * mix(0.42, 0.78, run) + moving * run * -0.10;
      const out = mix(mix(0.15, 0.13, moving) + run * 0.05 + breath * 0.006 * rest, front ? 0.85 : 0.95, air), inward = moving * mix(0.12, 0.42, run) * (1 - air);
      const bend = mix(mix(0.24, mix(0.32, 1.42, run) + beat * 0.28 * moving, moving), 0.7, air), forward = mix(reach, front ? 0.25 : 0.55, air) + rest * 0.03;
      // The shoulder sinks as the arm comes down from the pose it was modelled in, and lifts with it in the air.
      const drop = around(Z, -sign * mix(0.15, -0.10, air));
      bones[`collar${side}`].quaternion.copy(drop);
      bones[`arm${side}`].quaternion.copy(drop.invert()).multiply(around(X, -forward)).multiply(around(Z, sign * out)).multiply(arm.first);
      bones[`fore${side}`].quaternion.copy(arm.first).invert().multiply(around(Y, -sign * inward)).multiply(around(X, -bend)).multiply(around(Z, -sign * out * 0.5)).multiply(arm.second);
      bones[`hand${side}`].quaternion.copy(arm.second).invert().multiply(around(X, 0.06)).multiply(arm.second);
    }
  }

  dispose() {
    this.group.removeFromParent();
    this.skeleton.dispose();
  }
}
