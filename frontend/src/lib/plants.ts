import type { FoliageSettings } from "../types";

export const PLANTS: ReadonlyArray<{ value: FoliageSettings["species"]; label: string }> = [
  { value: "pine", label: "Pine" },
  { value: "broadleaf", label: "Broadleaf tree" },
  { value: "shrub", label: "Shrub" },
  { value: "grass", label: "Grass" },
  { value: "moss", label: "Moss" },
];
