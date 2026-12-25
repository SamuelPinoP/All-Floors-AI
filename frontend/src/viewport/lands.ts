import type { JoinedFloor, Preview } from "../types";

/** One kind of land in a world: the world's own, or that of a floor that was brought into it. */
export interface Land {
  theme: string;
  preset: string;
  seed: number;
  size: number;
  relief: number;
  /** How far it is turned, in radians. */
  yaw: number;
  /** A place on this land, as a place in the world. A floor's middle is somewhere else, and it may be turned. */
  out: (x: number, z: number) => [number, number];
  /** Whether a place in the world is on this land. */
  holds: (x: number, z: number) => boolean;
}

/** Metres from a floor's edge to where its ground takes over from the master's. It is a little outside, so that the foot of its slopes is its own. */
export const SEAM_M = -12;

/** Metres from the edge of a floor, positive inside it. */
export const insideFloor = ({ x, z, size_m }: Pick<JoinedFloor, "x" | "z" | "size_m">, px: number, pz: number) =>
  size_m / 2 - Math.max(Math.abs(px - x), Math.abs(pz - z));

const QUARTERS = [[1, 0], [0, 1], [-1, 0], [0, -1]];

/** The world's own land first, then the land of each floor in it. */
export function landsOf({ theme, terrain, floors = [] }: Pick<Preview, "theme" | "terrain" | "floors">): Land[] {
  const own: Land = {
    theme, preset: terrain.preset, seed: terrain.seed, size: terrain.size_m, relief: terrain.relief_m, yaw: 0,
    out: (x, z) => [x, z], holds: (x, z) => !floors.some((floor) => insideFloor(floor, x, z) > SEAM_M),
  };
  return [own, ...floors.map((floor): Land => {
    const [cos, sin] = QUARTERS[floor.turn % 4];
    return {
      theme: floor.theme, preset: floor.preset, seed: floor.seed, size: floor.size_m, relief: floor.relief_m ?? terrain.relief_m, yaw: (floor.turn % 4) * Math.PI / 2,
      out: (x, z) => [floor.x + x * cos + z * sin, floor.z - x * sin + z * cos],
      holds: (x, z) => insideFloor(floor, x, z) > SEAM_M,
    };
  })];
}
