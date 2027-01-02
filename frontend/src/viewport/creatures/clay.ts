/** Creatures are modelled like clay: lumps of muscle on bones, pressed together with soft joins, and then given a skin. */

export type V3 = [number, number, number];

/** One lump: round at both ends, as thick as `ra` at `a` and `rb` at `b`. */
export interface Lump {
  /** The joint it moves with. */
  bone: string;
  a: V3;
  b: V3;
  ra: number;
  rb: number;
  /** How softly it runs into what is there already, in metres. */
  soft: number;
  /** How wide it is next to how tall, from side to side. */
  wide: number;
  /** It's at one side only. Everything else is at both. */
  single?: boolean;
  /** Takes clay away instead of adding some. */
  cut: boolean;
  /** What the skin over it is like. */
  skin: Skin;
  /** Which way hair, scales and grain run. Along the lump unless it says something else. */
  way: V3;
}

/** The skin over a lump, which runs over into its neighbours' like the clay does. */
export interface Skin {
  color: V3;
  /** Metres of hair. */
  hair: number;
  /** How rough, from 0 (wet) to 1. */
  rough: number;
  /** How much the pattern of its kind shows: scales, bark, wrinkles. */
  relief: number;
  /** How large that pattern is, in metres. */
  grain: number;
  /** How much it shines by itself. */
  glow: number;
  /** How much of the coat's marks it shows. */
  mark: number;
}

export interface Hide {
  /** Three numbers for each corner. */
  position: Float32Array;
  normal: Float32Array;
  /** The way hair and scales run. */
  way: Float32Array;
  /** Colour, and how much light reaches into the fold there. */
  color: Float32Array;
  /** Hair in metres, roughness, relief, grain. */
  coat: Float32Array;
  glow: Float32Array;
  skinIndex: Uint16Array;
  skinWeight: Float32Array;
  index: Uint32Array;
}

const clamp = (value: number, low: number, high: number) => (value < low ? low : value > high ? high : value);

/** The distance to a lump, negative inside. */
function away(lump: Lump, along: number, y: number, z: number): number {
  // What it holds in one hand isn't in the other.
  const { a, b, ra, rb, wide } = lump, x = lump.single ? along : Math.abs(along), squeeze = wide === 1 ? 1 : wide;
  // Its width is measured from its own middle line.
  const px = (x - a[0]) / squeeze, py = y - a[1], pz = z - a[2], bx = (b[0] - a[0]) / squeeze, by = b[1] - a[1], bz = b[2] - a[2];
  const long = bx * bx + by * by + bz * bz, t = long < 1e-9 ? 0 : clamp((px * bx + py * by + pz * bz) / long, 0, 1);
  const dx = px - bx * t, dy = py - by * t, dz = pz - bz * t, far = Math.sqrt(dx * dx + dy * dy + dz * dz);
  return (far - (ra + (rb - ra) * t)) * Math.min(1, squeeze);
}

/** All lumps together. Both sides are alike: what stands at the left is at the right too. */
export class Clay {
  constructor(readonly lumps: readonly Lump[], private bones: readonly string[]) {}

  /** The distance to the skin. */
  at(x: number, y: number, z: number, near: readonly Lump[] = this.lumps): number {
    let d = 1e3;
    for (const lump of near) {
      const next = away(lump, x, y, z), { soft } = lump;
      if (lump.cut) {
        const h = Math.max(soft - Math.abs(d + next), 0) / soft;
        d = Math.max(d, -next) + h * h * soft * 0.25;
      } else {
        const h = Math.max(soft - Math.abs(d - next), 0) / soft;
        d = Math.min(d, next) - h * h * soft * 0.25;
      }
    }
    return d;
  }

  /** The lumps that matter within `reach` of a place. */
  near(x: number, y: number, z: number, reach: number): Lump[] {
    const far = this.lumps.map((lump) => away(lump, x, y, z));
    let least = Infinity;
    this.lumps.forEach((lump, i) => { if (!lump.cut) least = Math.min(least, far[i]); });
    return this.lumps.filter((lump, i) => far[i] < Math.max(least, 0) + 2 * reach + lump.soft * 1.5);
  }

  /** What the skin is like at a place, and which joints hold it. */
  skin(x: number, y: number, z: number, near: readonly Lump[] = this.lumps) {
    const held = new Map<string, number>(), look = { color: [0, 0, 0] as V3, hair: 0, rough: 0, relief: 0, grain: 0, glow: 0, mark: 0 }, way: V3 = [0, 0, 0];
    let all = 0;
    const far = near.map((lump) => (lump.cut ? Infinity : away(lump, x, y, z))), least = Math.min(...far);
    near.forEach((lump, i) => {
      const over = far[i] - least, reach = 0.005 + lump.soft * 0.75;
      if (over > reach) return;
      const share = (1 - over / reach) ** 2 + 1e-4, { skin } = lump;
      all += share;
      for (let c = 0; c < 3; c++) { look.color[c] += skin.color[c] * share; way[c] += lump.way[c] * share; }
      look.hair += skin.hair * share; look.rough += skin.rough * share; look.relief += skin.relief * share; look.grain += skin.grain * share; look.glow += skin.glow * share; look.mark += skin.mark * share;
      held.set(lump.bone, (held.get(lump.bone) ?? 0) + share);
    });
    for (let c = 0; c < 3; c++) look.color[c] /= all;
    look.hair /= all; look.rough /= all; look.relief /= all; look.grain /= all; look.glow /= all; look.mark /= all;
    if (x < 0) way[0] = -way[0];
    return { ...look, way, held };
  }

  /** The number of a joint. What belongs to one side is held by that side's. */
  private joint(name: string, x: number): number {
    const one = this.bones.indexOf(name);
    if (one >= 0) return one;
    return Math.max(0, this.bones.indexOf(`${name}${x < 0 ? "R" : "L"}`));
  }

  /**
   * The skin as a mesh of cells `cell` metres wide. `box` is the part to mesh, from its least to its most corner.
   * Meshes of neighbouring boxes lie on the same surface, so they meet without a seam. What lies in `skip` is left to another.
   */
  mesh(cell: number, box: readonly [V3, V3], skip?: readonly [V3, V3] | null, paint?: (at: V3, normal: V3, skin: ReturnType<Clay["skin"]>, shade: number) => void): Hide {
    const BLOCK = 6, [low, high] = box;
    const [nx, ny, nz] = low.map((from, i) => Math.ceil((high[i] - from) / cell / BLOCK) * BLOCK + 1) as V3, sx = nx, sxy = nx * ny;
    const field = new Float32Array(nx * ny * nz).fill(1), close = new Map<number, Lump[]>(), blocks: number[] = [];
    const radius = BLOCK * cell * 0.5 * Math.sqrt(3);
    // Only blocks that the skin may run through are looked at closely.
    for (let bz = 0; bz < nz - 1; bz += BLOCK) for (let by = 0; by < ny - 1; by += BLOCK) for (let bx = 0; bx < nx - 1; bx += BLOCK) {
      const cx = low[0] + (bx + BLOCK / 2) * cell, cy = low[1] + (by + BLOCK / 2) * cell, cz = low[2] + (bz + BLOCK / 2) * cell, d = this.at(cx, cy, cz);
      const through = Math.abs(d) < radius * 1.15 + cell, near = through ? this.near(cx, cy, cz, radius) : null;
      if (near) { blocks.push(bx, by, bz); close.set(bx + by * sx + bz * sxy, near); }
      for (let k = 0; k <= BLOCK; k++) for (let j = 0; j <= BLOCK; j++) for (let i = 0; i <= BLOCK; i++) {
        const at = bx + i + (by + j) * sx + (bz + k) * sxy;
        if (near) field[at] = this.at(low[0] + (bx + i) * cell, low[1] + (by + j) * cell, low[2] + (bz + k) * cell, near);
        else if (field[at] === 1) field[at] = d < 0 ? -1 : 1;
      }
    }
    // One corner in each cell that the skin runs through, at the middle of where it cuts the cell's edges.
    const corner = new Map<number, number>(), spot: number[] = [], index: number[] = [], from: Lump[][] = [];
    for (let b = 0; b < blocks.length; b += 3) {
      const [bx, by, bz] = [blocks[b], blocks[b + 1], blocks[b + 2]], near = close.get(bx + by * sx + bz * sxy)!;
      for (let k = 0; k < BLOCK; k++) for (let j = 0; j < BLOCK; j++) for (let i = 0; i < BLOCK; i++) {
        const x = bx + i, y = by + j, z = bz + k, at = x + y * sx + z * sxy;
        let inside = 0;
        for (let c = 0; c < 8; c++) if (field[at + (c & 1) + (c >> 1 & 1) * sx + (c >> 2) * sxy] < 0) inside++;
        if (inside === 0 || inside === 8) continue;
        if (skip && low[0] + x * cell > skip[0][0] && low[0] + (x + 1) * cell < skip[1][0] && low[1] + y * cell > skip[0][1] && low[1] + (y + 1) * cell < skip[1][1] && low[2] + z * cell > skip[0][2] && low[2] + (z + 1) * cell < skip[1][2]) continue;
        let px = 0, py = 0, pz = 0, cuts = 0;
        for (const [p, q] of EDGES) {
          const u = field[at + (p & 1) + (p >> 1 & 1) * sx + (p >> 2) * sxy], v = field[at + (q & 1) + (q >> 1 & 1) * sx + (q >> 2) * sxy];
          if (u < 0 === v < 0) continue;
          const t = u / (u - v);
          px += (p & 1) + ((q & 1) - (p & 1)) * t; py += (p >> 1 & 1) + ((q >> 1 & 1) - (p >> 1 & 1)) * t; pz += (p >> 2) + ((q >> 2) - (p >> 2)) * t;
          cuts++;
        }
        corner.set(at, spot.length / 3);
        from.push(near);
        spot.push(low[0] + (x + px / cuts) * cell, low[1] + (y + py / cuts) * cell, low[2] + (z + pz / cuts) * cell);
      }
    }
    for (const at of corner.keys()) {
      const here = field[at] < 0;
      for (const [along, u, v] of [[1, sx, sxy], [sx, sxy, 1], [sxy, 1, sx]]) {
        if (at + along >= field.length || field[at + along] < 0 === here) continue;
        const a = corner.get(at - u - v), b = corner.get(at - v), c = corner.get(at), d = corner.get(at - u);
        if (a === undefined || b === undefined || c === undefined || d === undefined) continue;
        if (here) index.push(a, b, c, a, c, d); else index.push(a, c, b, a, d, c);
      }
    }
    return this.dress(spot, index, from, cell, paint);
  }

  /** Moves each corner onto the skin, and gives it all that the skin is there. */
  private dress(spot: number[], index: number[], from: Lump[][], cell: number, paint?: Parameters<Clay["mesh"]>[3]): Hide {
    const many = spot.length / 3, hide: Hide = {
      position: new Float32Array(spot), normal: new Float32Array(many * 3), way: new Float32Array(many * 3), color: new Float32Array(many * 4), coat: new Float32Array(many * 4),
      glow: new Float32Array(many), skinIndex: new Uint16Array(many * 4), skinWeight: new Float32Array(many * 4), index: new Uint32Array(index),
    };
    const e = cell * 0.5;
    for (let i = 0; i < many; i++) {
      const near = from[i];
      let [x, y, z] = [spot[i * 3], spot[i * 3 + 1], spot[i * 3 + 2]], nx = 0, ny = 1, nz = 0;
      for (let turn = 0; turn < 2; turn++) {
        nx = this.at(x + e, y, z, near) - this.at(x - e, y, z, near); ny = this.at(x, y + e, z, near) - this.at(x, y - e, z, near); nz = this.at(x, y, z + e, near) - this.at(x, y, z - e, near);
        const long = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
        nx /= long; ny /= long; nz /= long;
        if (turn === 0) { const d = clamp(this.at(x, y, z, near), -cell, cell); x -= nx * d; y -= ny * d; z -= nz * d; }
      }
      // How far away the next skin is, on the way out: folds and armpits are dark.
      let shade = 1;
      for (const reach of [0.03, 0.08, 0.18]) shade -= 0.34 * clamp(1 - this.at(x + nx * reach, y + ny * reach, z + nz * reach) / reach, 0, 1);
      const skin = this.skin(x, y, z, near);
      paint?.([x, y, z], [nx, ny, nz], skin, shade);
      hide.position.set([x, y, z], i * 3);
      hide.normal.set([nx, ny, nz], i * 3);
      // Hair lies along the skin.
      const into = skin.way[0] * nx + skin.way[1] * ny + skin.way[2] * nz, [wx, wy, wz] = [skin.way[0] - nx * into, skin.way[1] - ny * into, skin.way[2] - nz * into], long = Math.sqrt(wx * wx + wy * wy + wz * wz) || 1;
      hide.way.set([wx / long, wy / long, wz / long], i * 3);
      hide.color.set([...skin.color, clamp(shade, 0.12, 1)], i * 4);
      hide.coat.set([skin.hair, skin.rough, skin.relief, skin.grain], i * 4);
      hide.glow[i] = skin.glow;
      const holds = [...skin.held].sort(([, a], [, b]) => b - a).slice(0, 4), all = holds.reduce((sum, [, share]) => sum + share, 0);
      holds.forEach(([bone, share], n) => { hide.skinIndex[i * 4 + n] = this.joint(bone, x); hide.skinWeight[i * 4 + n] = share / all; });
    }
    return hide;
  }
}

/** The twelve edges of a cell, by the numbers of their ends. */
const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
