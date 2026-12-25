import type { EditCommand } from "../lib/edits";
import type { SceneObject } from "../types";

/** Where one object stands, how large it is, and which way it faces. */
export interface Pose {
  id: string;
  position: [number, number, number];
  size: [number, number, number];
  rotation_y: number;
}

type Ground = (x: number, z: number) => number;
type Triple = [number, number, number];

const FULL_TURN = Math.PI * 2;
/** The sizes the backend accepts, in metres. */
const SMALLEST = 0.1, LARGEST = 260;
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const round = (value: number) => Number(value.toFixed(3));

export function poseOf({ id, position, size, rotation_y }: SceneObject): Pose {
  return { id, position: [...position] as Triple, size: [...size] as Triple, rotation_y };
}

/** Keeps a pose's footprint on a terrain that reaches `half` metres from its middle. */
function kept(pose: Pose, half: number): Pose {
  const [w, , d] = pose.size;
  return { ...pose, position: [
    clamp(pose.position[0], w / 2 - half, half - w / 2), pose.position[1], clamp(pose.position[2], d / 2 - half, half - d / 2),
  ] };
}

/**
 * Moves poses together. They follow the ground and keep their height above it, and `up` lifts them.
 * The whole group stops when one of them reaches the edge of the terrain.
 */
export function moved(from: Pose[], [x, up, z]: Triple, ground: Ground, half: number): Pose[] {
  const limit = (wanted: number, axis: 0 | 2) => from.reduce((by, pose) => {
    const room = half - pose.size[axis] / 2;
    return clamp(by, -room - pose.position[axis], room - pose.position[axis]);
  }, wanted);
  const dx = limit(x, 0), dz = limit(z, 2);
  return from.map((pose) => {
    const [px, py, pz] = pose.position;
    return { ...pose, position: [px + dx, ground(px + dx, pz + dz) + py - ground(px, pz) + up, pz + dz] };
  });
}

/** Turns poses around a point, each one along with it. */
export function turned(from: Pose[], [cx, cz]: [number, number], angle: number, ground: Ground, half: number): Pose[] {
  const cos = Math.cos(angle), sin = Math.sin(angle);
  return from.map((pose) => {
    const [px, py, pz] = pose.position, dx = px - cx, dz = pz - cz;
    const next = kept({ ...pose, position: [cx + dx * cos + dz * sin, 0, cz - dx * sin + dz * cos],
      rotation_y: (pose.rotation_y + angle) % FULL_TURN }, half);
    const [x, , z] = next.position;
    return { ...next, position: [x, ground(x, z) + py - ground(px, pz), z] };
  });
}

/** Resizes poses and the space between them. `factor` follows each object's own width, height and depth. */
export function resized(from: Pose[], [cx, cz]: [number, number], factor: Triple, ground: Ground, half: number): Pose[] {
  return from.map((pose) => {
    const [px, py, pz] = pose.position;
    const next = kept({ ...pose, position: [cx + (px - cx) * factor[0], 0, cz + (pz - cz) * factor[2]],
      size: pose.size.map((value, axis) => clamp(value * factor[axis], SMALLEST, LARGEST)) as Triple }, half);
    const [x, , z] = next.position;
    return { ...next, position: [x, ground(x, z) + py - ground(px, pz), z] };
  });
}

/** The changes that take the world from one set of poses to another. Sent together, they are one undo step. */
export function poseEdits(from: Pose[], to: Pose[]): EditCommand[] {
  return to.flatMap((pose, index): EditCommand[] => {
    const was = from[index];
    const differs = (a: number[], b: number[]) => a.some((value, axis) => Math.abs(value - b[axis]) > 0.0005);
    const place = { object_id: pose.id, position: pose.position.map(round), rotation_y: Number(pose.rotation_y.toFixed(5)) };
    if (differs(pose.size, was.size)) return [{ type: "update_object", ...place, size: pose.size.map(round) }];
    if (differs(pose.position, was.position) || differs([pose.rotation_y], [was.rotation_y])) return [{ type: "move_object", ...place }];
    return [];
  });
}

/** Commands that copy objects beside themselves, as a group. */
export function copyEdits(objects: SceneObject[], ground: Ground, half: number): EditCommand[] {
  const left = Math.min(...objects.map((object) => object.position[0] - object.size[0] / 2));
  const right = Math.max(...objects.map((object) => object.position[0] + object.size[0] / 2));
  const by = right - left + 1, from = objects.map(poseOf);
  const beside = moved(from, [right + by > half ? -by : by, 0, 0], ground, half);
  return beside.map((pose) => ({ type: "duplicate_object", object_id: pose.id, position: pose.position.map(round) }));
}

/** Where a ray first meets the ground, or null when it misses the terrain. */
export function groundPoint(origin: Triple, direction: Triple, ground: Ground, size: number): Triple | null {
  const step = size / 400, half = size / 2;
  const at = (t: number): Triple => [0, 1, 2].map((axis) => origin[axis] + direction[axis] * t) as Triple;
  const above = (t: number) => { const [x, y, z] = at(t); return y - ground(x, z); };
  for (let far = step; far < size * 6; far += step) {
    if (above(far) > 0) continue;
    let near = far - step;
    for (let i = 0; i < 12; i++) {
      const middle = (near + far) / 2;
      if (above(middle) > 0) near = middle; else far = middle;
    }
    const point = at(far);
    return Math.abs(point[0]) <= half && Math.abs(point[2]) <= half ? point : null;
  }
  return null;
}
