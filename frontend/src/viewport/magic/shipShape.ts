import * as THREE from "three";
import { SHIP_LONG } from "../../engine/spells";

/** What a part of the ship is made of, for its shader. */
export const WOOD = 0, SAIL = 1, LIGHT = 2;

const smooth = (low: number, high: number, value: number) => { const t = Math.min(1, Math.max(0, (value - low) / (high - low))); return t * t * (3 - 2 * t); };

/** Collects triangles with what the shader needs to know about them. */
class Builder {
  private place: number[] = [];
  private flat: number[] = [];
  private index: number[] = [];

  /** A sheet of `across` by `along` steps. `at` says where each corner is, from 0 to 1 both ways. */
  sheet(kind: number, across: number, along: number, at: (u: number, v: number) => [number, number, number], sheet = 0) {
    const first = this.place.length / 3;
    for (let j = 0; j <= along; j++) for (let i = 0; i <= across; i++) { this.place.push(...at(i / across, j / along)); this.flat.push(i / across, j / along, kind, sheet); }
    for (let j = 0; j < along; j++) for (let i = 0; i < across; i++) { const a = first + j * (across + 1) + i, b = a + across + 1; this.index.push(a, a + 1, b, a + 1, b + 1, b); }
  }

  /** A round pole from one place to another, thinner at its end. */
  pole(from: THREE.Vector3, to: THREE.Vector3, thick: number, thin = thick, sides = 7, kind = WOOD) {
    const way = to.clone().sub(from).normalize(), side = new THREE.Vector3(Math.abs(way.y) > 0.9 ? 1 : 0, Math.abs(way.y) > 0.9 ? 0 : 1, 0).cross(way).normalize(), up = way.clone().cross(side);
    this.sheet(kind, sides, 3, (u, v) => from.clone().lerp(to, v).addScaledVector(side, Math.cos(u * Math.PI * 2) * (thick + (thin - thick) * v)).addScaledVector(up, Math.sin(u * Math.PI * 2) * (thick + (thin - thick) * v)).toArray());
  }

  ball(at: THREE.Vector3, size: number) {
    this.sheet(LIGHT, 10, 7, (u, v) => [at.x + Math.cos(u * Math.PI * 2) * Math.sin(v * Math.PI) * size, at.y + Math.cos(v * Math.PI) * size * 1.3, at.z + Math.sin(u * Math.PI * 2) * Math.sin(v * Math.PI) * size]);
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.place, 3));
    geometry.setAttribute("flat4", new THREE.Float32BufferAttribute(this.flat, 4));
    geometry.setIndex(this.index);
    geometry.computeVertexNormals();
    return geometry;
  }
}

/** An old sailing ship with three masts and torn sails, one metre from its keel to the top of its mast. Its bow points along z. */
export function shipShape(): THREE.BufferGeometry {
  const ship = new Builder(), L = SHIP_LONG * 0.78, at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const beam = (s: number) => 0.118 * (s < 0.4 ? 0.74 + 0.26 * smooth(0, 0.4, s) : Math.sqrt(Math.max(0, 1 - ((s - 0.4) / 0.6) ** 2.6)));
  const keel = (s: number) => 0.21 * smooth(0.74, 1, s) ** 1.6 + 0.05 * smooth(0.14, 0, s), top = (s: number) => 0.225 + 0.085 * smooth(0.62, 1, s) ** 1.4 + 0.115 * smooth(0.30, 0.24, s) + 0.03 * smooth(0.12, 0, s);
  const z = (s: number) => (s - 0.5) * L;
  const hull = (s: number, v: number, side: number): [number, number, number] => {
    const wide = beam(s) * (1 - (1 - v) ** 2.4) ** 0.62 * (1 - 0.16 * Math.max(0, v - 0.55) / 0.45), low = keel(s);
    return [side * wide, low + (top(s) - low) * v, z(s) + 0.05 * v * smooth(0.8, 1, s) - 0.035 * v * smooth(0.12, 0, s)];
  };
  for (const side of [-1, 1]) {
    ship.sheet(WOOD, 60, 16, (u, v) => hull(side > 0 ? u : 1 - u, v, side));
    // Rails that stand out along the side.
    for (const v of [0.62, 0.80, 0.985]) ship.sheet(WOOD, 60, 4, (u, k) => { const [x, y, w] = hull(u * 0.985, v, side), turn = k * Math.PI * 2; return [x + side * (0.003 + Math.cos(turn) * 0.0055), y + Math.sin(turn) * 0.0055, w]; });
    // Dark gun ports with light behind them.
    for (let i = 0; i < 7; i++) { const s = 0.27 + i * 0.075, [x, y, w] = hull(s, 0.70, side); ship.sheet(LIGHT, 1, 1, (u, v) => [x + side * 0.0025, y + (v - 0.5) * 0.018, w + (u - 0.5) * 0.020]); }
  }
  // Decks, the stern and its windows.
  ship.sheet(WOOD, 8, 40, (u, v) => { const [x, y, w] = hull(v * 0.98, 0.86, 1); return [(u - 0.5) * 2 * x, y, w]; });
  ship.sheet(WOOD, 10, 12, (u, v) => { const [x, y, w] = hull(0, v, 1); return [(0.5 - u) * 2 * x, y, w]; });
  for (const row of [0.62, 0.80]) for (let i = 0; i < 5; i++) { const [x, y, w] = hull(0, row, 1); ship.sheet(LIGHT, 1, 1, (u, v) => [((i - 2) * 0.36 + (0.5 - u) * 0.22) * x, y + (v - 0.5) * 0.030, w - 0.004]); }
  for (const side of [-1, 0, 1]) { const y = top(0) + 0.035; ship.pole(at(side * 0.062, top(0) - 0.01, z(0) - 0.03), at(side * 0.062, y, z(0) - 0.042), 0.0025); ship.ball(at(side * 0.062, y + 0.013, z(0) - 0.043), side ? 0.009 : 0.014); }
  // The spar at the bow, and a carved head under it.
  const nose = at(0, top(1) - 0.012, z(1) + 0.03), tip = at(0, top(1) + 0.115, z(1) + 0.245);
  ship.pole(nose, tip, 0.0095, 0.004);
  ship.pole(at(0, top(1) - 0.075, z(1) + 0.012), at(0, top(1) - 0.018, z(1) + 0.075), 0.017, 0.006);
  const masts = [[0.16, 0.80, 0.80], [0.47, 1, 1], [0.76, 0.90, 0.88]] as const;
  masts.forEach(([s, high, wide], m) => {
    const w = z(s), foot = top(s) - 0.06, lean = -0.022 * high, mid = (y: number) => w + lean * (y - foot) / (high - foot);
    ship.pole(at(0, foot, w), at(0, high, w + lean), 0.0105, 0.0035, 8);
    const yards = [0.355 + 0.02 * wide, 0.60, 0.79, 0.925].map((share, i) => ({ y: i ? foot + (high - foot) * (share * 1.02) : foot + (high - foot) * 0.245, half: [0.205, 0.175, 0.125, 0.082][i] * wide }));
    for (const { y, half } of yards) ship.pole(at(-half, y, mid(y) + 0.012), at(half, y, mid(y) + 0.012), 0.0052, 0.0052, 6);
    // Sails hang from one yard to the next and are filled by a wind nobody feels.
    for (let i = 0; i < 3; i++) {
      const low = yards[i], up = yards[i + 1], sheet = m * 3 + i + 1;
      ship.sheet(SAIL, 18, 14, (u, v) => {
        const y = up.y + (low.y - up.y) * v * 0.97, half = (up.half + (low.half - up.half) * v) * 0.95, full = Math.sin(Math.min(1, v * 1.08) * Math.PI * 0.86) * Math.sin(Math.PI * (0.10 + u * 0.80));
        return [(u - 0.5) * 2 * half * (1 - 0.06 * Math.sin(v * Math.PI)), y + 0.012 * Math.sin(u * Math.PI) * v, mid(y) + 0.018 + full * 0.062 * wide];
      }, sheet);
    }
    // A platform for a lookout, and ropes down to both sides.
    const nest = yards[1].y + 0.018;
    ship.sheet(WOOD, 12, 2, (u, v) => { const turn = u * Math.PI * 2, r = 0.020 + 0.007 * v; return [Math.cos(turn) * r, nest + v * 0.016, mid(nest) + Math.sin(turn) * r]; });
    for (const side of [-1, 1]) for (let k = 0; k < 5; k++) { const from = hull(Math.max(0.01, s - 0.045 + k * 0.022), 0.985, side); ship.pole(at(...from), at(0, yards[2].y - 0.01, mid(yards[2].y)), 0.0014, 0.0010, 3); }
  });
  // Ropes from mast to mast, and three-cornered sails to the bow.
  const head = (m: number, share: number) => { const [s, high] = masts[m]; return at(0, high * share, z(s) - 0.022 * high * share); };
  ship.pole(head(2, 0.97), tip, 0.0013, 0.0013, 3); ship.pole(head(1, 0.97), head(2, 0.62), 0.0013, 0.0013, 3); ship.pole(head(0, 0.97), head(1, 0.55), 0.0013, 0.0013, 3);
  for (const [k, high, near, far] of [[0, 0.80, 0.18, 0.97], [1, 0.62, 0.05, 0.60]] as const) {
    const peak = head(2, high), front = nose.clone().lerp(tip, far), back = nose.clone().lerp(tip, near).add(at(0, 0.055, -0.05));
    ship.sheet(SAIL, 14, 14, (u, v) => { const down = back.clone().lerp(front, u), p = peak.clone().lerp(down, v); p.x += 0.028 * Math.sin(u * Math.PI) * Math.sin(v * Math.PI); return p.toArray(); }, 10 + k);
  }
  return ship.build();
}
