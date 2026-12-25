import { clothesParts } from "./clothes";
import { headParts } from "./head";
import type { Look } from "./look";
import { mesh } from "./sculpt";
import { JOINT_NAMES, lit, mix, type Part } from "./skeleton";

export const partsOf = (look: Look): Part[] => [...headParts(look), ...clothesParts(look)];

/** A person as plain numbers, ready to hand from a worker to the page. */
export interface Figure {
  position: Float32Array; normal: Float32Array; color: Float32Array; stuff: Float32Array;
  skinIndex: Uint16Array; skinWeight: Float32Array; index: Uint32Array;
}

/** A body and its clothes before they get their colours. People of the same shape share one. */
export interface Shaped extends Omit<Figure, "color"> {
  /** How much light reaches each point, from 0 to 1. */
  open: Float32Array;
  /** Where each part's points begin, and where the last one ends. */
  starts: number[];
}

/** Model a person: one mesh with bone weights and soft shading in its folds. `coarse` above 1 saves triangles. */
export function sculptShape(look: Look, coarse = 1): Shaped {
  const list = partsOf(look), position: number[] = [], normal: number[] = [], open: number[] = [], stuff: number[] = [], index: number[] = [];
  const skinIndex: number[] = [], skinWeight: number[] = [], starts = [0], solid = list.filter((part) => !part.flat);
  const nearest = (x: number, y: number, z: number) => {
    let best = 1;
    for (const { shape, low, high } of solid) {
      const gap = Math.max(low[0] - x, x - high[0], low[1] - y, y - high[1], low[2] - z, z - high[2]);
      if (gap < best) best = Math.min(best, shape(x, y, z));
    }
    return best;
  };
  for (const part of list) {
    const clay = mesh(part.shape, part.low, part.high, part.cell * coarse), start = position.length / 3;
    for (let i = 0; i < clay.positions.length; i += 3) {
      const x = clay.positions[i], y = clay.positions[i + 1], z = clay.positions[i + 2];
      const nx = clay.normals[i], ny = clay.normals[i + 1], nz = clay.normals[i + 2];
      position.push(x, y, z);
      normal.push(nx, ny, nz);
      let light = 0;
      for (const [reach, share] of [[0.018, 0.40], [0.05, 0.35], [0.11, 0.25]]) light += share * Math.min(1, Math.max(0, nearest(x + nx * reach, y + ny * reach, z + nz * reach) / reach));
      open.push(mix(0.36, 1, Math.min(1, light * 1.12)));
      stuff.push(part.paint(x, y, z)[1]);
      const bones = part.bones(x, y, z).filter(([, weight]) => weight > 0.002).sort((a, b) => b[1] - a[1]).slice(0, 4), total = bones.reduce((sum, [, weight]) => sum + weight, 0) || 1;
      for (let k = 0; k < 4; k++) {
        skinIndex.push(bones[k] ? JOINT_NAMES.indexOf(bones[k][0]) : 0);
        skinWeight.push(bones[k] ? bones[k][1] / total : 0);
      }
    }
    for (const value of clay.indices) index.push(value + start);
    starts.push(position.length / 3);
  }
  return {
    position: Float32Array.from(position), normal: Float32Array.from(normal), open: Float32Array.from(open), stuff: Float32Array.from(stuff),
    skinIndex: Uint16Array.from(skinIndex), skinWeight: Float32Array.from(skinWeight), index: Uint32Array.from(index), starts,
  };
}

/** The colours of one person's body and clothes, for a shape modelled from a look with the same `shapeOf`. */
export function dye(shape: Pick<Shaped, "position" | "open" | "starts">, look: Look): Float32Array {
  const { position, open, starts } = shape, color = new Float32Array(position.length);
  partsOf(look).forEach((part, k) => {
    for (let i = starts[k]; i < starts[k + 1]; i++) color.set(lit(part.paint(position[i * 3], position[i * 3 + 1], position[i * 3 + 2])[0], open[i]), i * 3);
  });
  return color;
}

/** One person in one go. */
export function sculptFigure(look: Look, coarse = 1): Figure {
  const { position, normal, stuff, skinIndex, skinWeight, index, ...rest } = sculptShape(look, coarse);
  return { position, normal, stuff, skinIndex, skinWeight, index, color: dye({ position, ...rest }, look) };
}
