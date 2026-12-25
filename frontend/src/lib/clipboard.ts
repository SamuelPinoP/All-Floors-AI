import type { Project, SceneObject } from "../types";
import type { EditCommand } from "./edits";

type Ground = (x: number, z: number) => number;

/** Copied objects: which world they are in, where they stand around their middle, and how high above the ground. */
export interface Copied { project: string; things: Array<{ id: string; dx: number; dz: number; lift: number }> }

const middle = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2;
const round = (value: number) => Number(value.toFixed(3));

export function copyOf(project: Project, objects: SceneObject[], ground: Ground): Copied {
  const x = middle(objects.map((object) => object.position[0])), z = middle(objects.map((object) => object.position[2]));
  return {
    project: project.id,
    things: objects.map(({ id, position }) => ({ id, dx: position[0] - x, dz: position[2] - z, lift: position[1] - ground(position[0], position[2]) })),
  };
}

/** Commands that put copies around a spot, in this world or another. They stay inside it. */
export function pasteEdits({ project, things }: Copied, into: string, [x, z]: [number, number], ground: Ground, half: number): EditCommand[] {
  const keep = (value: number) => Math.min(half - 1, Math.max(1 - half, value));
  return things.map(({ id, dx, dz, lift }) => {
    const at: [number, number] = [keep(x + dx), keep(z + dz)];
    return {
      type: "duplicate_object", object_id: id, position: [round(at[0]), round(ground(...at) + lift), round(at[1])],
      ...(project === into ? {} : { from_project: project }),
    };
  });
}

/** Commands that put objects down on the ground, for those that float or are buried. */
export function groundEdits(objects: SceneObject[], ground: Ground): EditCommand[] {
  return objects.flatMap(({ id, position: [x, y, z] }) => {
    const level = ground(x, z);
    return Math.abs(level - y) < 0.01 ? [] : [{ type: "move_object", object_id: id, position: [x, round(level), z] }];
  });
}
