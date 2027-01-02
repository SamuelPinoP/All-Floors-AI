import type { SceneObject } from "../../types";
import { dice } from "../buildings/plan";

export type Car = "sedan" | "hatch" | "suv" | "coupe" | "van";
/** The cars that somebody can pick from, as `cars.py` names them. */
export const CARS: ReadonlyArray<{ value: Car; label: string }> = [
  { value: "sedan", label: "Sedan" }, { value: "hatch", label: "Small car" }, { value: "suv", label: "Off-roader" }, { value: "coupe", label: "Sports car" }, { value: "van", label: "Van" },
];

/** Which car somebody picked, or the one that its seed makes. */
export function carIn({ car, seed, type }: Record<string, unknown>): Car {
  const picked = CARS.find(({ value }) => value === car)?.value, pick = dice(Math.trunc(Number(seed) || 1) + 1).roll();
  return picked ?? (type === "van" ? "van" : pick < 0.32 ? "sedan" : pick < 0.62 ? "hatch" : pick < 0.92 ? "suv" : "coupe");
}

/** Which car a thing is, or null for anything else. */
export const carOf = ({ asset, material }: Pick<SceneObject, "asset" | "material">): Car | null =>
  asset?.archetype !== "vehicle" || asset.custom_mesh || material ? null : carIn(asset.params);
