import * as THREE from "three";

/** One joint of a growing tree. `tips` counts the twig ends that hang from it, itself included when it is one. */
export interface Joint { at: THREE.Vector3; parent: number; children: number[]; tips: number; thick: number }
/** A round mass of leaves that branches grow towards. */
export interface Mass { at: THREE.Vector3; size: number }

/** How far the nearest mass's middle is from a place: 0 in its middle, 1 at its edge. */
export const depthIn = (masses: Mass[], at: THREE.Vector3) => Math.min(...masses.map((mass) => at.distanceTo(mass.at) / mass.size));

/**
 * Grows branches from `root` until they reach all of the crown.
 *
 * The leaders come first: the few main limbs, as places they lead through. `leaves` says after how many places of the first one
 * each of them leaves it, or they all start at the root. Buds are scattered through the masses. Each step every bud pulls the nearest branch a little
 * closer and is used up when it's reached, so branches fork where there is room for two and never
 * cross where there is none, as on a real tree.
 */
export function growCrown(root: THREE.Vector3, leaders: THREE.Vector3[][], masses: Mass[], random: () => number, { buds, step, reach, close, stem }: { buds: number; step: number; reach: number; close: number; stem: [number, number] }, leaves: number[] = []): Joint[] {
  const joints: Joint[] = [{ at: root.clone(), parent: -1, children: [], tips: 0, thick: 0 }], room = masses.reduce((sum, mass) => sum + mass.size ** 3, 0);
  const left = masses.flatMap((mass) => Array.from({ length: Math.max(3, Math.round(buds * mass.size ** 3 / room)) }, () => {
    const y = random() * 2 - 1, turn = random() * Math.PI * 2, flat = Math.sqrt(1 - y * y), out = mass.size * random() ** 0.42;
    return { at: new THREE.Vector3(Math.cos(turn) * flat, y, Math.sin(turn) * flat).multiplyScalar(out).add(mass.at), near: 0, away: Infinity };
  }));
  for (const bud of left) bud.away = bud.at.distanceTo(root);
  const add = (parent: number, at: THREE.Vector3) => {
    const index = joints.length;
    joints.push({ at, parent, children: [], tips: 0, thick: 0 });
    joints[parent].children.push(index);
    for (let i = left.length - 1; i >= 0; i--) {
      const away = left[i].at.distanceTo(at);
      if (away < close) left.splice(i, 1);
      else if (away < left[i].away) { left[i].away = away; left[i].near = index; }
    }
    return index;
  };
  leaders.forEach((leader, i) => leader.reduce(add, leaves[i] ?? 0));
  for (let round = 0; round < 60 && left.length; round++) {
    const pulls = new Map<number, THREE.Vector3>();
    for (const bud of left) if (bud.away < reach) {
      const pull = pulls.get(bud.near) ?? new THREE.Vector3();
      pulls.set(bud.near, pull.add(bud.at.clone().sub(joints[bud.near].at).normalize()));
    }
    if (!pulls.size) {
      // Nothing in reach yet: go towards the closest bud.
      const next = left.reduce((best, bud) => (bud.away < best.away ? bud : best));
      pulls.set(next.near, next.at.clone().sub(joints[next.near].at).normalize());
    }
    for (const [index, pull] of pulls) {
      const joint = joints[index], before = joint.parent < 0 ? new THREE.Vector3(0, 1, 0) : joint.at.clone().sub(joints[joint.parent].at).normalize();
      if (joint.children.length > 2) continue;
      // Wood is stiff and grows towards the light.
      const way = pull.normalize().addScaledVector(before, 0.55).add(new THREE.Vector3((random() - 0.5) * 0.5, 0.10 + (random() - 0.5) * 0.4, (random() - 0.5) * 0.5)).normalize();
      if (joint.children.some((child) => joints[child].at.clone().sub(joint.at).normalize().dot(way) > 0.94)) {
        // Two branches that would lie on each other: the bud between them is as good as reached.
        for (let i = left.length - 1; i >= 0; i--) if (left[i].near === index) left.splice(i, 1);
        continue;
      }
      add(index, joint.at.clone().addScaledVector(way, step));
    }
  }
  for (let i = joints.length - 1; i >= 0; i--) {
    const joint = joints[i];
    joint.tips = joint.children.length ? joint.children.reduce((sum, child) => sum + joints[child].tips, 0) : 1;
  }
  const all = joints[0].tips;
  for (const joint of joints) joint.thick = stem[1] + (stem[0] - stem[1]) * ((joint.tips - 1) / Math.max(1, all - 1)) ** 0.62;
  // Take the kinks out of the branches; joints keep their order.
  for (let pass = 0; pass < 2; pass++) {
    const smooth = joints.map((joint) => {
      if (joint.parent < 0 || !joint.children.length) return joint.at.clone();
      const next = joints[joint.children.reduce((best, child) => (joints[child].tips > joints[best].tips ? child : best))];
      return joint.at.clone().multiplyScalar(2).add(joints[joint.parent].at).add(next.at).multiplyScalar(0.25);
    });
    joints.forEach((joint, i) => joint.at.copy(smooth[i]));
  }
  return joints;
}

/** Each branch as its joints from where it leaves its parent to its end, thickest first. */
export function branchesOf(joints: Joint[]): number[][] {
  const branches: number[][] = [], starts: [number, number][] = [[-1, 0]];
  while (starts.length) {
    const [from, first] = starts.shift()!, branch = from < 0 ? [first] : [from, first];
    for (let at = first; joints[at].children.length;) {
      const next = joints[at].children.reduce((best, child) => (joints[child].tips > joints[best].tips ? child : best));
      for (const child of joints[at].children) if (child !== next) starts.push([at, child]);
      branch.push(at = next);
    }
    if (branch.length > 1) branches.push(branch);
  }
  // The one that goes on from the root stays first.
  const [first, ...rest] = branches;
  return [first, ...rest.sort((a, b) => joints[b[1]].thick - joints[a[1]].thick)];
}
