import * as THREE from "three";
import { bendLeg, hipDrop, step, stride } from "./gait";
import type { Figure } from "./figure";
import { JOINT_NAMES, JOINTS, PARENTS, type JointName } from "./skeleton";

export interface Motion {
  /** Metres per second over the ground. */
  speed: number;
  /** Metres above the ground, during a jump. */
  height: number;
  /** Radians the head turns to look at something, to its left. */
  glance?: number;
}

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const mix = THREE.MathUtils.lerp, ease = (from: number, to: number, value: number) => THREE.MathUtils.smoothstep(value, from, to);
const around = (axis: THREE.Vector3, angle: number) => new THREE.Quaternion().setFromAxisAngle(axis, angle);
const apart = (a: JointName, b: JointName) => Math.hypot(...JOINTS[a].map((value, i) => value - JOINTS[b][i]));
const LEG = { upper: apart("legL", "shinL"), lower: apart("shinL", "footL") }, ANKLE = JOINTS.footL[1], HIP = JOINTS.hips[1];
/** How far arms are held from the body in the modelled pose, in radians. */
const ARM_OUT = Math.atan2(JOINTS.foreL[0] - JOINTS.armL[0], JOINTS.armL[1] - JOINTS.foreL[1]);

export function figureGeometry(figure: Figure): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  for (const [name, size] of [["position", 3], ["normal", 3], ["color", 3], ["stuff", 1], ["skinIndex", 4], ["skinWeight", 4]] as const) {
    geometry.setAttribute(name, new THREE.BufferAttribute(figure[name], size));
  }
  geometry.setIndex(new THREE.BufferAttribute(figure.index, 1));
  return geometry;
}

/** Skin, cloth, leather, hair and eyes in one material. */
export function figureMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = "attribute float stuff;\n varying float vStuff;\n varying vec3 vRest;\n" + shader.vertexShader
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n vStuff = stuff;\n vRest = position;");
    shader.fragmentShader = `
      varying float vStuff;
      varying vec3 vRest;
      float clothHash(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
      float clothNoise(vec3 p) {
        vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(clothHash(i), clothHash(i + vec3(1, 0, 0)), f.x), mix(clothHash(i + vec3(0, 1, 0)), clothHash(i + vec3(1, 1, 0)), f.x), f.y),
                   mix(mix(clothHash(i + vec3(0, 0, 1)), clothHash(i + vec3(1, 0, 1)), f.x), mix(clothHash(i + vec3(0, 1, 1)), clothHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
      }
      ` + shader.fragmentShader
      .replace("#include <color_fragment>", `#include <color_fragment>
        float isCloth = 1.0 - smoothstep(0.3, 0.7, abs(vStuff - 1.0)), isLeather = 1.0 - smoothstep(0.3, 0.7, abs(vStuff - 2.0)), isEye = smoothstep(3.6, 3.9, vStuff);
        float nearBy = 1.0 - smoothstep(0.0004, 0.0014, length(fwidth(vRest)));
        float weave = sin(vRest.x * 1500.0 + vRest.z * 900.0) * sin(vRest.y * 1500.0) * 0.5 * nearBy;
        float worn = clothNoise(vRest * 34.0) * 0.6 + clothNoise(vRest * 90.0) * 0.4;
        diffuseColor.rgb *= 1.0 + isCloth * (weave * 0.07 + (worn - 0.5) * 0.22) + isLeather * (worn - 0.5) * 0.5;`)
      .replace("#include <roughnessmap_fragment>", `
        float roughnessFactor = mix(0.56, 0.95, isCloth);
        roughnessFactor = mix(roughnessFactor, 0.50 + worn * 0.25, isLeather);
        roughnessFactor = mix(roughnessFactor, 0.12, isEye);`)
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
        // Light spreads a little under skin, so shadows on it stay warm.
        float isSkin = 1.0 - smoothstep(0.2, 0.6, vStuff);
        reflectedLight.indirectDiffuse *= mix(vec3(1.0), vec3(1.16, 0.98, 0.92), isSkin);
        // Cloth catches light at its edges.
        reflectedLight.indirectDiffuse *= 1.0 + isCloth * pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 3.0) * 0.8;`);
  };
  material.customProgramCacheKey = () => "figure";
  return material;
}

/** How someone's body differs from the modelled one. */
export interface Frame {
  /** Metres from the soles to the top of the head. */
  height: number;
  /** Size of the head next to a grown-up's. */
  head: number;
  /** Width of the shoulders next to the modelled ones. */
  shoulders: number;
}

const CHIN = 1.545, CROWN = 1.785;
export const AVERAGE: Frame = { height: CROWN, head: 1, shoulders: 1 };

/** Someone who stands, walks, runs, jumps and looks around. Faces -z, like the rest of Play. */
export class Person {
  readonly group = new THREE.Group();
  private bones = {} as Record<JointName, THREE.Bone>;
  private speed = 0;
  private phase = 0;
  private time = Math.random() * 20;
  private air = 0;
  private crouch = 0;
  private fall = 0;
  private lastHeight = 0;
  private slope = { left: 0, right: 0, tiltLeft: 0, tiltRight: 0 };
  private glance = 0;

  private body: THREE.SkinnedMesh;
  private scale: number;

  constructor(geometry: THREE.BufferGeometry, material: THREE.Material, frame = AVERAGE) {
    const list = JOINT_NAMES.map((name) => this.bones[name] = new THREE.Bone());
    for (const name of JOINT_NAMES) {
      const parent = PARENTS[name], from = parent ? JOINTS[parent] : [0, 0, 0];
      this.bones[name].position.set(JOINTS[name][0] - from[0], JOINTS[name][1] - from[1], JOINTS[name][2] - from[2]);
      if (parent) this.bones[parent].add(this.bones[name]);
    }
    const body = this.body = new THREE.SkinnedMesh(geometry, material);
    body.add(this.bones.hips);
    body.rotation.y = Math.PI;
    body.updateMatrixWorld(true);
    body.bind(new THREE.Skeleton(list));
    body.castShadow = body.receiveShadow = true;
    // The body moves out of the box it was modelled in.
    body.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.6);
    this.bones.head.scale.setScalar(frame.head);
    for (const [name, side] of [["armL", 1], ["armR", -1]] as const) this.bones[name].position.x = side * JOINTS.armL[0] * frame.shoulders;
    this.scale = frame.height / (CHIN + (CROWN - CHIN) * frame.head);
    this.group.scale.setScalar(this.scale);
    this.group.add(body);
  }

  /** Wear another model of the same person, such as a simpler one for far away. */
  wear(geometry: THREE.BufferGeometry) {
    this.body.geometry = geometry;
  }

  set shadow(on: boolean) {
    this.body.castShadow = on;
  }

  /** The body as it stands now, without its skeleton: positions, normals and colours. */
  still(): THREE.BufferGeometry {
    const { geometry, skeleton, bindMatrix, bindMatrixInverse } = this.body, count = geometry.attributes.position.count;
    this.group.updateMatrixWorld(true);
    skeleton.update();
    const position = new Float32Array(count * 3), normal = new Float32Array(count * 3), point = new THREE.Vector3(), bone = new THREE.Matrix4();
    const { skinIndex, skinWeight } = geometry.attributes, sum = new THREE.Matrix4(), turn = new THREE.Matrix3();
    const local = this.group.matrixWorld.clone().invert().multiply(this.body.matrixWorld);
    for (let i = 0; i < count; i++) {
      sum.elements.fill(0);
      for (let k = 0; k < 4; k++) {
        const weight = skinWeight.getComponent(i, k);
        if (!weight) continue;
        bone.fromArray(skeleton.boneMatrices!, skinIndex.getComponent(i, k) * 16);
        for (let e = 0; e < 16; e++) sum.elements[e] += bone.elements[e] * weight;
      }
      sum.multiply(bindMatrix).premultiply(bindMatrixInverse).premultiply(local);
      point.fromBufferAttribute(geometry.attributes.position, i).applyMatrix4(sum).toArray(position, i * 3);
      point.fromBufferAttribute(geometry.attributes.normal, i).applyMatrix3(turn.setFromMatrix4(sum)).normalize().toArray(normal, i * 3);
    }
    const result = new THREE.BufferGeometry();
    result.setAttribute("position", new THREE.BufferAttribute(position, 3));
    result.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
    result.setAttribute("color", geometry.attributes.color.clone());
    result.setIndex(geometry.index!.clone());
    return result.scale(this.scale, this.scale, this.scale);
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
    const hips = new THREE.Vector3(shift + moving * (1 - run) * Math.sin(phase * turn) * 0.018, HIP - mix(0.006 + breath * 0.002, hipDrop(speed, phase), moving) + settle * (1 - air) - crouch * 0.17 - air * 0.02, -0.01 * run);
    const twist = -swing * moving * mix(0.10, 0.17, run), sway = moving * Math.sin(phase * turn) * mix(0.05, 0.035, run) - shift * 1.6;
    const lean = moving * mix(0.035, 0.115, run) + ease(4.5, 7.5, speed) * 0.10 + crouch * 0.30 + air * 0.10;
    bones.hips.position.copy(hips);
    bones.hips.quaternion.copy(around(Y, twist)).multiply(around(Z, sway)).multiply(around(X, lean * 0.35));
    bones.spine.quaternion.copy(around(X, lean * 0.4 + breath * 0.004)).multiply(around(Z, -sway * 0.8)).multiply(around(Y, -twist * 1.0));
    bones.chest.quaternion.copy(around(X, lean * 0.35 - breath * 0.010 * rest)).multiply(around(Y, -twist * 1.1)).multiply(around(Z, -sway * 0.3));
    const look = this.glance + rest * (Math.sin(time * 0.31) * 0.22 + Math.sin(time * 0.83) * 0.06);
    bones.neck.quaternion.copy(around(X, -lean * 0.45)).multiply(around(Y, look * 0.4 + twist * 0.5));
    bones.head.quaternion.copy(around(X, -lean * 0.45 + breath * 0.006 * rest)).multiply(around(Y, look * 0.6 + twist * 0.5));

    const undo = bones.hips.quaternion.clone().invert(), to = new THREE.Vector3();
    for (const { side, sign, ahead, wide, up, pitch } of feet) {
      const joint = JOINTS[`leg${side}`];
      to.set(wide, ANKLE + up, ahead).sub(hips).applyQuaternion(undo);
      to.sub(new THREE.Vector3(joint[0], joint[1] - HIP, joint[2]));
      const leg = bendLeg(LEG, to.z, to.x, -to.y), front = sign > 0;
      // In the air the legs tuck, one ahead of the other.
      const thigh = mix(leg.thigh, front ? 0.95 : 0.12, air), knee = mix(leg.knee, front ? 1.35 : 0.95, air), spread = mix(leg.spread, sign * 0.06, air);
      bones[`leg${side}`].quaternion.copy(around(Z, spread)).multiply(around(X, -thigh));
      bones[`shin${side}`].quaternion.copy(around(X, knee));
      bones[`foot${side}`].quaternion.copy(around(X, thigh - knee - mix(pitch, -0.45, air) - lean * 0.35)).multiply(around(Z, -spread * 0.8));

      // Arms swing against the legs, with bent elbows in a run.
      const beat = -(front ? swing : -swing), reach = moving * beat * mix(0.42, 0.78, run) + moving * run * -0.10;
      const out = mix(mix(0.17, 0.13, moving) + run * 0.05 + breath * 0.006 * rest, front ? 0.85 : 0.95, air), inward = moving * mix(0.12, 0.42, run) * (1 - air);
      const bend = mix(mix(0.24, mix(0.32, 1.42, run) + beat * 0.28 * moving, moving), 0.7, air), forward = mix(reach, front ? 0.25 : 0.55, air) + rest * 0.03;
      const close = -sign * (ARM_OUT - out);
      bones[`arm${side}`].quaternion.copy(around(X, -forward)).multiply(around(Z, close));
      bones[`fore${side}`].quaternion.copy(around(Z, -close)).multiply(around(Y, -sign * inward)).multiply(around(X, -bend)).multiply(around(Z, close));
      bones[`hand${side}`].quaternion.copy(around(Z, -sign * 0.10 * rest)).multiply(around(X, -0.10));
    }
  }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse((part) => { if (part instanceof THREE.SkinnedMesh) part.skeleton.dispose(); });
  }
}
