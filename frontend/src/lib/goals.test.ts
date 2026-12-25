import { expect, it } from "vitest";
import type { Preview, SceneObject } from "../types";
import { goalsOf } from "./goals";

it("offers the landmark first, then buildings, and no other plants", () => {
  const thing = (id: string, kind: string) => ({ id, kind }) as SceneObject;
  const preview = {
    objects: [thing("pine", "tree"), thing("crate", "prop"), thing("cabin", "building"), thing("oak", "tree")],
    landmark: { object_id: "oak" },
  } as unknown as Preview;
  expect(goalsOf(preview).map(({ id }) => id)).toEqual(["oak", "cabin", "crate"]);
  expect(goalsOf({ ...preview, landmark: undefined }).map(({ id }) => id)).toEqual(["cabin", "crate"]);
});
