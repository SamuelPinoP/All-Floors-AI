import * as THREE from "three";
import { stride } from "./gait";
import { MODEL, Person, type Motion, type Rig, type Worn } from "./person";

/** Everything a person can do in a file of their own. A clip repeats without a jump. */
export const CLIPS = {
  Stand: { seconds: 6, motion: {} },
  Walk: { speed: 1.3, motion: {} },
  Run: { speed: 4.2, motion: {} },
  Talk: { seconds: 6, motion: { doing: "talk", speaking: true } },
  Wave: { seconds: 2, motion: { doing: "wave" } },
  Sit: { seconds: 6, motion: { doing: "sit", seat: 0.45 } },
} satisfies Record<string, { seconds?: number; speed?: number; motion: Partial<Motion> }>;
export type ClipName = keyof typeof CLIPS;

const RATE = 24;
/** Seconds at the start of a clip that are blended with what comes after its end. */
const SEAM = 0.5;

/** Somebody with a skeleton and clips to play on it, for a file. They face +z, like everything else in a world. */
export function animated(rig: Rig, worn: readonly Worn[], names: readonly ClipName[], title: (name: ClipName) => string = (name) => name): { group: THREE.Group; clips: THREE.AnimationClip[] } {
  const person = new Person(rig), { joints } = person;
  person.group.rotation.y = Math.PI;
  person.wear(worn, false);
  const clips = names.map((name) => {
    const clip = CLIPS[name] as { seconds?: number; speed?: number; motion: Partial<Motion> }, speed = clip.speed ?? 0;
    const motion: Motion = { height: 0, ...clip.motion, speed }, seconds = clip.seconds ?? stride(speed / (person.height / MODEL)).cycle * 2;
    // In step from the start, and past the moment in which one thing turns into another.
    for (let i = 0; i < 90; i++) person.animate(1 / 30, motion, () => 0);
    const count = Math.max(8, Math.round(seconds * RATE)), seam = Math.min(count - 1, Math.round(SEAM * RATE)), step = seconds / count;
    const turns = joints.map(() => [] as THREE.Quaternion[]), places: THREE.Vector3[] = [];
    for (let key = 0; key < count + seam; key++) {
      joints.forEach(({ quaternion }, i) => turns[i].push(quaternion.clone()));
      places.push(joints[0].position.clone());
      person.animate(step, motion, () => 0);
    }
    // The first moments fade in from what would have followed the last one, so the end runs on into the start.
    for (let key = 0; key < seam; key++) {
      const share = 1 - key / seam;
      for (const turn of turns) turn[key].slerp(turn[count + key], share);
      places[key].lerp(places[count + key], share);
    }
    const times = Array.from({ length: count + 1 }, (_, key) => key * step), round = <T,>(list: T[]) => [...list.slice(0, count), list[0]];
    const tracks: THREE.KeyframeTrack[] = [new THREE.VectorKeyframeTrack(`${joints[0].uuid}.position`, times, round(places).flatMap((place) => place.toArray()))];
    joints.forEach((joint, i) => {
      const [first] = turns[i], still = turns[i].every((turn) => turn.angleTo(first) < 0.002);
      // A joint that keeps still needs one key instead of all of them.
      if (still) tracks.push(new THREE.QuaternionKeyframeTrack(`${joint.uuid}.quaternion`, [0], first.toArray()));
      else tracks.push(new THREE.QuaternionKeyframeTrack(`${joint.uuid}.quaternion`, times, round(turns[i]).flatMap((turn) => turn.toArray())));
    });
    return new THREE.AnimationClip(title(name), seconds, tracks);
  });
  // They are in the pose of their first clip when the file opens.
  if (names.length) for (let i = 0; i < 90; i++) person.animate(1 / 30, { height: 0, speed: 0, ...CLIPS[names[0]].motion }, () => 0);
  const group = new THREE.Group();
  group.add(person.group);
  return { group, clips };
}
