/** Clay modelling in code: shapes described by their distance, blended together and turned into a mesh. */

export type V3 = [number, number, number];
/** Distance from a point to a shape's surface: negative inside, positive outside. */
export type Shape = (x: number, y: number, z: number) => number;

/** Much faster than Math.hypot, which guards against numbers no body part has. */
const span = (x: number, y: number, z = 0) => Math.sqrt(x * x + y * y + z * z);
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** A limb: round at both ends, as thick as `ra` at one and `rb` at the other. */
export function limb(a: V3, b: V3, ra: number, rb: number): Shape {
  const [ax, ay, az] = a, bx = b[0] - ax, by = b[1] - ay, bz = b[2] - az, length = bx * bx + by * by + bz * bz || 1e-9;
  return (x, y, z) => {
    const px = x - ax, py = y - ay, pz = z - az, t = clamp((px * bx + py * by + pz * bz) / length, 0, 1);
    return span(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t);
  };
}

export function ball(centre: V3, radius: V3): Shape {
  const [cx, cy, cz] = centre, [rx, ry, rz] = radius;
  return (x, y, z) => {
    const px = x - cx, py = y - cy, pz = z - cz;
    const k = span(px / rx, py / ry, pz / rz), g = span(px / (rx * rx), py / (ry * ry), pz / (rz * rz));
    return g < 1e-9 ? -Math.min(rx, ry, rz) : k * (k - 1) / g;
  };
}

export function block(centre: V3, half: V3, round: number): Shape {
  const [cx, cy, cz] = centre, hx = half[0] - round, hy = half[1] - round, hz = half[2] - round;
  return (x, y, z) => {
    const qx = Math.abs(x - cx) - hx, qy = Math.abs(y - cy) - hy, qz = Math.abs(z - cz) - hz;
    return span(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - round;
  };
}

/** A ring lying flat around `centre`, stretched to `rx` by `rz`, `tall` high and `thick` through. */
export function ring(centre: V3, rx: number, rz: number, tall: number, thick: number): Shape {
  const [cx, cy, cz] = centre;
  return (x, y, z) => {
    const px = (x - cx) / rx, pz = (z - cz) / rz, out = span(px, pz), scale = out < 1e-6 ? rx : span(x - cx, z - cz) / out;
    return span((out - 1) * scale, Math.max(0, Math.abs(y - cy) - tall)) - thick;
  };
}

/** Flatten a shape from front to back around z = `about`. */
export function squash(shape: Shape, by: number, about = 0): Shape {
  return (x, y, z) => shape(x, y, about + (z - about) / by) * by;
}

export function mirrored(shape: Shape): Shape {
  return (x, y, z) => Math.min(shape(x, y, z), shape(-x, y, z));
}

/** Blend shapes into one, with soft joins `soft` metres wide. */
export function join(soft: number, ...shapes: Shape[]): Shape {
  return (x, y, z) => {
    let result = shapes[0](x, y, z);
    for (let i = 1; i < shapes.length; i++) {
      const next = shapes[i](x, y, z), h = Math.max(soft - Math.abs(result - next), 0) / soft;
      result = Math.min(result, next) - h * h * soft * 0.25;
    }
    return result;
  };
}

/** Cut `tool` out of `shape` with a soft edge. */
export function carve(shape: Shape, tool: Shape, soft: number): Shape {
  return (x, y, z) => {
    const a = -shape(x, y, z), b = tool(x, y, z), h = Math.max(soft - Math.abs(a - b), 0) / soft;
    return -(Math.min(a, b) - h * h * soft * 0.25);
  };
}

/** Only what lies inside every shape, with edges rounded over `soft` metres so that they mesh cleanly. */
export function inside(soft: number, ...shapes: Shape[]): Shape {
  const outside = join(soft, ...shapes.map((shape): Shape => (x, y, z) => -shape(x, y, z)));
  return (x, y, z) => -outside(x, y, z);
}

export interface Clay { positions: number[]; normals: number[]; indices: number[] }

/**
 * Turn a shape into triangles about `cell` metres wide. Only blocks that touch the surface are
 * looked at closely. Points are then pulled onto the surface, which keeps thin parts smooth.
 */
export function mesh(shape: Shape, low: V3, high: V3, cell: number): Clay {
  const size = [0, 1, 2].map((axis) => Math.ceil((high[axis] - low[axis]) / cell) + 2), [nx, ny, nz] = size, CHUNK = 5;
  const values = new Float32Array(nx * ny * nz).fill(1e3), at = (i: number, j: number, k: number) => (k * ny + j) * nx + i;
  const reach = CHUNK * cell * 0.87 + cell * 2;
  for (let k = 0; k < nz; k += CHUNK) for (let j = 0; j < ny; j += CHUNK) for (let i = 0; i < nx; i += CHUNK) {
    const middle = shape(low[0] + (i + CHUNK / 2) * cell, low[1] + (j + CHUNK / 2) * cell, low[2] + (k + CHUNK / 2) * cell);
    const far = Math.abs(middle) > reach * 1.6;
    for (let c = k; c < Math.min(nz, k + CHUNK); c++) for (let b = j; b < Math.min(ny, j + CHUNK); b++) for (let a = i; a < Math.min(nx, i + CHUNK); a++) {
      values[at(a, b, c)] = far ? middle : shape(low[0] + a * cell, low[1] + b * cell, low[2] + c * cell);
    }
  }
  const slots = new Int32Array(nx * ny * nz).fill(-1), positions: number[] = [], normals: number[] = [], indices: number[] = [];
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]], corner = new Float32Array(8);
  const e = cell * 0.25;
  const slope = (x: number, y: number, z: number): V3 => {
    const gx = shape(x + e, y, z) - shape(x - e, y, z), gy = shape(x, y + e, z) - shape(x, y - e, z), gz = shape(x, y, z + e) - shape(x, y, z - e);
    const length = span(gx, gy, gz) || 1;
    return [gx / length, gy / length, gz / length];
  };
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let inside = 0;
    for (let c = 0; c < 8; c++) {
      corner[c] = values[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))];
      if (corner[c] < 0) inside++;
    }
    if (inside === 0 || inside === 8) continue;
    let x = 0, y = 0, z = 0, crossings = 0;
    for (const [a, b] of edges) {
      if ((corner[a] < 0) === (corner[b] < 0)) continue;
      const t = corner[a] / (corner[a] - corner[b]);
      x += (a & 1) + ((b & 1) - (a & 1)) * t;
      y += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t;
      z += (a >> 2) + ((b >> 2) - (a >> 2)) * t;
      crossings++;
    }
    let px = low[0] + (i + x / crossings) * cell, py = low[1] + (j + y / crossings) * cell, pz = low[2] + (k + z / crossings) * cell;
    let normal = slope(px, py, pz);
    for (let pull = 0; pull < 2; pull++) {
      const off = clamp(shape(px, py, pz), -cell * 0.5, cell * 0.5);
      px -= normal[0] * off; py -= normal[1] * off; pz -= normal[2] * off;
      if (pull === 0) normal = slope(px, py, pz);
    }
    slots[at(i, j, k)] = positions.length / 3;
    positions.push(px, py, pz);
    normals.push(...slope(px, py, pz));
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) indices.push(a, c, b, a, d, c);
    else indices.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const here = values[at(i, j, k)] < 0;
    if (here !== values[at(i + 1, j, k)] < 0) quad(slots[at(i, j - 1, k - 1)], slots[at(i, j, k - 1)], slots[at(i, j, k)], slots[at(i, j - 1, k)], !here);
    if (here !== values[at(i, j + 1, k)] < 0) quad(slots[at(i - 1, j, k - 1)], slots[at(i - 1, j, k)], slots[at(i, j, k)], slots[at(i, j, k - 1)], !here);
    if (here !== values[at(i, j, k + 1)] < 0) quad(slots[at(i - 1, j - 1, k)], slots[at(i, j - 1, k)], slots[at(i, j, k)], slots[at(i - 1, j, k)], !here);
  }
  return { positions, normals, indices };
}
