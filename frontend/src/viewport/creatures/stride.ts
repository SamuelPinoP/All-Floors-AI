import * as THREE from "three";
import type { Body, Limb } from "./beast";

const mix = THREE.MathUtils.lerp;
export const ease = (from: number, to: number, value: number) => THREE.MathUtils.smoothstep(value, from, to);

/** How a body on many legs goes at a speed in metres per second, for legs `long` metres long. */
export function gait(speed: number, long: number) {
  // The same numbers for a mouse and an elephant: how fast it goes next to how far its legs swing by themselves.
  const quick = speed / Math.sqrt(9.8 * long), trots = ease(0.45, 0.85, quick), runs = ease(1.25, 1.9, quick);
  const swing = Math.sqrt(long / 0.5), cycle = mix(mix(mix(1.25, 0.74, Math.min(1, quick / 0.6)), 0.52, trots), 0.40, runs) * swing;
  return { cycle, trots, runs, moves: ease(0.02, 0.14, quick), contact: mix(mix(0.66, 0.46, trots), 0.30, runs), lift: long * mix(mix(0.16, 0.22, trots), 0.34, runs) };
}
export type Gait = ReturnType<typeof gait>;

/** When in the round a leg steps. */
export const turnOf = ({ steps: [walk, trot, run] }: Limb, { trots, runs }: Gait) => mix(mix(walk, trot, trots), run, runs);

/** Where a foot is next to where it stands: ahead, up, how far its heel is off the ground, and whether it carries. */
export function footfall(phase: number, { cycle, contact, lift, moves }: Gait, speed: number) {
  const p = phase - Math.floor(phase), reach = speed * cycle * contact;
  if (p < contact) {
    const t = p / contact;
    return { ahead: reach * (0.5 - t), up: 0, heel: 0.55 * ease(0.62, 1, t) * moves, down: true };
  }
  const t = (p - contact) / (1 - contact);
  return { ahead: reach * (-0.5 + ease(0, 1, t)), up: lift * Math.sin(Math.PI * Math.pow(t, 0.8)) * moves, heel: (0.55 * (1 - t) + 1.15 * Math.sin(Math.PI * Math.min(1, t * 1.1))) * moves * (1 - t * 0.35), down: false };
}

const A = new THREE.Vector3(), B = new THREE.Vector3(), N = new THREE.Vector3(), M = new THREE.Matrix4(), K = new THREE.Matrix4(), T = new THREE.Vector3(), U = new THREE.Vector3(), V = new THREE.Vector3();
/** The turn that brings one direction and the plane it bends in to another. */
function turned(from: THREE.Vector3, plane: THREE.Vector3, to: THREE.Vector3, after: THREE.Vector3): THREE.Quaternion {
  const basis = (into: THREE.Matrix4, along: THREE.Vector3, over: THREE.Vector3) => { const x = along.clone().normalize(), z = new THREE.Vector3().crossVectors(x, over).normalize(), y = new THREE.Vector3().crossVectors(z, x); return into.makeBasis(x, y, z); };
  return new THREE.Quaternion().setFromRotationMatrix(basis(M, to, after).multiply(basis(K, from, plane).transpose()));
}

/**
 * Bends two bones so that their end comes to `target`, which is given in the frame that the upper bone hangs in.
 * `rest` holds where the three joints are while the creature stands. Gives both turns in that frame.
 */
export function bend(rest: readonly [THREE.Vector3, THREE.Vector3, THREE.Vector3], from: THREE.Vector3, target: THREE.Vector3): [THREE.Quaternion, THREE.Quaternion] {
  A.subVectors(rest[1], rest[0]); B.subVectors(rest[2], rest[1]); N.crossVectors(A, B);
  const a = A.length(), b = B.length();
  if (N.lengthSq() < 1e-8) N.set(1, 0, 0);
  N.normalize();
  T.subVectors(target, from);
  const far = THREE.MathUtils.clamp(T.length(), Math.abs(a - b) + 0.02 * (a + b), (a + b) * 0.998), along = T.clone().normalize();
  const plane = N.clone().addScaledVector(along, -N.dot(along));
  if (plane.lengthSq() < 1e-6) plane.set(1, 0, 0);
  plane.normalize();
  const angle = Math.acos(THREE.MathUtils.clamp((a * a + far * far - b * b) / (2 * a * far), -1, 1));
  // The joint in the middle stays on the side that it bends to.
  U.copy(along).applyAxisAngle(plane, -angle).multiplyScalar(a);
  V.copy(along).multiplyScalar(far).sub(U);
  return [turned(A, N, U, plane), turned(B, N, V, plane)];
}

/** Where each joint of a body is, by its name. */
export const placed = (body: Pick<Body, "joints">) => Object.fromEntries(body.joints.map(({ name, at }) => [name, new THREE.Vector3(...at)]));
