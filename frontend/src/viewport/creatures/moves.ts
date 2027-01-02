import * as THREE from "three";
import { ATTACKS, Foe, HIGH } from "../../engine/foes";
import type { FoeAttack, FoePart } from "../../engine/parts";
import type { SceneObject } from "../../types";
import type { Model } from "./build";
import type { Coat } from "./coat";
import { Creature } from "./creature";
import { gait } from "./stride";

const RATE = 30;
/** Seconds in which the end of a clip that repeats runs on into its start. */
const SEAM = 0.3;
/** How quickly it goes, next to what its legs do by themselves: a stroll, and as fast as it can. */
const WALKS = 0.42, RUNS = 1.95;
const NAMES = { strike: "Strike", charge: "Charge", throw: "Throw", cast: "Cast" } as const;

/** One bone's name as other programs like it: `armAL` is its left upper arm. Blender mirrors poses between `_L` and `_R`. */
export function boneName(name: string): string {
  const side = /^(.*[a-zA-Z0-9])([LR])$/.exec(name), [stem, hand] = side ? [side[1], `_${side[2]}`] : [name, ""];
  return (({ armA: "upperarm", armB: "forearm", armC: "hand", legA: "thigh", legB: "shin", legC: "foot", legD: "toes", blade: "shoulder", fore: "forearm", arm: "upperarm" } as Record<string, string>)[stem] ?? stem.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase()) + hand;
}

/** What it does in one clip: how it is before that, and at each moment of it. */
interface Scene { name: string; seconds: number; repeats: boolean; before?: number; lift?: number; at: (foe: Foe, time: number) => void }

/** Every movement of a creature, for a file of its own. */
export interface Moves { clips: THREE.AnimationClip[]; root: THREE.Bone; bones: THREE.Bone[]; /** Metres per second at which its feet don't slide. */ speeds: Record<string, number> }

/** What it can do, told as the fight would tell it. */
function scenes({ body }: Model, foe: Foe, scale: number): { list: Scene[]; speeds: Record<string, number> } {
  const { stance } = body, long = stance === "blob" ? 0.30 : stance === "snake" ? 0.35 : body.belly, quick = (share: number) => share * Math.sqrt(9.8 * long) * scale;
  // One with wings can fly, whether or not it does in this world.
  const high = body.wings ? Math.max(foe.high, HIGH.fly) : foe.high, air = high > 0.1;
  const wings = (pace: number) => 2 * Math.PI / ((6.4 + 2.2 * Math.min(1, pace / 6)) / Math.sqrt(Math.max(0.3, scale)));
  // A snake's waves are as long as it is, whatever its speed.
  const round = (pace: number) => stance === "snake" ? 2 * Math.PI / 3.6 / (pace / scale) : gait(pace / scale, long).cycle;
  const whole = (one: number, least: number) => one * Math.max(1, Math.round(least / one));
  const walk = Math.min(quick(WALKS), 12), run = Math.min(quick(RUNS), 22), calm = (one: Foe) => { one.awake = false; one.pace = 0; };
  const list: Scene[] = [
    { name: "Stand", seconds: 6, repeats: true, at: calm },
    { name: "Walk", seconds: whole(round(walk), 1.6), repeats: true, at: (one) => { one.awake = false; one.pace = walk; } },
    { name: "Run", seconds: whole(round(run), 1), repeats: true, at: (one) => { one.awake = true; one.pace = run; } },
  ];
  const speeds: Record<string, number> = { Walk: walk, Run: run };
  if (air) {
    const flies = Math.max(foe.speed, 3) * 1.4;
    list.push({ name: "Hover", seconds: whole(wings(0), 3), repeats: true, lift: high, at: calm });
    list.push({ name: "Fly", seconds: whole(wings(flies), 2), repeats: true, lift: high, at: (one) => { one.awake = true; one.pace = flies; } });
    speeds.Fly = flies;
  }
  list.push({ name: "Wait", seconds: 3, repeats: true, at: (one) => { one.awake = true; } });
  list.push({ name: "Roar", seconds: 1.6, repeats: false, before: 0, at: (one) => { one.awake = true; } });
  const known = new Set<string>();
  for (const attack of foe.attacks as readonly FoeAttack[]) {
    if (known.has(attack.how)) continue;
    known.add(attack.how);
    const { over, lands } = ATTACKS[attack.how], strikes = (name: string, lift: number): Scene => ({ name, seconds: over + 0.35, repeats: false, lift, at: (one, time) => {
      one.awake = true; one.attack = attack; one.spent = false;
      one.doing = time < over ? "strike" : "rest"; one.since = time;
      one.pace = attack.how === "charge" && time > lands && time < over ? run * 0.6 : 0;
    } });
    list.push(strikes(NAMES[attack.how], 0));
    // One word each, so that a world's file can put the name of whoever does it in front.
    if (air) list.push(strikes(`Air${NAMES[attack.how].toLowerCase()}`, high));
  }
  list.push({ name: "Hit", seconds: 0.9, repeats: false, at: (one, time) => { one.awake = true; if (!time) one.shaken = { x: 0, z: -3 }; } });
  list.push({ name: "Sleep", seconds: 5, repeats: true, before: 5, at: (one) => { calm(one); one.sleeps = 9; } });
  // It lies still for the last of it, and the program it goes to takes it away.
  list.push({ name: "Fall", seconds: 3, repeats: false, at: (one, time) => { one.awake = true; one.health = 0; one.doing = "beaten"; one.since = time; } });
  return { list, speeds };
}

/**
 * Plays each movement once on the creature that fights in the studio, and writes down every bone on the way, at the size
 * it has in the world and on flat ground. `root` stands at its foot, and its hips hang on that.
 */
export function movesOf(model: Model, coats: readonly Coat[], part: FoePart, object: SceneObject, only?: readonly string[]): Moves {
  const home = { ...object, position: [0, 0, 0] as SceneObject["position"], rotation_y: 0 }, { joints, tall } = model.body, scale = object.size[1] / tall;
  const bones = joints.map(({ name, at, parent }) => {
    const bone = new THREE.Bone(), from = parent ? joints.find((one) => one.name === parent)!.at : [0, 0, 0];
    bone.name = boneName(name);
    bone.position.set(at[0] - from[0], at[1] - from[1], at[2] - from[2]).multiplyScalar(scale);
    return bone;
  });
  const root = new THREE.Bone();
  root.name = "root";
  joints.forEach(({ parent }, i) => (parent ? bones[joints.findIndex(({ name }) => name === parent)] : root).add(bones[i]));

  const { list, speeds } = scenes(model, new Foe(part, home), scale), eye = new THREE.Vector3(0, 1, 3), flat = () => 0;
  const clips = list.filter(({ name }) => !only || only.includes(name)).map(({ name, seconds, repeats, before, lift = 0, at }) => {
    const foe = new Foe(part, home), one = new Creature(model, coats, foe, 1);
    foe.lift = lift;
    // What repeats has been going on for a while, and everything else begins from how it stands when it has seen somebody.
    for (let i = Math.round((before ?? (repeats ? 2.5 : 1.2)) * RATE); i > 0; i--) { if (repeats) at(foe, 0); else foe.awake = true; one.update(1 / RATE, eye, flat, 0); }
    const count = Math.max(6, Math.round(seconds * RATE)), step = seconds / count, seam = repeats ? Math.min(count - 1, Math.round(SEAM * RATE)) : 0;
    const turns = joints.map(() => [] as THREE.Quaternion[]), places = joints.map(() => [] as THREE.Vector3[]), sizes = joints.map(() => [] as THREE.Vector3[]);
    for (let key = 0; key <= count + seam; key++) {
      at(foe, key * step);
      one.update(key ? step : 1e-4, eye, flat, 0);
      joints.forEach((joint, i) => {
        const bone = one.bones[joint.name], place = bone.position.clone();
        // Falling lets the whole of it down.
        if (!joint.parent) place.y += one.group.position.y / scale;
        turns[i].push(bone.quaternion.clone()); places[i].push(place.multiplyScalar(scale)); sizes[i].push(bone.scale.clone());
      });
    }
    one.leave();
    // The first moments fade in from what would have followed the last one.
    for (let key = 0; key < seam; key++) {
      const share = 1 - key / seam;
      joints.forEach((_, i) => { turns[i][key].slerp(turns[i][count + key], share); places[i][key].lerp(places[i][count + key], share); sizes[i][key].lerp(sizes[i][count + key], share); });
    }
    const times = Array.from({ length: count + 1 }, (_, key) => key * step), whole = <T,>(all: T[]) => repeats ? [...all.slice(0, count), all[0]] : all.slice(0, count + 1);
    const tracks: THREE.KeyframeTrack[] = [];
    joints.forEach((_, i) => {
      const turn = whole(turns[i]), place = whole(places[i]), size = whole(sizes[i]), still = <T,>(all: T[], same: (a: T, b: T) => boolean) => all.every((one) => same(one, all[0]));
      // A bone that keeps still needs one key instead of all of them, and none where that is how it always is.
      if (still(turn, (a, b) => a.angleTo(b) < 0.002)) tracks.push(new THREE.QuaternionKeyframeTrack(`${bones[i].uuid}.quaternion`, [0], turn[0].toArray()));
      else tracks.push(new THREE.QuaternionKeyframeTrack(`${bones[i].uuid}.quaternion`, times, turn.flatMap((one) => one.toArray())));
      if (!still(place, (a, b) => a.distanceTo(b) < 5e-4 * scale)) tracks.push(new THREE.VectorKeyframeTrack(`${bones[i].uuid}.position`, times, place.flatMap((one) => one.toArray())));
      else if (place[0].distanceTo(bones[i].position) > 5e-4 * scale) tracks.push(new THREE.VectorKeyframeTrack(`${bones[i].uuid}.position`, [0], place[0].toArray()));
      if (!still(size, (a, b) => a.distanceTo(b) < 2e-3)) tracks.push(new THREE.VectorKeyframeTrack(`${bones[i].uuid}.scale`, times, size.flatMap((one) => one.toArray())));
      else if (size[0].distanceTo(new THREE.Vector3(1, 1, 1)) > 2e-3) tracks.push(new THREE.VectorKeyframeTrack(`${bones[i].uuid}.scale`, [0], size[0].toArray()));
    });
    return new THREE.AnimationClip(name, seconds, tracks);
  });
  return { clips, root, bones, speeds };
}
