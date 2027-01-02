import * as THREE from "three";
import { ATTACKS, type Foe } from "../../engine/foes";
import { dyeOf, PLAIN } from "../magic/dye";
import type { Thud } from "../magic/earth";
import type { Limb } from "./beast";
import type { Model } from "./build";
import { OPEN } from "./beast";
import { SHELL_COUNT, type Coat } from "./coat";
import { bend, ease, footfall, gait, placed, turnOf } from "./stride";

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const mix = THREE.MathUtils.lerp, clamp = THREE.MathUtils.clamp, around = (axis: THREE.Vector3, angle: number) => new THREE.Quaternion().setFromAxisAngle(axis, angle);
/** x bends down in front, y turns to its left, z leans to its right. */
const tilt = (x: number, y = 0, z = 0) => around(Y, y).multiply(around(X, x)).multiply(around(Z, z));
const TRUNK = new Set(["hips", "waist", "chest"]);

/** One creature on the screen. Every pose is worked out from what the fight says. */
export class Creature {
  readonly group = new THREE.Group();
  readonly bones: Record<string, THREE.Bone> = {};
  private rest: Record<string, THREE.Vector3>;
  /** Everything that is drawn, and at which level. */
  private meshes: { mesh: THREE.SkinnedMesh; level: number }[] = [];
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
  /** How much it sways from foot to foot: the heavier, the more. */
  private heavy: number;
  private spread = 0;
  private beat = Math.random() * 6;
  private low = 0;
  private slope = 0;
  /** How far it has come, and how its soft body still swings. */
  private came = 0;
  private jelly = { at: new THREE.Vector3(), speed: new THREE.Vector3(), tall: 0, rate: 0 };
  /** How much of it is there, for one that a spell calls. */
  grown = 1;
  /** What came down in this frame. */
  thuds: Thud[] = [];

  /** `coats` holds one for each of the model's materials. `still` is the moment that one is caught in which never moves. */
  constructor(private model: Model, private coats: readonly Coat[], readonly foe: Foe, still?: number) {
    if (still !== undefined) { this.time = still; this.phase = 0.1; this.beat = 0; this.falls = 1; }
    const { joints, tall } = model.body;
    this.rest = placed(model.body);
    this.scale = foe.tall / tall;
    this.heavy = Math.min(2, Math.max(0.7, this.scale));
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
    model.parts.forEach(({ levels }, i) => levels.forEach((geometry, level) => {
      const { base, shells } = coats[i];
      this.meshes.push({ mesh: dress(geometry, base, true), level });
      // Nobody sees single hairs from far away.
      if (!shells || level > 1) return;
      const layers = new THREE.InstancedBufferGeometry();
      layers.index = geometry.index;
      for (const [name, part] of Object.entries(geometry.attributes)) layers.setAttribute(name, part);
      layers.instanceCount = SHELL_COUNT;
      this.meshes.push({ mesh: dress(layers, shells, false), level });
    }));
    this.group.scale.setScalar(this.scale);
  }

  get all(): THREE.Object3D[] { return [this.group, ...this.meshes.map(({ mesh }) => mesh)]; }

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
    const { foe, group, coats: [{ look }], scale } = this, away = eye.distanceTo(group.position) / Math.max(0.4, scale), seen = Math.min(2, (away < 9 ? 0 : away < 30 ? 1 : 2) + coarser);
    for (const { mesh, level } of this.meshes) mesh.visible = level === seen;
    this.thuds = [];
    const cold = foe.frozen > 0 ? 1 : foe.chill * 0.72;
    look.frost.value += (cold - look.frost.value) * (1 - Math.exp(-delta * (cold > look.frost.value ? 7 : 1.6)));
    look.soot.value += (foe.charred - look.soot.value) * (1 - Math.exp(-delta * 6));
    look.time.value += delta;
    for (const [part, spell] of [[look.ice, foe.iced], [look.fire, foe.lit]] as const) { const { turn, full, bright } = spell ? dyeOf(spell) : PLAIN; part.value.set(turn, full, bright); }
    this.lit += ((foe.blind || foe.sleeps || foe.beaten ? 0.03 : 1) - this.lit) * (1 - Math.exp(-delta * 5));
    look.heat.value = this.lit;
    // What it wears freezes and burns with it.
    for (const { look: other } of this.coats.slice(1)) for (const name of ["frost", "soot", "time", "heat"] as const) other[name].value = look[name].value;
    for (const { look: other } of this.coats.slice(1)) { other.ice.value.copy(look.ice.value); other.fire.value.copy(look.fire.value); }
    group.position.set(foe.x, foe.y, foe.z);
    group.rotation.set(0, foe.turn, 0);
    group.scale.setScalar(scale * Math.max(0.001, this.grown));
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
    const { stance } = this.model.body;
    if (stance === "bug") this.scuttle(delta, ground); else if (stance === "biped") this.stride(delta, ground); else if (stance === "snake") this.slither(delta, ground); else if (stance === "blob") this.wobble(delta); else this.pose(delta, ground);
    if (foe.stunned > 0) {
      const hard = 0.05 * Math.min(1, foe.stunned * 2);
      for (const [i, name] of ["chest", "neck", "hips", "head"].entries()) { const bone = this.bones[name]; if (bone) { bone.rotation.z += Math.sin(look.time.value * (67 + i * 11)) * hard; bone.rotation.x += Math.sin(look.time.value * (53 + i * 17) + 1) * hard; } }
      group.updateMatrixWorld(true);
    }
  }

  /** Where it is in its steps and in what it does. */
  private beats(delta: number, long: number) {
    const { foe, scale } = this, slow = 1 - foe.chill * 0.5, follow = (rate: number) => 1 - Math.exp(-delta * rate);
    this.time += delta * slow;
    this.pace += (foe.pace / scale - this.pace) * follow(9);
    if (foe.awake && !this.awake && foe.health === foe.full) this.howls = 0;
    this.awake += ((foe.awake ? 1 : 0) - this.awake) * follow(3);
    this.dozes += ((foe.sleeps > 0 ? 1 : 0) - this.dozes) * follow(foe.sleeps > 0 ? 1.6 : 7);
    this.howls += delta;
    const { time, dozes } = this, hangs = foe.lift > 0.1, goes = gait(this.pace, long), { runs, trots, moves, cycle } = hangs ? { ...goes, moves: 0, runs: 0 } : goes, still = 1 - moves;
    const back = foe.reels > 0 && foe.push.x * Math.sin(foe.turn) + foe.push.z * Math.cos(foe.turn) < 0, reels = Math.min(1, foe.reels * 2.5) * (back ? -1 : 1);
    this.phase = (this.phase + (back ? 1 - delta * moves / cycle * 1.5 : delta * moves / cycle)) % 1;
    const round = this.phase * Math.PI * 2, breath = Math.sin(time * (1.5 + 2.2 * this.awake) * (1 - 0.5 * dozes));
    // What it does when it attacks: it draws back, throws itself forward, and comes back to its stance.
    const { how } = foe.attack, { lands, over } = ATTACKS[how], t = foe.doing === "strike" ? foe.since : -1, leaps = how === "charge" && t >= lands && !foe.spent;
    const draws = t < 0 ? 0 : ease(0, lands * 0.7, t) * (1 - ease(lands * 0.78, lands, t)), blow = t < 0 ? 0 : leaps ? 1 : ease(lands * 0.78, lands * 0.98, t) * (1 - ease(lands + 0.12, Math.min(over, lands + 0.75), t));
    const howl = ease(0.05, 0.35, this.howls) * (1 - ease(0.9, 1.4, this.howls)), spits = how === "cast" || how === "throw";
    const cos = Math.cos(foe.turn), sin = Math.sin(foe.turn), pushed = { ahead: this.lean.x * sin + this.lean.y * cos + 0.10 * reels, side: this.lean.x * cos - this.lean.y * sin };
    return { time, dozes, hangs, goes, runs, trots, moves, still, round, lands, over, t, leaps, draws, blow, howl, spits, pushed, breath };
  }

  private pose(delta: number, ground: (x: number, z: number) => number) {
    const { foe, bones, rest, scale, model: { body } } = this, { limbs, neck, tail, belly } = body, follow = (rate: number) => 1 - Math.exp(-delta * rate);
    const { dozes, time, hangs, goes, runs, trots, moves, still, round, lands, t, leaps, draws, blow, howl, spits, pushed, breath } = this.beats(delta, belly);
    const sin = Math.sin(foe.turn), cos = Math.cos(foe.turn);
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
    // On two feet it stands over them.
    if (!fores.length && !hangs) hips.z -= 0.10;
    if (hangs) hips.y += body.wings ? -Math.sin(this.beat - 0.5) * 0.06 : Math.sin(time * 2.2) * 0.03;
    bones.hips.position.copy(hips);
    const pitch = -this.slope - (fores.length || hangs ? 0 : 0.42 * (1 - dozes)) + gallop * 0.10 + crouch * 0.5 - blow * (leaps ? 0.16 : 0.05) - howl * 0.05;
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
    this.settle(ground, tail[0]);
  }

  /** A body on two legs, with arms that swing, strike, throw and hold things. */
  private stride(delta: number, ground: (x: number, z: number) => number) {
    const { foe, bones, rest, scale, model: { body } } = this, { limbs, neck, tail, belly } = body, holds = body.holds ?? "none", follow = (rate: number) => 1 - Math.exp(-delta * rate);
    const { dozes, time, hangs, goes, runs, moves, still, round, t, lands, leaps, draws, blow, howl, pushed, breath } = this.beats(delta, belly);
    const sin = Math.sin(foe.turn), cos = Math.cos(foe.turn), { how } = foe.attack, shoots = holds === "bow" && t >= 0 && (how === "throw" || how === "cast"), casts = how === "cast" && !shoots, throws = how === "throw" && !shoots;
    const land = (x: number, z: number) => (hangs ? 0 : clamp((ground(foe.x + (cos * x + sin * z) * scale, foe.z + (cos * z - sin * x) * scale) - foe.y) / scale, -0.4, 0.4)), lowest = Math.min(land(0.11, 0), land(-0.11, 0));
    this.low += (lowest - this.low) * follow(12);
    const swing = Math.cos(round), hips = rest.hips.clone(), sits = ease(0, 1, dozes);
    const smash = blow * (throws || casts || shoots ? 0.35 : 1);
    hips.x += Math.sin(round) * 0.030 * moves * (1 - runs * 0.5) * this.heavy;
    hips.y += this.low - 0.018 - Math.abs(Math.cos(round)) * 0.035 * moves * (1 - runs) + Math.abs(Math.sin(round)) * 0.05 * runs - 0.03 * this.awake - draws * 0.03 - smash * 0.10 - sits * (rest.hips.y - 0.15) + breath * 0.003 * still + (hangs ? Math.sin(time * 2.2) * 0.04 : 0) + (leaps ? 0.04 : 0);
    hips.z += pushed.ahead * 0.14 + smash * 0.16 - draws * 0.06 - sits * 0.12;
    bones.hips.position.copy(hips);
    bones.hips.quaternion.copy(tilt(0.04 * moves + 0.16 * runs + pushed.ahead * 0.25 + smash * 0.20 - draws * 0.06 - sits * 0.12 + (leaps ? 0.25 : 0), swing * -0.10 * moves, Math.sin(round) * 0.045 * moves - pushed.side * 0.3));
    const twist = swing * 0.16 * moves + (holds === "none" && !throws ? 0 : -draws * 0.42 + blow * 0.38) * (casts || shoots ? 0.2 : 1) + (shoots ? 0.35 * Math.max(draws, blow) : 0);
    bones.waist.quaternion.copy(tilt(0.03 * moves + pushed.ahead * 0.35 + smash * 0.22 - draws * 0.14 - howl * 0.16 + sits * 0.14, twist * 0.5, -pushed.side * 0.4));
    bones.chest.quaternion.copy(tilt(0.03 * breath * (0.4 + 0.6 * still) + 0.06 * this.awake + pushed.ahead * 0.5 + smash * 0.34 - draws * 0.24 - howl * 0.26 + sits * 0.20, twist, -pushed.side * 0.5 - Math.sin(round) * 0.03 * moves));
    bones.chest.scale.set(1 + breath * 0.008, 1, 1 + breath * 0.014);
    const looks = Math.sin(time * 0.43) * 0.45 * still * (1 - this.awake) * (1 - sits);
    neck.forEach((name, i) => bones[name].quaternion.copy(tilt((-0.05 * moves - 0.08 * runs - pushed.ahead * 0.5 - smash * 0.22 + draws * 0.16 - howl * 0.20 + sits * 0.30) * (i ? 0.8 : 0.5) + Math.sin(time * 0.31 + i) * 0.02 * still, looks * 0.4 - twist * 0.4 + pushed.side * 0.2, pushed.side * 0.2 + sits * 0.06 * this.falls)));
    const gape = clamp(Math.max(howl * 1.1, draws * 0.45, blow * 0.9, this.awake * (0.14 + 0.06 * Math.sin(time * 7)), runs * 0.2), 0, 1.3);
    if (bones.jaw) bones.jaw.quaternion.copy(around(X, OPEN * (gape - 1)));
    for (const [side, sign] of [["L", 1], ["R", -1]] as const) {
      // `forward` lifts the whole arm ahead, `out` to its side, and `fold` bends the elbow.
      const armed = side === "R" ? holds !== "none" && holds !== "bow" : body.shield || holds === "bow", beat = swing * sign * moves * (armed ? 0.35 : 1), strikes = side === "R" || holds === "none" ? 1 : 0.25, guard = body.shield && side === "L" ? 1 : 0;
      let forward = beat * mix(0.45, 0.85, runs) + 0.03 * breath + (armed ? 0.22 : 0.05) + guard * (0.20 + 0.25 * this.awake), out = 0.03 + 0.02 * breath * still + 0.06 * this.awake + howl * 0.65 + Math.abs(pushed.ahead) * 0.3, fold = 0.16 + 0.10 * moves + runs * 1.15 + (armed ? 0.75 + 0.2 * this.awake : 0.12 * this.awake) + guard * 0.55 + howl * 0.55 + Math.abs(pushed.ahead) * 0.5; const turn = guard * -0.55;
      if (casts) { forward += (draws * 1.5 + blow * 1.35) * (holds === "staff" && side === "L" ? 0.4 : 1); out += draws * 0.45 - blow * 0.10; fold += draws * 0.9 - blow * 0.35; }
      else if (shoots) {
        const aims = Math.max(draws, blow, ease(0, lands * 0.35, t) * (1 - ease(lands + 0.35, lands + 0.8, t))), pulls = ease(lands * 0.3, lands * 0.85, t) * (1 - ease(lands * 0.98, lands, t));
        if (side === "L") { forward = mix(forward, 1.45, aims); fold = mix(fold, 0.02, aims); out = mix(out, 0.28, aims); } else { forward = mix(forward, 1.38, aims); fold = mix(fold, 0.5 + 1.7 * pulls, aims); out = mix(out, 0.45 + 0.25 * pulls, aims); }
      } else if (throws) { if (side === "R") { forward += draws * 2.5 + blow * 1.25; fold += draws * 1.2; out += draws * 0.35; } else forward += draws * 0.7; }
      else { forward += (draws * 2.65 + blow * 0.92) * strikes; fold += (draws * 0.95 - blow * (armed ? 0.55 : 0.1)) * strikes; out += draws * 0.30 * strikes - blow * 0.16 * strikes; }
      if (leaps) { forward += 0.5; out += 0.25; }
      if (hangs) { out += 0.35; fold += 0.3; }
      forward = mix(forward, 0.35, sits); out = mix(out, 0.10, sits); fold = mix(fold, 0.45, sits);
      bones[`armA${side}`].quaternion.copy(around(X, -forward)).multiply(around(Z, sign * out)).multiply(around(Y, sign * turn));
      bones[`armB${side}`].quaternion.copy(around(X, -fold)).multiply(around(Z, -sign * (0.06 + guard * 0.35 + draws * 0.1)));
      bones[`armC${side}`].quaternion.copy(armed ? around(X, 0.30 * (1 - blow) - draws * 0.35 + blow * 0.45) : around(X, 0.10 + 0.25 * howl));
    }
    if (body.wings) this.flap(delta, hangs, Math.max(howl * 0.8, leaps ? 0.85 : 0, draws * 0.5), pushed.side);
    tail.forEach((name, i) => bones[name].quaternion.copy(tilt(0.10 * runs + Math.sin(time * 1.3 - i * 0.5) * 0.03, Math.sin(time * 1.5 - i * 0.6) * 0.09 * (1 - sits) + Math.sin(round - i * 0.5) * 0.08 * moves, 0)));
    this.group.updateMatrixWorld(true);
    for (const limb of limbs) this.step(limb, { goes: hangs ? { ...goes, moves: 0 } : goes, ground, hangs, draws: 0, blow: 0, leaps: false, spits: false, howl: 0, lies: 0, flat: false, human: true, reaches: sits * 0.52 + smash * (limb.side === this.falls ? 0.20 : -0.10), pulls: 0, spread: 0.02 + 0.03 * this.awake * still + 0.03 * sits });
    this.group.updateMatrixWorld(true);
    this.settle(ground, tail[0]);
  }

  /** A body on many legs: it lies low, lifts its front legs to threaten, and darts at whoever it bites. */
  private scuttle(delta: number, ground: (x: number, z: number) => number) {
    const { foe, bones, rest, scale, model: { body } } = this, { limbs, tail, belly } = body, follow = (rate: number) => 1 - Math.exp(-delta * rate);
    const { dozes, time, hangs, goes, moves, round, t, leaps, draws, blow, howl, spits, pushed, breath } = this.beats(delta, belly);
    const rise = (x: number, z: number) => (hangs ? 0 : clamp((ground(foe.x + (Math.cos(foe.turn) * x + Math.sin(foe.turn) * z) * scale, foe.z + (Math.cos(foe.turn) * z - Math.sin(foe.turn) * x) * scale) - foe.y) / scale, -0.4, 0.4)), front = rise(0, 0.35), rear = rise(0, -0.35);
    this.low += ((front + rear) / 2 - this.low) * follow(12);
    this.slope += (Math.atan2(front - rear, 0.7) - this.slope) * follow(12);
    const threat = Math.max(draws, howl) + this.awake * 0.12;
    bones.hips.position.set(Math.sin(round) * 0.008 * moves, rest.hips.y + this.low + Math.abs(Math.sin(round * 2)) * 0.010 * moves - dozes * belly * 0.62 - draws * 0.03 + blow * 0.02 + breath * 0.002 + (hangs ? 0.06 : 0), (blow * (leaps ? 0.05 : 0.16) - draws * 0.10) + pushed.ahead * 0.10);
    bones.hips.quaternion.copy(tilt(-this.slope - threat * 0.34 + blow * (spits ? -0.1 : 0.16) + pushed.ahead * 0.4, Math.cos(round) * 0.02 * moves, pushed.side * -0.6 + Math.sin(round) * 0.012 * moves));
    bones.chest.quaternion.copy(tilt(breath * 0.004, Math.sin(time * 0.5) * 0.05 * (1 - moves), 0));
    // The rear body sways behind, and breathes. A tail over the back strikes ahead.
    const whips = spits ? blow : 0, stings = tail.length > 1;
    tail.forEach((name, i) => {
      if (!i) { bones[name].quaternion.copy(tilt(0.05 * Math.sin(time * 1.3) + threat * 0.20 + Math.sin(round * 2) * 0.03 * moves - dozes * 0.12, Math.sin(time * 0.7) * 0.05 + Math.sin(round) * 0.04 * moves, 0)); return bones[name].scale.setScalar(1 + breath * 0.012); }
      const strike = stings ? (t >= 0 ? draws * -0.16 + blow * 0.34 : 0) + whips * 0.1 : 0;
      bones[name].quaternion.copy(tilt(strike + Math.sin(time * 1.1 - i * 0.4) * 0.018 - dozes * 0.10, Math.sin(time * 0.8 - i * 0.3) * 0.03 * (1 - blow), 0));
    });
    for (const [hand, sign] of [["L", 1], ["R", -1]] as const) {
      const bites = Math.max(draws, howl) * 0.9 - blow * 0.35 + Math.max(0, Math.sin(time * 2.1 + sign)) ** 8 * 0.25, one = (name: string, to: THREE.Quaternion) => bones[name + hand]?.quaternion.copy(to);
      one("fang", tilt(-bites * 0.8, sign * bites * 0.30));
      one("feeler", tilt(Math.sin(time * 2.3 + sign) * 0.16 + moves * 0.1, sign * Math.sin(time * 1.7 + sign * 2) * 0.18));
      const grabs = blow * 0.9 - draws * 0.35;
      one("claw0", tilt(-threat * 0.3, sign * (0.10 * Math.sin(time * 0.9) - grabs * 0.35 + threat * 0.35))); one("claw1", tilt(-threat * 0.25, sign * (-grabs * 0.45 + threat * 0.25)));
      one("claw3", around(Y, -sign * (0.10 + 0.55 * Math.max(draws, howl, 0.4 * Math.max(0, Math.sin(time * 1.3 + sign)) ** 6) - blow * 0.15)));
    }
    this.group.updateMatrixWorld(true);
    for (const [i, limb] of limbs.entries()) this.step(limb, { goes: hangs ? { ...goes, moves: 0 } : goes, ground, hangs, draws: 0, blow: 0, leaps: false, spits, howl, lies: 0, flat: true, raised: i < 2 ? Math.max(threat * 0.9, blow * 0.5) : 0, reaches: i < 2 ? blow * 0.30 : 0, pulls: dozes * 0.14 });
    this.group.updateMatrixWorld(true);
  }

  /** A body without legs: each part of it goes where the part before it went. */
  private slither(delta: number, ground: (x: number, z: number) => number) {
    const { foe, bones, rest, scale, model: { body: { neck, tail } } } = this;
    const { dozes, time, moves, runs, t, lands, leaps, draws, blow, howl, spits, pushed, breath } = this.beats(delta, 0.35);
    this.came += delta * this.pace * (foe.reels > 0 ? -0.5 : 1);
    const wound = (1 - moves) * mix(0.55, 1, dozes), links = tail.length, long = rest.hips.z - rest[tail[1]].z, sin = Math.sin(foe.turn), cos = Math.cos(foe.turn);
    const high = (x: number, z: number) => clamp((ground(foe.x + (cos * x + sin * z) * scale, foe.z + (cos * z - sin * x) * scale) - foe.y) / scale, -0.5, 0.5);
    bones.hips.position.set(pushed.side * 0.10, rest.hips.y + high(0, 0), blow * (leaps ? 0.10 : spits ? 0.04 : 0.30) - draws * 0.12 + pushed.ahead * 0.16);
    bones.hips.quaternion.identity();
    // It lies in waves, and winds itself up where it stays.
    let before = 0, slopes = 0, x = 0, z = 0, from = high(0, 0);
    tail.forEach((name, i) => {
      const wave = (0.30 + 0.26 * moves + 0.10 * runs) * Math.sin(3.6 * (this.came / 1 - i * long) + 0.9) * Math.min(1, (i + 1) / 3), coil = this.falls * (i + 1) * 0.60, way = mix(wave + this.wag.at * i * 0.1, coil, wound) + Math.sin(time * 0.6 - i * 0.5) * 0.03;
      x -= Math.sin(way) * long; z -= Math.cos(way) * long;
      const next = high(x, z), slope = Math.atan2(next - from, long) * 0.9;
      bones[name].quaternion.copy(around(Y, way - before)).multiply(around(X, slope - slopes));
      before = way; slopes = slope; from = next;
    });
    if (tail.length && this.awake > 0.3) { const last = bones[tail[links - 1]]; last.rotation.y += Math.sin(time * 38) * 0.10 * this.awake * (1 - moves); last.rotation.x += 0.35 * this.awake * (1 - moves); }
    // Its front stands up when it has seen somebody, draws back, and shoots forward.
    const calm = (1 - this.awake) * (1 - howl) * (1 - dozes), turns = [0.10 * calm - 0.25 * draws + 0.62 * blow, 0.42 * calm - 0.24 * draws + 0.58 * blow + 0.10 * runs, 0.42 * calm + 0.06 * draws - 0.02 * blow + 0.12 * runs, 0.05 * calm + 0.30 * draws - 0.45 * blow, -0.35 * calm + 0.20 * draws - 0.40 * blow];
    const down = [0.33, 0.70, 0.57, -0.12, -0.76], looks = Math.sin(time * 0.43) * 0.5 * (1 - moves) * (1 - this.awake);
    let sum = 0;
    neck.forEach((name, i) => {
      const last = i === neck.length - 1;
      const bends = last ? -sum + 0.10 * dozes - howl * 0.2 - draws * 0.25 : mix(spits ? turns[i] * 0.5 : turns[i] ?? 0, down[i] ?? 0, dozes) + pushed.ahead * 0.35 + breath * 0.006 + Math.sin(time * 0.9 - i * 0.7) * 0.03;
      sum += bends;
      bones[name].quaternion.copy(tilt(bends, looks * (last ? 0.4 : 0.15) + Math.sin(time * 0.8 - i * 0.5) * 0.06 * (1 - dozes) + (last ? 0 : Math.sin(3.6 * this.came + i * 0.5) * 0.10 * moves) + dozes * 0.35 * this.falls + pushed.side * 0.2, pushed.side * 0.15));
    });
    const gape = clamp(Math.max(howl * 0.9, draws * 0.6, t >= 0 ? ease(lands * 0.5, lands * 0.8, t) * (1 - ease(lands, lands + 0.12, t)) * 1.35 : 0, leaps ? 1.1 : 0, spits ? blow * 1.1 : 0), 0, 1.5);
    if (bones.jaw) bones.jaw.quaternion.copy(around(X, OPEN * (gape - 1)));
    // Its tongue tastes the air.
    if (bones.tongue) { const out = Math.max(0, Math.sin(time * 1.1) * 3 - 2) * (1 - dozes) * (gape > 0.3 ? 0 : 1); bones.tongue.scale.set(1, 1, Math.max(0.05, out)); bones.tongue.rotation.x = Math.sin(time * 26) * 0.25 * out; }
    this.group.updateMatrixWorld(true);
  }

  /** A soft body: it hops, and everything in it swings on. */
  private wobble(delta: number) {
    const { foe, bones, rest, jelly } = this;
    const { dozes, time, moves, round, leaps, draws, blow, howl, pushed } = this.beats(delta, 0.30);
    const hop = Math.max(0, Math.sin(round)) * moves, lands = Math.max(0, -Math.sin(round)) * moves, falls = Math.sin(round) < 0, was = this.down.get("body");
    if (falls && was === false && moves > 0.4) this.thuds.push({ at: new THREE.Vector3(foe.x, foe.y, foe.z), hard: clamp(0.04 * this.scale, 0.02, 0.2) });
    this.down.set("body", falls);
    // How tall it wants to be: flat when it lands or gathers itself, long when it flies or strikes.
    const want = 0.20 * hop - 0.26 * lands - 0.34 * draws + 0.30 * blow + 0.22 * howl - 0.34 * dozes + 0.030 * Math.sin(time * 1.9) * (1 - moves), ahead = blow * 0.55 - draws * 0.20 + hop * 0.12 - lands * 0.05 + pushed.ahead * 1.2, side = pushed.side * 1.2 + Math.sin(time * 1.3) * 0.02;
    const steps = Math.max(1, Math.ceil(delta / 0.012)), dt = delta / steps;
    for (let i = 0; i < steps; i++) {
      jelly.rate += ((want - jelly.tall) * 260 - jelly.rate * 11) * dt; jelly.tall += jelly.rate * dt;
      jelly.speed.x += ((side - jelly.at.x) * 190 - jelly.speed.x * 8) * dt; jelly.speed.z += ((ahead - jelly.at.z) * 190 - jelly.speed.z * 8) * dt;
      jelly.at.addScaledVector(jelly.speed, dt);
    }
    jelly.tall = clamp(jelly.tall, -0.55, 0.6);
    const tall = 1 + jelly.tall, wide = 1 / Math.sqrt(tall), lean = jelly.at.clone().clampLength(0, 0.7);
    bones.hips.position.set(0, rest.hips.y + hop * 0.16 + (leaps ? 0.22 : 0) + (foe.lift > 0.1 ? 0.1 : 0), blow * 0.12);
    bones.hips.scale.set(wide, tall, wide);
    bones.chest.quaternion.copy(tilt(lean.z * 0.45, 0, -lean.x * 0.45)); bones.head.quaternion.copy(tilt(lean.z * 0.60, Math.sin(time * 0.5) * 0.3 * (1 - this.awake) * (1 - dozes), -lean.x * 0.60));
    const swell = 1 + 0.02 * Math.sin(time * 2.3);
    bones.chest.scale.set(swell, 1, swell); bones.head.scale.setScalar(1 + 0.15 * blow + 0.06 * howl - 0.02 * Math.sin(time * 2.3));
    this.group.updateMatrixWorld(true);
  }

  /** It loses its hold and runs out over the ground. */
  private melt(delta: number, ground: (x: number, z: number) => number) {
    const { foe, bones, group, scale } = this, t = foe.since, follow = 1 - Math.exp(-delta * 8), flat = ease(0.05, 1.1, t), sinks = ease(4.8, 7, t), bursts = Math.sin(Math.PI * Math.min(1, t / 0.28)) * 0.25;
    if (t > 0.5 && !this.down.get("melted")) { this.down.set("melted", true); this.thuds.push({ at: new THREE.Vector3(foe.x, foe.y, foe.z), hard: clamp(0.15 * scale, 0.05, 0.4) }); }
    bones.hips.scale.lerp(new THREE.Vector3(mix(1, 1.85, flat) + bursts, mix(1, 0.14, flat) + bursts, mix(1, 1.85, flat) + bursts), follow);
    bones.hips.position.lerp(new THREE.Vector3(0, 0, 0), follow);
    bones.chest.quaternion.slerp(tilt(0.1, 0, 0.1 * this.falls), follow); bones.head.quaternion.slerp(tilt(0.35, 0, 0.3 * this.falls), follow);
    bones.chest.scale.setScalar(1); bones.head.scale.setScalar(1);
    group.position.y = foe.y + ((ground(foe.x, foe.z) - foe.y) / scale - sinks * 0.25) * scale;
    group.updateMatrixWorld(true);
  }

  /** Its raised front drops, and it rolls over. */
  private slump(delta: number, ground: (x: number, z: number) => number) {
    const { foe, bones, group, scale, model: { body: { neck, tail } }, rest } = this, t = foe.since, side = this.falls, follow = 1 - Math.exp(-delta * 6), sinks = ease(4.8, 7, t), rolls = ease(0.25, 1.1, t), writhes = Math.exp(-t * 1.6) * 0.5;
    if (t > 0.55 && !this.down.get("body")) { this.down.set("body", true); this.thuds.push({ at: new THREE.Vector3(foe.x, foe.y, foe.z), hard: clamp(0.18 * scale, 0.05, 0.5) }); }
    bones.hips.position.y += (rest.hips.y + (ground(foe.x, foe.z) - foe.y) / scale - bones.hips.position.y) * follow;
    bones.hips.quaternion.slerp(new THREE.Quaternion(), follow);
    const down = [0.33, 0.70, 0.57, -0.12, -0.70];
    neck.forEach((name, i) => bones[name].quaternion.slerp(tilt((down[i] ?? 0) * ease(0.05, 0.55, t) - 0.2 * writhes * Math.sin(t * 13 + i), side * (0.16 + writhes * Math.sin(t * 11 - i)), side * 0.28 * rolls), Math.min(1, follow * 1.8)));
    tail.forEach((name, i) => { const turn = new THREE.Euler().setFromQuaternion(bones[name].quaternion, "YXZ"); bones[name].quaternion.slerp(tilt(0, turn.y * 0.9 + writhes * Math.sin(t * 12 - i * 0.9) * 0.3), follow); });
    if (bones.jaw) bones.jaw.quaternion.slerp(around(X, -OPEN * 0.35), follow);
    group.position.y = foe.y - sinks * 0.35 * scale;
    group.updateMatrixWorld(true);
    this.settle(ground, "hips", sinks * 0.35);
  }

  /** Its wings beat in the air, and lie folded along its back on the ground. */
  private flap(delta: number, hangs: boolean, opens: number, side: number) {
    const { bones, rest, foe } = this, slow = Math.sqrt(Math.max(0.3, this.scale)), want = hangs ? 1 : opens;
    this.spread += (want - this.spread) * (1 - Math.exp(-delta * (hangs ? 4 : 5)));
    this.beat += delta * (6.4 + 2.2 * Math.min(1, foe.pace / 6)) / slow * (hangs ? 1 : 0.4);
    const open = ease(0, 1, this.spread), upright = this.model.body.stance === "biped", bird = Boolean(this.model.body.feathered), beats = Math.sin(this.beat) * (hangs ? 1 : 0.15), late = Math.sin(this.beat - 0.75) * (hangs ? 1 : 0.1);
    for (const [hand, sign] of [["L", 1], ["R", -1]] as const) {
      // A bird turns its wing on edge, so that its feathers lie against its side.
      const edge = around(Z, -sign * (bird ? 1.35 : 0)), flat = edge.clone().invert();
      const aimed = (from: string, until: THREE.Vector3, way: THREE.Vector3) => edge.clone().multiply(new THREE.Quaternion().setFromUnitVectors(until.clone().sub(rest[from]).normalize(), way.normalize().applyQuaternion(flat))).slerp(new THREE.Quaternion(), open);
      const to = (from: string, until: THREE.Vector3, x: number, y: number, z: number) => aimed(from, until, new THREE.Vector3(x * sign, y, z));
      const upper = upright ? to(`wing${hand}`, rest[`wingArm${hand}`], 0.42, 0.40, -0.50) : bird ? to(`wing${hand}`, rest[`wingArm${hand}`], 0.16, -0.25, -0.85) : to(`wing${hand}`, rest[`wingArm${hand}`], 0.30, 0.52, -0.62), lower = upright ? to(`wingArm${hand}`, rest[`wingHand${hand}`], 0.14, 0.85, -0.16) : bird ? to(`wingArm${hand}`, rest[`wingHand${hand}`], 0.04, 0.10, 0.9) : to(`wingArm${hand}`, rest[`wingHand${hand}`], 0.05, 0.10, 0.80);
      const swing = around(Z, sign * ((beats * 0.62 + 0.10) * open + side * 0.4)), tips = around(Z, sign * late * 0.30 * open);
      bones[`wing${hand}`].quaternion.copy(swing).multiply(upper);
      bones[`wingArm${hand}`].quaternion.copy(upper).invert().multiply(tips).multiply(lower);
      bones[`wingHand${hand}`].quaternion.copy(around(Z, sign * late * 0.22 * open));
      for (let i = 0; i < 4; i++) {
        const tip = this.model.body.tips?.[i];
        if (!tip) continue;
        const shut = aimed(`finger${i}${hand}`, new THREE.Vector3(tip[0] * sign, tip[1], tip[2]), upright ? new THREE.Vector3((0.16 - i * 0.05) * sign, -0.95, -0.12 - i * 0.05) : bird ? new THREE.Vector3((-0.02 - i * 0.01) * sign, -0.10 - i * 0.07, -0.95) : new THREE.Vector3((0.03 + i * 0.01) * sign, -0.16 - i * 0.05, -0.95));
        bones[`finger${i}${hand}`].quaternion.copy(lower).invert().multiply(shut).multiply(around(X, -late * 0.10 * open * (1 + i * 0.3)));
      }
    }
  }

  /** One leg: where its foot is, and how the bones above it bend to reach there. */
  private step(limb: Limb, { goes, ground, hangs, draws, blow, leaps, spits, lies, flat = false, human = false, raised = 0, reaches = 0, pulls = 0, spread = 0 }: { goes: ReturnType<typeof gait>; ground: (x: number, z: number) => number; hangs: boolean; draws: number; blow: number; leaps: boolean; spits: boolean; howl: number; lies: number; flat?: boolean; human?: boolean; raised?: number; reaches?: number; pulls?: number; spread?: number }) {
    const { foe, bones, rest, scale, dozes } = this, { upper, lower, end, foot, side, fore } = limb, stands = rest[foot], at = stands.clone();
    const fall = footfall(this.phase + turnOf(limb, goes), goes, this.pace);
    let heel = flat ? 0 : fall.heel, { up } = fall;
    if (flat) { const far = Math.hypot(stands.x, stands.z) || 1; up += raised * far * 0.55; at.z += reaches * far + raised * far * 0.12 - stands.z * pulls; at.x -= stands.x * (pulls + raised * 0.25); }
    at.z += fall.ahead * goes.moves;
    // A foot on a long sole rolls from its heel to its toes.
    if (human) { heel *= 0.62; at.z += reaches; at.x += Math.sign(stands.x) * spread; }
    // A paw strikes out with the bite, and both front legs reach ahead in a leap.
    if (fore && blow && !spits) { const claws = leaps ? 1 : side === this.falls ? 1 : 0.25; at.z += blow * claws * 0.24; up += blow * claws * (leaps ? 0.20 : 0.16); heel += blow * claws * 0.5; }
    if (!fore && leaps) at.z -= 0.16;
    if (fore) at.z += draws * (spits ? 0 : 0.06);
    if (!flat && !human) at.x += Math.sign(stands.x) * (draws * 0.03 + dozes * 0.035);
    if (dozes && !flat && !human) at.z += dozes * (fore ? 0.10 : 0.10);
    const wx = foe.x + (Math.cos(foe.turn) * at.x + Math.sin(foe.turn) * at.z) * scale, wz = foe.z + (-Math.sin(foe.turn) * at.x + Math.cos(foe.turn) * at.z) * scale;
    const land = hangs ? 0 : clamp((ground(wx, wz) - foe.y) / scale, -0.5, 0.5);
    if (hangs) { at.y = stands.y - 0.02 + Math.sin(this.time * 2.2 + side) * 0.02 + 0.16; if (!flat) { at.z += fore ? -0.10 : -0.18; heel = 1.1; } else at.x *= 0.8; } else at.y = stands.y + land + up;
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
    bones[foot].quaternion.copy(hold).invert().multiply(around(X, flat ? 0 : fall.down && !hangs ? heel * 0.35 - this.slope * 0.6 : heel * 0.9));
  }

  /** Its legs give way, it rolls onto its side, and in the end the ground takes it. */
  private fall(delta: number, ground: (x: number, z: number) => number) {
    if (this.model.body.stance === "bug") return this.curl(delta, ground);
    if (this.model.body.stance === "biped") return this.drop(delta, ground);
    if (this.model.body.stance === "snake") return this.slump(delta, ground);
    if (this.model.body.stance === "blob") return this.melt(delta, ground);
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
    tail.forEach((name, i) => turn(bones[name], tilt(-0.05, side * (0.10 - 0.16 * rolls) * (i % 2 ? 1 : 0.6), 0.04)));
    for (const { upper, lower, end, foot, side: own, fore } of limbs) {
      const under = own === side ? 1 : 0;
      turn(bones[upper], tilt(fore ? -0.35 - 0.25 * under : 0.25 - 0.3 * under, 0, own * (0.05 - 0.14 * (1 - under)) + side * 0.06));
      turn(bones[lower], tilt(fore ? 0.55 + 0.2 * under : 0.20, 0, 0)); turn(bones[end], tilt(fore ? 0.55 : -0.1, 0, 0)); turn(bones[foot], tilt(0.5, 0, 0));
    }
    const low = (ground(foe.x, foe.z) - foe.y) / scale;
    group.position.y = foe.y + (low - sinks * belly * 1.1) * scale;
    group.updateMatrixWorld(true);
    this.settle(ground, "hips", sinks * belly * 1.1);
  }

  /** Its knees give way and it falls over backwards, or onto its face when it was running. */
  private drop(delta: number, ground: (x: number, z: number) => number) {
    const { foe, bones, group, scale, model: { body: { limbs, neck, tail } }, rest } = this, t = foe.since, side = this.falls, follow = 1 - Math.exp(-delta * 7);
    if (!this.down.has("ahead")) this.down.set("ahead", this.pace > 2.5);
    const ahead = this.down.get("ahead") ? 1 : -1, sags = ease(0, 0.45, t), rolls = Math.min(1, Math.max(0, t - 0.20) / 0.70) ** 2, settles = t > 0.90 ? Math.exp(-(t - 0.90) * 6) * Math.sin((t - 0.90) * 17) * 0.05 : 0, sinks = ease(4.8, 7, t), lies = 0.14;
    if (t > 0.86 && !this.down.get("body")) { this.down.set("body", true); this.thuds.push({ at: new THREE.Vector3(foe.x, foe.y, foe.z), hard: clamp(0.30 * scale, 0.1, 0.7) }); }
    const turn = (bone: THREE.Bone | undefined, to: THREE.Quaternion, fast = 1) => bone?.quaternion.slerp(to, Math.min(1, follow * fast));
    bones.hips.position.lerp(new THREE.Vector3(0, mix(rest.hips.y * (1 - 0.42 * sags), lies, rolls), ahead * 0.35 * rolls), Math.min(1, follow * 2.5));
    turn(bones.hips, tilt(ahead * (0.18 * sags + 1.38 * rolls + settles), 0.10 * side * rolls, 0.05 * side), 3);
    turn(bones.waist, tilt(0.10 * (1 - rolls) * ahead, 0.08 * side, 0.05 * side)); turn(bones.chest, tilt(ahead * 0.05, 0.08 * side, 0.04 * side));
    neck.forEach((name) => turn(bones[name], tilt(ahead * 0.12, 0.22 * side, 0.05 * side)));
    turn(bones.jaw, around(X, -OPEN * 0.3));
    for (const [hand, sign] of [["L", 1], ["R", -1]] as const) {
      const wide = sign === side ? 1 : 0.55;
      turn(bones[`armA${hand}`], tilt(ahead < 0 ? 0.20 : -1.4 * wide, 0, sign * (0.35 + 0.75 * wide * rolls)), 0.8); turn(bones[`armB${hand}`], around(X, -0.35 - 0.5 * (1 - wide))); turn(bones[`armC${hand}`], around(X, 0.3));
    }
    for (const { upper, lower, end, foot, side: own } of limbs) {
      const bent = own === side ? 1 : 0.25;
      turn(bones[upper], tilt(-0.75 * sags * (1 - rolls) - (ahead < 0 ? 0.42 * bent : -0.02) * rolls, 0, own * 0.10)); turn(bones[lower], around(X, 1.30 * sags * (1 - rolls) + (ahead < 0 ? 0.80 * bent : 0.35 * bent) * rolls)); turn(bones[end], around(X, 0.25 + 0.3 * rolls)); turn(bones[foot], around(X, 0.1));
    }
    tail.forEach((name) => turn(bones[name], tilt(0.12, 0.10 * side, 0)));
    group.position.y = foe.y + ((ground(foe.x, foe.z) - foe.y) / scale - sinks * 0.5) * scale;
    group.updateMatrixWorld(true);
    this.settle(ground, "hips", sinks * 0.5);
  }

  /** It tips over onto its back, and its legs draw together. */
  private curl(delta: number, ground: (x: number, z: number) => number) {
    const { foe, bones, group, scale, model: { body: { limbs, tail, belly } }, rest } = this, t = foe.since, side = this.falls, follow = 1 - Math.exp(-delta * 6);
    const rolls = ease(0.10, 0.75, t), sinks = ease(4.8, 7, t), hops = Math.sin(Math.PI * Math.min(1, t / 0.75)) * 0.5;
    if (t > 0.72 && !this.down.get("body")) { this.down.set("body", true); this.thuds.push({ at: new THREE.Vector3(foe.x, foe.y, foe.z), hard: clamp(0.2 * scale, 0.05, 0.5) }); }
    bones.hips.position.set(0, mix(rest.hips.y, belly * 0.52, rolls) + hops * belly, 0);
    bones.hips.quaternion.slerp(tilt(0.08, 0.15 * side, rolls * Math.PI * 0.97 * side), Math.min(1, follow * 3));
    bones.chest.quaternion.slerp(new THREE.Quaternion(), follow);
    tail.forEach((name, i) => bones[name].quaternion.slerp(tilt(i ? -0.18 : 0.10, 0.04 * side, 0), follow));
    const pulls = ease(0.5, 1.7, t) * (1 + 0.04 * Math.sin(t * 23) * Math.exp(-Math.max(0, t - 1) * 2));
    for (const { upper, lower, end } of limbs) {
      const out = rest[lower].clone().sub(rest[upper]).setY(0).normalize(), hinge = new THREE.Vector3(out.z, 0, -out.x).normalize();
      bones[upper].quaternion.slerp(around(hinge, -0.55 * pulls), follow * 1.6); bones[lower].quaternion.slerp(around(hinge, 1.15 * pulls), follow * 1.6); bones[end].quaternion.slerp(around(hinge, 0.5 * pulls), follow);
    }
    group.position.y = foe.y + ((ground(foe.x, foe.z) - foe.y) / scale - sinks * belly * 1.3) * scale;
    group.updateMatrixWorld(true);
    this.settle(ground, "hips", sinks * belly * 1.3);
  }

  /** Whatever would reach into the ground lies on it instead: each bone from `from` outwards turns up at its joint until the next one is on top. */
  private settle(ground: (x: number, z: number) => number, from: string | undefined, sunk = 0) {
    const { rest, scale, model: { body: { tips } } } = this, here = new THREE.Vector3(), one = new THREE.Vector3(), there = new THREE.Vector3(), flat = new THREE.Vector3(), turn = new THREE.Quaternion(), held = new THREE.Quaternion();
    const next = (bone: THREE.Object3D) => {
      // The trunk carries the rest, so it stays as it fell.
      if (!TRUNK.has(bone.name)) {
        let deep = 1e-3 * scale, top = 0;
        const check = (thick: number) => { const floor = ground(one.x, one.z) + (thick - sunk) * scale; if (floor - one.y > deep) { deep = floor - one.y; top = floor; there.copy(one); } };
        for (const child of bone.children) { one.setFromMatrixPosition(child.matrixWorld); check(clamp(rest[child.name]?.y ?? 0, 0, 0.04)); }
        // No bone hangs on the finger of a wing, so its end is asked for by itself.
        const finger = tips && /^finger(\d)([LR])$/.exec(bone.name), tip = finger && tips[Number(finger[1])];
        if (tip) { one.set(tip[0] * (finger[2] === "L" ? 1 : -1), tip[1], tip[2]).sub(rest[bone.name]).applyMatrix4(bone.matrixWorld); check(0.005); }
        if (deep > 1e-3 * scale) {
          here.setFromMatrixPosition(bone.matrixWorld);
          const long = there.distanceTo(here), rise = clamp(top - here.y, -long * 0.98, long * 0.98);
          flat.subVectors(there, here).setY(0);
          if (flat.lengthSq() < 1e-8) flat.set(Math.sin(this.foe.turn), 0, Math.cos(this.foe.turn));
          flat.setLength(Math.sqrt(long * long - rise * rise)).setY(rise).normalize();
          turn.setFromUnitVectors(there.sub(here).normalize(), flat);
          bone.parent!.getWorldQuaternion(held);
          bone.quaternion.premultiply(held).premultiply(turn).premultiply(held.invert());
          bone.updateMatrixWorld(true);
        }
      }
      for (const child of bone.children) next(child);
    };
    if (from) next(this.bones[from]);
  }

  /** Gives back what is its own. The model and its coats stay. */
  leave() {
    this.group.removeFromParent();
    for (const { mesh } of this.meshes) mesh.removeFromParent();
    this.skeleton.dispose();
  }

  dispose() {
    this.leave();
    for (const { base, shells } of this.coats) { base.dispose(); shells?.dispose(); }
  }
}
