import * as THREE from "three";
import { dice } from "../buildings/plan";
import { paint, type Paint, type Point, type Shape } from "../buildings/shape";

type Style = "sedan" | "hatch" | "suv" | "van";

/** A line through points [how far back, height or width], both as shares of the car. */
type Line = [number, number][];
interface Body {
  /** Height next to the tallest car, and how far the underside is off the ground, in metres. */
  tall: number;
  ground: number;
  wheel: number;
  /** Where the axles are, from the nose. */
  axles: [number, number];
  /** Heights along the middle and along the shoulder under the windows, as shares of the height. */
  top: Line;
  belt: Line;
  /** Where the windscreen starts and ends, and where the rear window does. */
  screen: [number, number];
  rear: [number, number];
  /** Side windows, and the posts between them. */
  glass: [number, number];
  posts: number[];
  roof: number;
}

const BODIES: Record<Style, Body> = {
  sedan: {
    tall: 0.87, ground: 0.17, wheel: 0.33, axles: [0.195, 0.785], roof: 0.62,
    top: [[0, 0.40], [0.012, 0.49], [0.05, 0.545], [0.16, 0.615], [0.29, 0.665], [0.37, 0.835], [0.445, 0.955], [0.52, 0.995], [0.60, 0.99], [0.69, 0.935], [0.78, 0.815], [0.855, 0.715], [0.93, 0.70], [0.985, 0.685], [1, 0.60]],
    belt: [[0, 0.36], [0.012, 0.45], [0.05, 0.51], [0.16, 0.58], [0.29, 0.635], [0.6, 0.655], [0.855, 0.675], [0.985, 0.655], [1, 0.57]],
    screen: [0.29, 0.445], rear: [0.69, 0.855], glass: [0.335, 0.80], posts: [0.555, 0.70],
  },
  hatch: {
    tall: 0.89, ground: 0.17, wheel: 0.325, axles: [0.20, 0.82], roof: 0.64,
    top: [[0, 0.40], [0.012, 0.49], [0.05, 0.55], [0.15, 0.62], [0.265, 0.67], [0.345, 0.835], [0.42, 0.955], [0.50, 1], [0.66, 0.985], [0.84, 0.925], [0.88, 0.90], [0.955, 0.70], [0.985, 0.60], [1, 0.50]],
    belt: [[0, 0.36], [0.012, 0.45], [0.05, 0.515], [0.15, 0.585], [0.265, 0.64], [0.6, 0.665], [0.88, 0.70], [0.955, 0.68], [0.985, 0.58], [1, 0.48]],
    screen: [0.265, 0.42], rear: [0.88, 0.955], glass: [0.31, 0.865], posts: [0.555, 0.745],
  },
  suv: {
    tall: 1, ground: 0.22, wheel: 0.37, axles: [0.195, 0.805], roof: 0.68,
    top: [[0, 0.43], [0.01, 0.55], [0.035, 0.60], [0.15, 0.645], [0.255, 0.675], [0.335, 0.85], [0.40, 0.955], [0.48, 0.995], [0.70, 0.99], [0.88, 0.955], [0.915, 0.93], [0.97, 0.70], [0.99, 0.62], [1, 0.52]],
    belt: [[0, 0.39], [0.01, 0.51], [0.035, 0.565], [0.15, 0.61], [0.255, 0.645], [0.6, 0.66], [0.915, 0.68], [0.97, 0.665], [0.99, 0.59], [1, 0.49]],
    screen: [0.255, 0.40], rear: [0.915, 0.97], glass: [0.30, 0.90], posts: [0.545, 0.755],
  },
  van: {
    tall: 1.16, ground: 0.20, wheel: 0.35, axles: [0.175, 0.80], roof: 0.80,
    top: [[0, 0.36], [0.01, 0.46], [0.03, 0.50], [0.10, 0.555], [0.16, 0.59], [0.245, 0.80], [0.315, 0.95], [0.37, 0.99], [0.60, 1], [0.95, 0.99], [0.978, 0.965], [0.99, 0.56], [1, 0.42]],
    belt: [[0, 0.33], [0.01, 0.42], [0.03, 0.46], [0.10, 0.52], [0.16, 0.555], [0.37, 0.57], [0.978, 0.57], [0.99, 0.53], [1, 0.40]],
    screen: [0.16, 0.315], rear: [0.978, 0.986], glass: [0.205, 0.40], posts: [],
  },
};

/** How the outline narrows towards the bumpers, seen from above. */
const PLAN: Line = [[0, 0.76], [0.012, 0.86], [0.04, 0.935], [0.10, 0.985], [0.2, 1], [0.8, 1], [0.92, 0.975], [0.975, 0.925], [0.992, 0.86], [1, 0.78]];

/** A smooth line through the points that never overshoots them. */
function along(line: Line, t: number): number {
  let i = 1;
  while (i < line.length - 1 && t > line[i][0]) i++;
  const [x0, y0] = line[i - 1], [x1, y1] = line[i], run = x1 - x0, slope = (y1 - y0) / run;
  const tilt = (k: number, own: number) => {
    if (k <= 0 || k >= line.length - 1) return own;
    const before = (line[k][1] - line[k - 1][1]) / (line[k][0] - line[k - 1][0]), after = (line[k + 1][1] - line[k][1]) / (line[k + 1][0] - line[k][0]);
    return before * after <= 0 ? 0 : 2 * before * after / (before + after);
  };
  const m0 = tilt(i - 1, slope), m1 = tilt(i, slope), s = Math.min(1, Math.max(0, (t - x0) / run)), s2 = s * s, s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * y0 + (s3 - 2 * s2 + s) * run * m0 + (3 * s2 - 2 * s3) * y1 + (s3 - s2) * run * m1;
}

const RUBBER = paint("plain", "#17181a"), TRIM = paint("plain", "#101214"), GLASS = paint("enamel", "#0b1014"), CHROME = paint("enamel", "#b9c0c6");
const LENS = paint("enamel", "#4a0607"), LINER = paint("enamel", "#565d64");
const HEADLAMP = new THREE.Color(0.86, 0.90, 0.96), TAILLAMP = new THREE.Color(0.62, 0.016, 0.012);

/** How high a lamp reaches along its way from the nose around the corner, as shares of the flank it sits on. */
interface Lamp { low: Line; up: Line }
const HEAD: Lamp = { low: [[0, 0.62], [0.12, 0.40], [0.45, 0.36], [1, 0.80]], up: [[0, 0.84], [0.5, 0.93], [1, 0.97]] };
const REAR: Lamp = { low: [[0, 0.60], [0.15, 0.50], [0.6, 0.48], [1, 0.70]], up: [[0, 0.90], [0.5, 0.94], [1, 0.90]] };
const TALL: Lamp = { low: [[0, 0.12], [1, 0.16]], up: [[0, 0.88], [1, 0.84]] };

/** Paint as car makers mix it: deep, with the hue someone chose. */
export function carPaint(colour: THREE.Color): THREE.Color {
  const hsl = { h: 0, s: 0, l: 0 };
  colour.getHSL(hsl);
  // Greys may be as light as white; a strong hue looks right only when it is dark.
  const strong = THREE.MathUtils.smoothstep(hsl.s, 0.12, 0.45);
  return new THREE.Color().setHSL(hsl.h, hsl.s * (1 - strong * 0.22), hsl.l * (1 - strong) + Math.min(hsl.l * 0.72, 0.40) * strong);
}

function wheel(shape: Shape, x: number, z: number, radius: number, side: number, fine: number, spokes: number) {
  const parts = [9, 16, 24][fine], wide = radius * 0.62, turn = (i: number) => i / parts * Math.PI * 2;
  const at = (angle: number, r: number, out: number): Point => [x + side * out, radius + Math.sin(angle) * r, z + side * -Math.cos(angle) * r];
  const ring = (r0: number, o0: number, r1: number, o1: number, look: Paint) => Array.from({ length: parts }, (_, i) => ({
    corners: [at(turn(i), r0, o0), at(turn(i + 1), r0, o0), at(turn(i + 1), r1, o1), at(turn(i), r1, o1)] as [Point, Point, Point, Point], look,
  }));
  const rim = radius * 0.70;
  shape.curved([
    ...ring(radius, -wide * 0.5, radius, wide * 0.34, RUBBER), ...ring(radius, wide * 0.34, radius * 0.93, wide * 0.5, RUBBER),
    ...ring(radius * 0.93, wide * 0.5, rim, wide * 0.44, RUBBER), ...ring(rim, wide * 0.44, rim * 0.9, wide * 0.40, CHROME),
    ...(fine ? ring(rim * 0.9, wide * 0.40, rim * 0.88, wide * 0.05, CHROME) : []),
  ], 0.75);
  // The brake and the hub behind the spokes.
  const back = fine ? wide * 0.05 : wide * 0.36;
  for (let i = 0; i < parts; i += 2) shape.face([at(turn(i), rim * 0.9, back), at(turn(i + 1), rim * 0.9, back), at(turn(i + 2), rim * 0.9, back), at(turn(i + 1), 0.001, back)], fine ? TRIM : paint("enamel", "#8d949a"));
  if (!fine) return;
  for (let i = 0; i < spokes; i++) {
    const a = i / spokes * Math.PI * 2 + 0.3, half = 1.5 / spokes;
    const p = (r: number, angle: number, out: number) => at(angle, r, out);
    shape.face([p(rim * 0.17, a - half * 1.1, wide * 0.42), p(rim * 0.17, a + half * 1.1, wide * 0.42), p(rim * 0.92, a + half * 0.36, wide * 0.38), p(rim * 0.92, a - half * 0.36, wide * 0.38)].reverse() as [Point, Point, Point, Point], CHROME);
    if (fine > 1) for (const s of [-1, 1]) {
      const edge: [Point, Point, Point, Point] = [p(rim * 0.17, a + s * half * 1.1, wide * 0.42), p(rim * 0.92, a + s * half * 0.36, wide * 0.38), p(rim * 0.92, a + s * half * 0.30, wide * 0.18), p(rim * 0.17, a + s * half * 0.9, wide * 0.18)];
      shape.face(s > 0 ? edge.reverse() as [Point, Point, Point, Point] : edge, CHROME);
    }
  }
  const hub = Array.from({ length: 8 }, (_, i) => i / 8 * Math.PI * 2);
  hub.forEach((a, i) => { if (i % 2 === 0) shape.face([at(a, rim * 0.2, wide * 0.43), at(a + Math.PI / 4, rim * 0.2, wide * 0.43), at(a + Math.PI / 2, rim * 0.2, wide * 0.43), at(0, 0.001, wide * 0.45)].reverse() as [Point, Point, Point, Point], CHROME); });
}

/** What kind of car a size and a seed make, and its measures in metres. */
function frameOf(size: readonly number[], seed: number, van: boolean) {
  const pick = dice(seed).roll(), style: Style = van ? "van" : pick < 0.36 ? "sedan" : pick < 0.68 ? "hatch" : "suv", body = BODIES[style];
  const wide = size[0] * 0.425, high = size[1] * body.tall, long = size[2] * (style === "hatch" ? 0.88 : 0.97), scale = Math.min(1.25, size[2] / 4.8);
  const radius = body.wheel * scale, zOf = (t: number) => long / 2 - t * long;
  /** Its wheels by the names riggers use: front and rear, left and right as the driver sees them. */
  const wheels = body.axles.flatMap((axle, i) => ([1, -1] as const).map((side) => ({ name: `Wheel_${"FR"[i]}${side > 0 ? "L" : "R"}`, side, hub: [side * (wide * 0.985 - radius * 0.31), radius, zOf(axle)] as Point })));
  return { style, body, wide, high, long, scale, radius, ground: body.ground * scale, spokes: 5 + (seed % 3) * 2, zOf, wheels };
}

const SEAT = paint("plain", "#2b2d31"), DASH = paint("plain", "#17191c"), LINING = paint("plain", "#1f2124");

/** A bar across the car: its outline from the side as [height, z], going round clockwise as seen from the left. */
function across(shape: Shape, x0: number, x1: number, outline: [[number, number], [number, number], [number, number], [number, number]], look: Paint) {
  const at = (x: number, [y, z]: [number, number]): Point => [x, y, z], [a, b, c, d] = outline;
  for (const [from, to] of [[a, b], [b, c], [c, d], [d, a]] as const) shape.face([at(x0, from), at(x0, to), at(x1, to), at(x1, from)], look);
  shape.face([at(x1, a), at(x1, b), at(x1, c), at(x1, d)], look);
  shape.face([at(x0, d), at(x0, c), at(x0, b), at(x0, a)], look);
}

/** What is inside a car: a floor, a dashboard with its wheel, and seats with headrests. */
function cabinOf(shape: Shape, { floor, belt, half, front, seat, back, rows }: { floor: number; belt: number; half: number; front: number; seat: number; back: number; rows: number }) {
  shape.face([[-half, floor, front], [half, floor, front], [half, floor, back], [-half, floor, back]], DASH, undefined, [0, 1, 0]);
  across(shape, -half, half, [[floor, front - 0.42], [belt - 0.13, front - 0.52], [belt - 0.02, front - 0.40], [belt - 0.02, front + 0.02]], DASH);
  shape.face([[-half, floor, back], [half, floor, back], [half, belt, back], [-half, belt, back]], LINING);
  for (let row = 0; row < rows; row++) {
    const z = seat - row * Math.max(0.78, (seat - back - 0.75) / Math.max(1, rows - 1)), high = floor + 0.30, places: [number, number][] = row ? [[-half * 0.9, -0.03], [0.03, half * 0.9]] : [[-half * 0.86, -half * 0.18], [half * 0.18, half * 0.86]];
    for (const [x0, x1] of places) {
      across(shape, x0, x1, [[high - 0.14, z + 0.25], [high - 0.14, z - 0.28], [high - 0.02, z - 0.28], [high + 0.03, z + 0.25]], SEAT);
      const top = Math.min(belt + 0.12, high + 0.56);
      across(shape, x0 + 0.02, x1 - 0.02, [[high - 0.06, z - 0.18], [high - 0.06, z - 0.32], [top, z - 0.45], [top, z - 0.36]], SEAT);
      const middle = (x0 + x1) / 2;
      across(shape, middle - 0.12, middle + 0.12, [[top + 0.04, z - 0.37], [top + 0.04, z - 0.46], [top + 0.21, z - 0.48], [top + 0.21, z - 0.41]], SEAT);
    }
  }
  // The steering wheel leans towards the driver, who sits on the left.
  const middle: Point = [half * 0.52, belt - 0.06, front - 0.58], ring = (i: number, r: number): Point => { const a = i / 16 * Math.PI * 2; return [middle[0] + Math.cos(a) * r, middle[1] + Math.sin(a) * r * 0.9, middle[2] + Math.sin(a) * r * 0.42]; };
  for (let i = 0; i < 16; i++) {
    const rim: [Point, Point, Point, Point] = [ring(i, 0.155), ring(i, 0.185), ring(i + 1, 0.185), ring(i + 1, 0.155)];
    shape.face(rim, TRIM);
    shape.face([rim[3], rim[2], rim[1], rim[0]], TRIM);
  }
  for (const i of [0, 8, 12]) shape.face([ring(i + 0.35, 0.16), ring(i - 0.35, 0.16), ring(i - 2, 0.035), ring(i + 2, 0.035)], TRIM);
}

/** The wheels of a car, one by one, each to be built around its own hub. */
export function wheelsApart(size: readonly number[], seed: number, van: boolean, fine: number) {
  const { wheels, radius, spokes } = frameOf(size, seed, van);
  return wheels.map(({ name, side, hub }) => ({ name, hub, build: (shape: Shape) => { shape.place([0, -radius, 0], 0); wheel(shape, 0, 0, radius, side, fine, spokes); } }));
}

/** A car with its nose towards +z. `size` is width with mirrors, height and length in metres. */
export function buildCar(shape: Shape, size: readonly number[], colour: THREE.Color, seed: number, van: boolean, fine: number, bare = false) {
  const { style, body, wide, high, long, scale, radius, ground, spokes, zOf, wheels } = frameOf(size, seed, van), skin: Paint = { wall: "enamel", colour: carPaint(colour) };

  // Cross-sections from nose to tail, closer together where the outline bends.
  const stations = new Set<number>([0, 0.012, 0.04, 0.1, ...body.screen, ...body.rear, ...body.glass, 0.9, 0.975, 0.992, 1]);
  for (const post of body.posts) stations.add(post - 0.011).add(post + 0.011);
  if (fine) for (let t = 0; t <= 1; t += fine > 1 ? 0.045 : 0.09) stations.add(t);
  const arch = radius * 1.17, clear = radius * 0.98;
  const raised = (t: number) => {
    let up = ground;
    for (const axle of body.axles) { const away = Math.abs(t - axle) * long; if (away < arch - 1e-6) up = Math.max(up, clear + Math.sqrt(arch * arch - away * away) * 0.98); }
    return up;
  };
  // Where lamps bend with the skin, from the corner along the side.
  const headlights = [0, 0.012, 0.025, 0.04, 0.055, 0.07, ...(style === "van" ? [0.085] : [0.09, 0.11])], tails = style === "van" ? [1, 0.992, 0.984] : [1, 0.992, 0.975, 0.955, 0.93, 0.905];
  for (const t of [...headlights, ...tails]) stations.add(t);
  const steps = [2, 6, 8][fine];
  for (const axle of body.axles) for (let i = -steps; i <= steps; i++) stations.add(axle + Math.sin(i / steps * Math.PI / 2) * (arch / long) * 0.9999);
  const sorted = [...stations].sort((a, b) => a - b).filter((t, i, all) => t >= 0 && t <= 1 && (i === 0 || t - all[i - 1] > 0.0012));

  const cabin = (t: number) => t > body.screen[0] && t < body.rear[1];
  const section = (t: number, sill = raised(t)): Point[] => {
    const out = wide * along(PLAN, t), belt = along(body.belt, t) * high, top = Math.max(belt + 0.015, along(body.top, t) * high);
    // The cabin leans in towards the roof; the bonnet and the boot are nearly flat.
    const rise = Math.min(1, (top - belt) / (high * 0.32)), lean = 1 - (1 - body.roof) * (cabin(t) ? 0.35 + 0.65 * rise : 0.35);
    const crown = cabin(t) ? 0.035 + 0.02 * rise : 0.035, crease = Math.max(sill + 0.025, ground + (belt - ground) * 0.52);
    // The nose and the tail lean back a little towards the top.
    const ends = 1 - Math.min(1, Math.min(t, 1 - t) / 0.09), z = zOf(t), rake = (y: number) => z + (t < 0.5 ? -1 : 1) * ends * ends * Math.max(0, y / high - 0.3) * (style === "van" ? 0.25 : 0.55);
    const edge = out * lean, rail = Math.max(edge - 0.075, edge * 0.8), low = Math.max(sill + 0.012, ground + (belt - ground) * 0.18);
    const points: [number, number][] = [
      [out * 0.965, sill], [out * 0.985, low], [out, Math.max(crease, low + 0.012)], [out * 0.982, belt - 0.02], [out * 0.955, belt],
      [edge, top - crown], [rail, top - crown * 0.55], [rail * 0.5, top - crown * 0.12], [0, top],
    ];
    return points.map(([x, y]) => [x, y, rake(y)]);
  };

  const faces: { corners: [Point, Point, Point, Point]; look: Paint }[] = [], mirror = ([x, y, z]: Point): Point => [-x, y, z];
  const add = (a: Point, b: Point, c: Point, d: Point, look: Paint) => {
    faces.push({ corners: [a, b, c, d], look }, { corners: [mirror(b), mirror(a), mirror(d), mirror(c)], look });
  };
  const within = (t: number, [from, to]: [number, number]) => t > from && t < to;
  const look = (part: number, t: number): Paint => {
    if (part === 0 || (part === 3 && within(t, body.glass))) return TRIM;
    if (part === 4 && within(t, body.glass)) return body.posts.some((post) => Math.abs(t - post) < 0.011) ? TRIM : GLASS;
    if (part >= 6 && (within(t, body.screen) || within(t, body.rear))) return GLASS;
    if (part >= 6 && style === "van" && t > body.rear[0]) return skin;
    return skin;
  };
  const inner = wide * 0.62;
  for (let i = 1; i < sorted.length; i++) {
    const t0 = sorted[i - 1], t1 = sorted[i], mid = (t0 + t1) / 2, front = section(t0), back = section(t1);
    for (let k = 1; k < front.length; k++) add(front[k - 1], back[k - 1], back[k], front[k], look(k - 1, mid));
    // The inside of the wheel arch.
    if (raised(mid) > ground + 0.01) {
      const a = front[0], b = back[0];
      faces.push({ corners: [[inner, a[1], a[2]], [inner, b[1], b[2]], b, a], look: TRIM }, { corners: [[-inner, b[1], b[2]], [-inner, a[1], a[2]], mirror(a), mirror(b)], look: TRIM });
      add([inner, ground, a[2]], [inner, ground, b[2]], [inner, b[1], b[2]], [inner, a[1], a[2]], TRIM);
    }
  }
  // The nose and the tail bow out from side to side. `across` runs from -1 to 1 and `share` up from the sill to the bonnet.
  const [front, tail] = [section(0), section(1)];
  const face = (edge: Point[], s: 1 | -1, across: number, k: number, lift = 0): Point => {
    const i = Math.min(edge.length - 2, Math.floor(k)), a = edge[i], b = edge[i + 1], m = k - i;
    return [(a[0] + (b[0] - a[0]) * m) * across, a[1] + (b[1] - a[1]) * m, a[2] + (b[2] - a[2]) * m + s * (0.075 * (1 - across * across) + lift)];
  };
  const patchOn = (edge: Point[], s: 1 | -1, x0: number, x1: number, k0: number, k1: number, lift: number): [Point, Point, Point, Point] => {
    const q: [Point, Point, Point, Point] = [face(edge, s, x0, k0, lift), face(edge, s, x1, k0, lift), face(edge, s, x1, k1, lift), face(edge, s, x0, k1, lift)];
    return s > 0 ? q : [q[1], q[0], q[3], q[2]];
  };
  const columns = [4, 6, 8][fine];
  for (const [edge, s] of [[front, 1], [tail, -1]] as const) {
    for (let k = 1; k < edge.length; k++) for (let i = 0; i < columns; i++) {
      faces.push({ corners: patchOn(edge, s, i / columns * 2 - 1, (i + 1) / columns * 2 - 1, k - 1, k, 0), look: k < 2 ? TRIM : skin });
    }
  }
  // Up close the windows are glass, with the inside of the body and the seats behind them.
  const open = fine > 1, inside = (z: number) => z < zOf(body.screen[0] - 0.01) && z > zOf(style === "van" ? body.glass[1] + 0.03 : body.rear[1]);
  const windows = open ? faces.filter(({ look: what }) => what === GLASS) : [], solid = open ? faces.filter(({ look: what }) => what !== GLASS) : faces;
  shape.curved(solid, 0.62);
  if (open) {
    for (const { corners } of windows) {
      const [a, b, c, d] = corners, normal = new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]).cross(new THREE.Vector3(d[0] - b[0], d[1] - b[1], d[2] - b[2])).normalize();
      shape.screen(corners, normal.toArray());
    }
    for (const { corners: [a, b, c, d] } of solid) if (inside((a[2] + b[2] + c[2] + d[2]) / 4) && (a[1] + b[1] + c[1] + d[1]) / 4 > ground + 0.12) shape.face([d, c, b, a], LINING);
    const middle = section((body.screen[0] + body.screen[1]) / 2), start = zOf(body.screen[0]), seat = start - (style === "van" ? 1.0 : 1.12) * scale;
    cabinOf(shape, { floor: ground + 0.10, belt: middle[4][1], half: wide * 0.93, front: start, seat, back: style === "van" ? zOf(body.glass[1]) : zOf(body.rear[0]) + 0.02, rows: style === "van" ? 1 : 2 });
  }

  if (!bare) for (const { side, hub } of wheels) wheel(shape, hub[0], hub[2], radius, side, fine, spokes);

  const both = (points: Point[], draw: (corners: [Point, Point, Point, Point]) => void) => {
    const [a, b, c, d] = points;
    draw([a, b, c, d]);
    draw([mirror(b), mirror(a), mirror(d), mirror(c)]);
  };
  // Lamps run over the nose or the tail and around the corner in one piece, just proud of the skin. `way` goes from 0 to 1 along one.
  const lamp = (edge: Point[], s: 1 | -1, reach: number, around: number[], { low, up }: Lamp, back: Paint, colour: THREE.Color, blocks: [number, number][]) => {
    const over = [0, 0.25, 0.5, 0.75].map((share) => reach + (1 - reach) * share), turn = Math.abs(around[around.length - 1] - around[0]) * long, across = (1 - reach) * wide * 0.8, all = turn + across;
    const columns = [...over.map((x, i) => ({ way: across * i / 4 / all, spot: (share: number, lift: number) => face(edge, s, x, 2 + share, lift) })),
      ...around.map((t) => ({ way: (across + Math.abs(t - around[0]) * long) / all, spot: (share: number, lift: number): Point => {
        const [, , from, to] = section(t), mix = (i: 0 | 1 | 2) => THREE.MathUtils.lerp(from[i], to[i], share);
        return [mix(0) + lift * 0.8, mix(1), mix(2) + s * lift * 0.8];
      } }))];
    /** A band of the lamp: `from` and `to` are shares of its height there. */
    const band = (from: number, to: number, start: number, end: number, lift: number, draw: (corners: [Point, Point, Point, Point]) => void) => {
      const at = (way: number, share: number) => THREE.MathUtils.lerp(along(low, way), along(up, way), share);
      for (let i = 1; i < columns.length; i++) {
        const [a, b] = [columns[i - 1], columns[i]];
        if (a.way < start - 1e-6 || b.way > end + 1e-6) continue;
        const corners = [a.spot(at(a.way, from), lift), b.spot(at(b.way, from), lift), b.spot(at(b.way, to), lift), a.spot(at(a.way, to), lift)];
        both(s > 0 ? corners : [corners[1], corners[0], corners[3], corners[2]], draw);
      }
    };
    // A dark or red glass with a bright line in it, and the lamps themselves behind.
    band(0, 1, 0, 1, 0.007, (corners) => shape.face(corners, back));
    band(0.08, fine ? 0.24 : 0.5, 0, 1, 0.013, (corners) => shape.light(corners, colour));
    if (fine) for (const [start, end] of blocks) {
      const [first, last] = [columns[start], columns[end]], at = (way: number, share: number) => THREE.MathUtils.lerp(along(low, way), along(up, way), share);
      const place = (x: number, y: number): Point => {
        const a = first.spot(at(first.way, y), 0.012), b = last.spot(at(last.way, y), 0.012);
        return [a[0] + (b[0] - a[0]) * x, a[1] + (b[1] - a[1]) * x, a[2] + (b[2] - a[2]) * x];
      };
      const rim = [place(0.14, 0.38), place(0.86, 0.38), place(0.86, 0.88), place(0.14, 0.88)], eye = [place(0.3, 0.49), place(0.7, 0.49), place(0.7, 0.77), place(0.3, 0.77)].map(([x, y, z]) => [x, y, z + s * 0.002] as Point);
      const turned = (points: Point[]) => s > 0 ? points : [points[1], points[0], points[3], points[2]];
      both(turned(rim), (corners) => shape.face(corners, s > 0 ? LINER : back));
      both(turned(eye), (corners) => shape.light(corners, colour));
    }
  };
  lamp(front, 1, 0.52, headlights, HEAD, GLASS, HEADLAMP, [[0, 2], [2, 4]]);
  lamp(tail, -1, style === "van" ? 0.82 : 0.52, tails, style === "van" ? TALL : REAR, LENS, TAILLAMP, []);

  // Grille, number plates and the strip along the bottom, bent like the nose and the tail.
  const strip = (edge: Point[], s: 1 | -1, reach: number, low: number, up: number, lift: number, what: Paint, slim = 0) => {
    // A slim one narrows towards its ends, so it runs into the bodywork without a step.
    const high = (x: number) => up - (up - low) * slim * Math.abs(x) ** 3;
    for (let i = 0; i < columns; i++) {
      const [x0, x1] = [i / columns * 2 - 1, (i + 1) / columns * 2 - 1], [a, b, c, d] = [face(edge, s, x0 * reach, low, lift), face(edge, s, x1 * reach, low, lift), face(edge, s, x1 * reach, high(x1), lift), face(edge, s, x0 * reach, high(x0), lift)];
      shape.face(s > 0 ? [a, b, c, d] : [b, a, d, c], what);
    }
  };
  strip(front, 1, 0.60, 1.12, 1.72, 0.004, TRIM);
  strip(front, 1, 0.50, 2.36, 2.90, 0.004, TRIM);
  if (fine) for (const k of [1.27, 1.42, 1.57, 2.52, 2.70]) strip(front, 1, k < 2 ? 0.58 : 0.48, k, k + 0.025, 0.009, CHROME);
  strip(tail, -1, 0.94, 1.0, 1.42, 0.004, TRIM, 1);
  const plate = (edge: Point[], s: 1 | -1, y: number) => {
    const z = (s > 0 ? Math.max(edge[1][2], edge[2][2]) : Math.min(edge[1][2], edge[2][2])) + s * 0.085, [z0, z1] = s > 0 ? [z - 0.014, z] : [z, z + 0.014];
    shape.box(-0.26, y, z0, 0.26, y + 0.11, z1, paint("plain", "#d9dbd6"), { bottom: true });
  };
  plate(front, 1, THREE.MathUtils.lerp(front[1][1], front[2][1], 0.80));
  plate(tail, -1, THREE.MathUtils.lerp(tail[1][1], tail[2][1], 0.62));

  const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, what: Paint) => shape.box(x0, y0, z0, x1, y1, z1, what, { bottom: true });
  // Door mirrors.
  const at = body.glass[0] + 0.012, door = section(at), beltAt = door[4][1], arm = door[4][0];
  for (const s of [-1, 1]) {
    const lo = Math.min(s * (arm - 0.03), s * (arm + 0.05)), hi = Math.max(s * (arm - 0.03), s * (arm + 0.05)), middle = s * (arm + 0.085), y = beltAt + 0.10, z = zOf(at);
    box(lo, beltAt + 0.02, z - 0.025, hi, beltAt + 0.055, z + 0.03, TRIM);
    // A shell that is round in front and cut flat behind, where the mirror is.
    const rounds = [6, 10, 14][fine], rings = [[0, 1], [0.45, 0.94], [0.8, 0.70], [1, 0.02]], shell = (ring: number[], i: number): Point => {
      const a = i / rounds * Math.PI * 2, soft = (value: number) => Math.sign(value) * Math.abs(value) ** 0.62;
      return [middle + soft(Math.cos(a)) * 0.082 * ring[1], y + soft(Math.sin(a)) * 0.055 * ring[1], z - 0.045 + ring[0] * 0.105];
    };
    shape.curved(rings.slice(1).flatMap((ring, k) => Array.from({ length: rounds }, (_, i) => ({
      corners: [shell(rings[k], i), shell(rings[k], i + 1), shell(ring, i + 1), shell(ring, i)] as [Point, Point, Point, Point], look: skin,
    }))), 0.9);
    const glass = (i: number, share: number): Point => { const [x, h] = shell(rings[0], i); return [middle + (x - middle) * share, y + (h - y) * share, z - 0.045 - (1 - share) * 0.002]; };
    for (let i = 0; i < rounds; i++) {
      shape.face([glass(i + 1, 1), glass(i, 1), glass(i, 0.86), glass(i + 1, 0.86)], TRIM);
      shape.face([glass(i + 1, 0.86), glass(i, 0.86), glass(i, 0), glass(i, 0)], CHROME);
    }
  }
  if (!fine) return;

  // Gaps around the doors, then their handles.
  const seams = style === "van" ? [0.225, 0.40, 0.62] : [body.glass[0] + 0.004, body.posts[0], body.axles[1] - arch / long - 0.012];
  for (const t of seams) {
    const a = section(t - 0.0009, ground), b = section(t + 0.0009, ground);
    for (let k = 2; k < 5; k++) both([a[k - 1], b[k - 1], b[k], a[k]].map(([x, y, z]) => [x + 0.0025, y, z] as Point), (corners) => shape.face(corners, TRIM));
  }
  for (const t of seams.slice(1)) {
    const cut = section(t - 0.028), y = cut[3][1] - 0.075, x = THREE.MathUtils.lerp(cut[2][0], cut[3][0], 0.75);
    for (const s of [-1, 1]) box(s > 0 ? x : -x - 0.028, y, zOf(t - 0.012), s > 0 ? x + 0.028 : -x, y + 0.026, zOf(t - 0.047), skin);
  }
  // Rails on the roof, wipers, exhaust.
  if (style === "suv" && fine > 1) for (const s of [-1, 1]) for (let i = 0; i < 6; i++) {
    const t0 = 0.44 + i * 0.07, a = section(t0), b = section(t0 + 0.07), x = s * (a[6][0] + 0.02);
    shape.face(s > 0 ? [[x, a[6][1] + 0.05, a[6][2]], [x, b[6][1] + 0.05, b[6][2]], [x - 0.035, b[6][1] + 0.05, b[6][2]], [x - 0.035, a[6][1] + 0.05, a[6][2]]] : [[x + 0.035, a[6][1] + 0.05, a[6][2]], [x + 0.035, b[6][1] + 0.05, b[6][2]], [x, b[6][1] + 0.05, b[6][2]], [x, a[6][1] + 0.05, a[6][2]]], CHROME);
    shape.face(s > 0 ? [[x, a[6][1], a[6][2]], [x, b[6][1], b[6][2]], [x, b[6][1] + 0.05, b[6][2]], [x, a[6][1] + 0.05, a[6][2]]] : [[x, b[6][1], b[6][2]], [x, a[6][1], a[6][2]], [x, a[6][1] + 0.05, a[6][2]], [x, b[6][1] + 0.05, b[6][2]]], CHROME);
  }
}
