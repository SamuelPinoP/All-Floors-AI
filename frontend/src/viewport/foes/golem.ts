import * as THREE from "three";
import { BLOW, type Foe } from "../../engine/foes";
import { DYED, dyeOf, PLAIN } from "../magic/dye";
import { bendLeg } from "../character/gait";
import type { Thud } from "../magic/earth";
import type { Model } from "../models/library";

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const mix = THREE.MathUtils.lerp, ease = (from: number, to: number, value: number) => THREE.MathUtils.smoothstep(value, from, to);
const around = (axis: THREE.Vector3, angle: number) => new THREE.Quaternion().setFromAxisAngle(axis, angle);
/** x bends forward, y turns to its left, z leans to its right. */
const bend = (x: number, y = 0, z = 0) => around(Y, y).multiply(around(X, x)).multiply(around(Z, z));

/** What one stone does after the golem fell apart. */
interface Fallen { speed: THREE.Vector3; axis: THREE.Vector3; turns: number; rest: number; still: boolean }

/** Stone that can freeze over: frost creeps across it, and what glows inside goes out. Fire leaves soot on it, with embers in the cracks. */
function stone(source: THREE.MeshStandardMaterial): { material: THREE.MeshStandardMaterial; ice: { value: THREE.Vector3 }; fire: { value: THREE.Vector3 }; frost: { value: number }; heat: { value: number }; soot: { value: number }; time: { value: number } } {
  const material = source.clone(), ice = { value: new THREE.Vector3(0, 1, 1) }, fire = { value: new THREE.Vector3(0, 1, 1) }, frost = { value: 0 }, heat = { value: 1 }, soot = { value: 0 }, time = { value: 0 };
  material.emissiveIntensity = 1;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { foeIce: ice, foeFire: fire, foeFrost: frost, foeHeat: heat, foeSoot: soot, foeTime: time });
    shader.vertexShader = "varying vec3 vStone;\nvarying vec3 vStoneUp;\n" + shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n  vStone = position;")
      .replace("#include <defaultnormal_vertex>", "#include <defaultnormal_vertex>\n  vStoneUp = objectNormal;");
    shader.fragmentShader = `uniform float foeFrost, foeHeat, foeSoot, foeTime;
      uniform vec3 foeIce, foeFire;
      ${DYED}
      varying vec3 vStone, vStoneUp;
      float stoneHash(vec3 p) { p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float stoneNoise(vec3 p) {
        vec3 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(stoneHash(i), stoneHash(i + vec3(1, 0, 0)), f.x), mix(stoneHash(i + vec3(0, 1, 0)), stoneHash(i + vec3(1, 1, 0)), f.x), f.y),
          mix(mix(stoneHash(i + vec3(0, 0, 1)), stoneHash(i + vec3(1, 0, 1)), f.x), mix(stoneHash(i + vec3(0, 1, 1)), stoneHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
      }
      float stoneIced = 0.0;\n` + shader.fragmentShader
      .replace("#include <color_fragment>", `#include <color_fragment>
        // Turned and bent, or the squares that the noise is made of would show.
        vec3 iceAt = mat3(0.36, 0.48, -0.80, -0.80, 0.60, 0.0, 0.48, 0.64, 0.60) * vStone;
        iceAt += 0.16 * vec3(stoneNoise(iceAt * 4.7), stoneNoise(iceAt * 4.7 + 13.0), stoneNoise(iceAt * 4.7 + 29.0));
        float iceBroad = stoneNoise(iceAt * 3.1) * 0.6 + stoneNoise(iceAt * 8.3) * 0.4, iceFine = stoneNoise(iceAt * 27.0) * 0.6 + stoneNoise(iceAt * 61.0) * 0.4;
        float iceLine = 1.0 - smoothstep(0.0, 0.05, abs(stoneNoise(iceAt * 7.0 + 40.0) * 0.7 + stoneNoise(iceAt * 17.0) * 0.3 - 0.5));
        stoneIced = foeFrost < 0.01 ? 0.0 : smoothstep(1.02 - foeFrost * 1.25, 1.22 - foeFrost * 1.05, iceBroad + 0.10 * iceFine + 0.12 * vStoneUp.y + 0.10 * iceLine);
        diffuseColor.rgb = mix(diffuseColor.rgb, dyed(mix(vec3(0.045, 0.145, 0.235), vec3(0.42, 0.62, 0.76), 0.22 * iceFine + 0.60 * iceLine * iceLine + 0.26 * smoothstep(0.45, 0.98, vStoneUp.y)), vec3(foeIce.xy, 1.0)), stoneIced * 0.90);
        float stoneBurnt = foeSoot * smoothstep(0.25, 0.75, iceBroad + 0.35 * foeSoot);
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.16, 0.13, 0.12) + 0.14 * iceFine, stoneBurnt * (1.0 - stoneIced));`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, 0.20 + 0.40 * iceFine, stoneIced);")
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        totalEmissiveRadiance *= foeHeat * (1.0 - 0.88 * stoneIced) * (1.0 - 0.55 * foeFrost);
        totalEmissiveRadiance += dyed(vec3(0.05, 0.22, 0.38), foeIce) * stoneIced * iceLine * 0.7;
        totalEmissiveRadiance += dyed(vec3(2.6, 0.62, 0.08), foeFire) * pow(iceLine, 6.0) * stoneBurnt * (0.35 + 0.65 * stoneNoise(iceAt * 5.0 + vec3(0.0, foeTime * 1.6, 0.0))) * smoothstep(0.45, 0.72, stoneNoise(iceAt * 2.3 + 7.0));`);
  };
  material.customProgramCacheKey = () => "foe-stone";
  return { material, ice, fire, frost, heat, soot, time };
}

/** One golem on the screen. Nothing of it was animated by hand: every pose is worked out from what the fight says. */
export class Golem {
  readonly group = new THREE.Group();
  readonly bones: Record<string, THREE.Bone> = {};
  private home: Record<string, THREE.Vector3> = {};
  private meshes: THREE.SkinnedMesh[];
  private skeleton: THREE.Skeleton;
  private look: ReturnType<typeof stone>;
  private scale: number;
  private phase = Math.random();
  private time = Math.random() * 20;
  private pace = 0;
  private awake = 0;
  /** How much of its glow is left: it goes out when it can't see. */
  private lit = 1;
  private roar = Infinity;
  private lean = new THREE.Vector2();
  private leaning = new THREE.Vector2();
  private fallen: Record<string, Fallen> | null = null;
  /** Which feet were on the ground, to say when one comes down. */
  private down = { L: true, R: true };
  /** What came down in this frame: a foot, or a stone of a beaten one. */
  thuds: Thud[] = [];

  constructor(model: Model, readonly foe: Foe) {
    const joints = model.joints!;
    this.scale = foe.tall / STANDS;
    for (const { name, parent, at } of joints) {
      const bone = this.bones[name] = new THREE.Bone(), from = joints.find((joint) => joint.name === parent);
      bone.name = name;
      bone.position.copy(at);
      if (from) { bone.position.sub(from.at); this.bones[parent!].add(bone); } else this.group.add(bone);
      this.home[name] = bone.position.clone();
    }
    this.group.scale.setScalar(this.scale);
    this.look = stone(model.material);
    this.group.updateMatrixWorld(true);
    // The model was made at the size it stands in, so it is bound before it is made larger or smaller.
    this.skeleton = new THREE.Skeleton(joints.map(({ name }) => this.bones[name]), joints.map(({ at }) => new THREE.Matrix4().makeTranslation(-at.x, -at.y, -at.z)));
    this.meshes = model.levels.map((geometry) => {
      const mesh = new THREE.SkinnedMesh(geometry, this.look.material);
      mesh.bind(this.skeleton, new THREE.Matrix4());
      mesh.bindMode = THREE.DetachedBindMode;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      return mesh;
    });
  }

  get all(): THREE.Object3D[] { return [this.group, ...this.meshes]; }

  /** The joint whose stones are nearest to a place. */
  nearest(at: THREE.Vector3): THREE.Bone {
    let best = this.bones.chest, least = Infinity;
    for (const [name, [x, y, z]] of Object.entries(MIDDLES)) {
      const away = new THREE.Vector3(x, y, z).applyMatrix4(this.bones[name].matrixWorld).distanceTo(at) - (name === "chest" ? 0.45 : 0.1) * this.scale;
      if (away < least) { least = away; best = this.bones[name]; }
    }
    return best;
  }

  /** `ground` is the height of the land at a place. `eye` is where it's seen from. */
  update(delta: number, eye: THREE.Vector3, ground: (x: number, z: number) => number, coarser: number) {
    const { foe, group, look } = this, away = eye.distanceTo(group.position), level = Math.min(this.meshes.length - 1, (away < 16 ? 0 : away < 45 ? 1 : 2) + coarser);
    this.meshes.forEach((mesh, i) => { mesh.visible = i === level; });
    this.thuds = [];
    const cold = foe.frozen > 0 ? 1 : foe.chill * 0.72;
    look.frost.value += (cold - look.frost.value) * (1 - Math.exp(-delta * (cold > look.frost.value ? 7 : 1.6)));
    look.soot.value += (foe.charred - look.soot.value) * (1 - Math.exp(-delta * 6));
    look.time.value += delta;
    for (const [part, spell] of [[look.ice, foe.iced], [look.fire, foe.lit]] as const) { const { turn, full, bright } = spell ? dyeOf(spell) : PLAIN; part.value.set(turn, full, bright); }
    if (foe.beaten) return this.lie(delta, ground);
    this.lit += ((foe.blind ? 0.04 : 1) - this.lit) * (1 - Math.exp(-delta * 5));
    look.heat.value = 2.4 + 1.3 * Math.sin(this.time * 1.7) * 0.4 + (foe.doing === "strike" ? 2.5 * ease(0, BLOW.lands, foe.since) * (1 - ease(BLOW.lands, BLOW.over, foe.since)) : 0);
    // In the dark its eyes and the fire inside go out.
    look.heat.value *= this.lit;
    // A hit bends it over like a spring that swings back.
    this.leaning.x += foe.shaken.x * 2.6; this.leaning.y += foe.shaken.z * 2.6;
    foe.shaken.x = foe.shaken.z = 0;
    const steps = Math.max(1, Math.ceil(delta / 0.016)), dt = delta / steps;
    for (let i = 0; i < steps; i++) {
      this.leaning.addScaledVector(this.lean, -150 * dt).multiplyScalar(Math.exp(-dt * 9));
      this.lean.addScaledVector(this.leaning, dt);
    }
    this.lean.clampLength(0, 0.42);
    group.position.set(foe.x, foe.y, foe.z);
    group.rotation.y = foe.turn;
    // Frozen, it holds the pose it was caught in, and shakes before it breaks free.
    if (foe.frozen > 0) {
      const shiver = foe.frozen < 0.7 ? Math.sin(this.time * 60 + foe.frozen * 90) * 0.012 * (1 - foe.frozen / 0.7) : 0;
      this.bones.hips.rotation.z = shiver;
      return;
    }
    this.pose(delta, ground);
    // Lightning locks its joints: it trembles where it stands.
    if (foe.stunned > 0) {
      const hard = 0.035 * Math.min(1, foe.stunned * 2);
      for (const [i, bone] of [this.bones.chest, this.bones.head, this.bones.hips].entries()) if (bone) { bone.rotation.z += Math.sin(look.time.value * (67 + i * 11)) * hard; bone.rotation.x += Math.sin(look.time.value * (53 + i * 17) + 1) * hard; }
    }
  }

  private pose(delta: number, ground: (x: number, z: number) => number) {
    const { foe, bones, home, scale } = this, slow = 1 - foe.chill * 0.5, follow = (rate: number) => 1 - Math.exp(-delta * rate);
    this.time += delta * slow;
    this.pace += (foe.pace / scale - this.pace) * follow(8);
    // It roars at somebody it sees, not at what hits it.
    if (foe.awake && !this.awake && foe.health === foe.full) this.roar = 0;
    this.awake += ((foe.awake ? 1 : 0) - this.awake) * follow(3);
    this.roar += delta;
    const time = this.time, moving = ease(0.05, 0.9, this.pace), cycle = mix(1.9, 1.28, ease(0.6, 2, this.pace));
    this.phase = (this.phase + delta * moving / cycle) % 1;
    const round = this.phase * Math.PI * 2, breath = Math.sin(time * 1.35), idle = 1 - moving;
    // The blow: both arms go up and back, the body opens, and everything comes down at once.
    const t = foe.doing === "strike" ? foe.since : -1, up = t < 0 ? 0 : ease(0, BLOW.lands * 0.72, t) * (1 - ease(BLOW.lands * 0.80, BLOW.lands, t)), smash = t < 0 ? 0 : ease(BLOW.lands * 0.80, BLOW.lands, t) * (1 - ease(BLOW.lands + 0.45, BLOW.over, t));
    const roar = ease(0, 0.18, this.roar) * (1 - ease(0.6, 1.1, this.roar));
    // Which way the last hits push it, seen from itself.
    const cos = Math.cos(foe.turn), sin = Math.sin(foe.turn), pushed = { ahead: this.lean.x * sin + this.lean.y * cos, side: this.lean.x * cos - this.lean.y * sin };

    // Feet: each stays where it is while it carries, and swings ahead in between.
    const carries = 0.64, reach = this.pace * cycle * carries;
    const feet = (["L", "R"] as const).map((side) => {
      const sign = side === "L" ? 1 : -1, p = (this.phase + (side === "L" ? 0 : 0.5)) % 1, down = p < carries;
      const share = down ? p / carries : (p - carries) / (1 - carries), z = down ? reach * (0.5 - share) : reach * (-0.5 + ease(0, 1, share)), lift = down ? 0 : Math.sin(share * Math.PI) * 0.24 * moving;
      const x = sign * (0.355 + idle * 0.05), wx = foe.x + (cos * x + sin * z) * scale, wz = foe.z + (-sin * x + cos * z) * scale;
      const rise = THREE.MathUtils.clamp((ground(wx, wz) - foe.y) / scale, -0.35, 0.35);
      if (down && !this.down[side] && moving > 0.4) this.thuds.push({ at: new THREE.Vector3(wx, foe.y + rise * scale, wz), hard: 0.2 });
      this.down[side] = down;
      return { side, x, y: rise + lift + 0.17, z: z + 0.04, tip: down ? 0 : Math.sin(share * Math.PI) * 0.35 * moving };
    });
    const low = Math.min(0, feet[0].y - 0.17, feet[1].y - 0.17);
    const hips = home.hips.clone();
    hips.x += Math.sin(round) * 0.055 * moving;
    hips.y += low * 0.9 - 0.045 - Math.abs(Math.cos(round)) * 0.05 * moving - smash * 0.26 - up * 0.02 + breath * 0.008 * idle + Math.abs(pushed.side) * -0.1;
    hips.z += -pushed.ahead * -0.18 - smash * 0.10;
    bones.hips.position.copy(hips);
    bones.hips.quaternion.copy(bend(0.05 * moving + pushed.ahead * 0.25 + smash * 0.30 - up * 0.10, Math.cos(round) * -0.12 * moving, Math.sin(round) * 0.05 * moving - pushed.side * 0.3));
    const undo = bones.hips.quaternion.clone().invert();
    for (const { side, x, y, z, tip } of feet) {
      // From the hip joint to the ankle, in the hips' own frame.
      const to = new THREE.Vector3(x, y, z).sub(hips).applyQuaternion(undo).sub(home[`leg${side}`]);
      const { thigh, knee, spread } = bendLeg({ upper: LEG.upper, lower: LEG.lower }, to.z, to.x, -to.y);
      const upper = around(Z, spread).multiply(around(X, -thigh));
      bones[`leg${side}`].quaternion.copy(upper);
      bones[`shin${side}`].quaternion.copy(around(X, knee));
      bones[`foot${side}`].quaternion.copy(bones.hips.quaternion).multiply(upper).multiply(bones[`shin${side}`].quaternion).invert().multiply(around(X, tip));
    }
    const swing = Math.cos(round), look = Math.sin(time * 0.43) * 0.35 * idle * (1 - this.awake);
    bones.chest.position.copy(home.chest);
    bones.chest.quaternion.copy(bend(0.10 * moving + 0.03 * breath * idle + pushed.ahead * 1.0 + smash * 0.62 - up * 0.42 - roar * 0.30 + this.awake * 0.05, swing * 0.20 * moving + up * -0.12, -pushed.side * 0.9 + Math.sin(round) * -0.05 * moving));
    bones.head.quaternion.copy(bend(-0.06 * moving - pushed.ahead * 0.5 - smash * 0.35 + up * 0.28 - roar * 0.35 + Math.sin(time * 0.31) * 0.05 * idle, look - swing * 0.16 * moving, pushed.side * 0.5 + (roar ? Math.sin(time * 34) * 0.03 * roar : 0)));
    for (const [side, sign] of [["L", 1], ["R", -1]] as const) {
      const beat = swing * sign * moving, flail = Math.abs(pushed.ahead) + Math.abs(pushed.side);
      const forward = beat * 0.42 + 0.06 * breath * idle * 0.5 + up * 2.75 + smash * 1.05 + roar * 0.25 - pushed.ahead * 0.55, out = 0.06 + 0.03 * breath * idle + up * 0.22 + roar * 0.55 + flail * 0.07 + 0.05 * this.awake;
      const fold = 0.22 + 0.10 * idle + Math.max(0, beat) * 0.35 + up * 0.75 + smash * 0.10 + roar * 0.75 + this.awake * 0.12 + flail * 0.30;
      bones[`arm${side}`].quaternion.copy(around(X, -forward)).multiply(around(Z, sign * out));
      bones[`fore${side}`].quaternion.copy(around(X, -fold)).multiply(around(Z, -sign * (0.10 + up * 0.35 + smash * 0.2)));
      bones[`hand${side}`].quaternion.copy(around(X, 0.10 + smash * 0.35 - up * 0.3));
    }
  }

  /** It breaks into its stones, and each one falls by itself. */
  private lie(delta: number, ground: (x: number, z: number) => number) {
    const { foe, bones, group, look, scale } = this;
    look.heat.value = 5.5 * Math.exp(-foe.since * 1.5);
    if (!this.fallen) {
      this.fallen = {};
      group.updateMatrixWorld(true);
      const push = new THREE.Vector3(foe.push.x + this.leaning.x * 0.06, 0, foe.push.z + this.leaning.y * 0.06).clampLength(0, 2.4), middle = new THREE.Vector3(foe.x, foe.y + foe.tall * 0.45, foe.z);
      for (const [name, bone] of Object.entries(bones)) {
        group.attach(bone);
        const from = new THREE.Vector3(...MIDDLES[name]).applyMatrix4(bone.matrixWorld).sub(middle).normalize();
        this.fallen[name] = { speed: from.multiplyScalar(1.1 + Math.random() * 1.5).add(push).add(new THREE.Vector3(0, 0.6 + Math.random() * 1.5, 0)), axis: new THREE.Vector3(Math.random() - 0.5, (Math.random() - 0.5) * 0.4, Math.random() - 0.5).normalize(), turns: 1.4 + Math.random() * 3.4, rest: RESTS[name] ?? 0.2, still: false };
      }
    }
    const back = group.matrixWorld.clone().invert(), at = new THREE.Vector3(), turn = new THREE.Quaternion(), sink = ease(4.6, 6.8, foe.since) * 1.3 * scale;
    for (const [name, bone] of Object.entries(bones)) {
      const part = this.fallen[name], [mx, my, mz] = MIDDLES[name], middle = new THREE.Vector3(mx, my, mz);
      if (!part.still) {
        // Everything turns around the middle of its stones, not around its joint.
        at.copy(middle).applyMatrix4(bone.matrixWorld);
        part.speed.y -= 9.8 * delta;
        at.addScaledVector(part.speed, delta);
        const floor = ground(at.x, at.z) + part.rest * scale;
        if (at.y < floor) {
          at.y = floor;
          const hard = -part.speed.y;
          if (hard > 1.6) this.thuds.push({ at: new THREE.Vector3(at.x, floor - part.rest * scale, at.z), hard: Math.min(0.5, hard * part.rest * 0.32) });
          part.speed.set(part.speed.x * 0.55, hard > 1.4 ? hard * 0.22 : 0, part.speed.z * 0.55);
          part.turns *= 0.45;
          if (part.speed.length() < 0.25) part.still = true;
        }
        turn.setFromRotationMatrix(new THREE.Matrix4().extractRotation(bone.matrixWorld)).premultiply(around(part.axis, part.turns * delta));
        const placed = new THREE.Matrix4().compose(new THREE.Vector3(), turn, new THREE.Vector3().setScalar(scale));
        placed.setPosition(at.sub(middle.applyMatrix4(placed)));
        bone.matrixWorld.copy(placed);
        placed.premultiply(back).decompose(bone.position, bone.quaternion, bone.scale);
        bone.updateMatrix();
      }
    }
    group.position.y = foe.y - sink;
  }

  dispose() {
    this.group.removeFromParent();
    for (const mesh of this.meshes) mesh.removeFromParent();
    this.look.material.dispose();
    this.skeleton.dispose();
  }
}

/** How tall the model is, and the length of its legs' bones, in metres. */
const STANDS = 2.95, LEG = { upper: 0.445, lower: 0.418 };
/** The middle of each joint's stones, from the joint. */
const MIDDLES: Record<string, [number, number, number]> = {
  hips: [0, 0, 0], chest: [0, 0.50, 0], head: [0, 0.02, 0.22], armL: [0.12, -0.30, 0], foreL: [0.04, -0.30, 0.02], handL: [0, -0.18, 0.06],
  armR: [-0.12, -0.30, 0], foreR: [-0.05, -0.32, 0.02], handR: [0, -0.20, 0.08], legL: [0.02, -0.20, 0], shinL: [0.01, -0.16, 0], footL: [0.01, -0.07, 0.10],
  legR: [-0.02, -0.20, 0], shinR: [-0.01, -0.16, 0], footR: [-0.01, -0.07, 0.10],
};
/** How high the middle of each lies above the ground once it has fallen. */
const RESTS: Record<string, number> = { hips: 0.22, chest: 0.42, head: 0.20, armL: 0.20, armR: 0.20, foreL: 0.22, foreR: 0.28, handL: 0.15, handR: 0.20, legL: 0.20, legR: 0.20, shinL: 0.18, shinR: 0.18, footL: 0.10, footR: 0.10 };
