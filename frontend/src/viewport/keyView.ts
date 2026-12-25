export type Point = [number, number, number];

const TURN = Math.PI / 24, CLOSER = 0.88, STEP = 0.08;
/** The camera stays between looking almost straight down and almost along the ground. */
const LOWEST = Math.PI * 0.49, HIGHEST = 0.05;

/** The camera after turning around the point it looks at, by angles: around it, and up. */
export function orbited(camera: Point, target: Point, turn: number, rise: number): Point {
  const [x, y, z] = camera.map((value, i) => value - target[i]), far = Math.hypot(x, y, z);
  const around = Math.atan2(x, z) + turn, down = Math.min(LOWEST, Math.max(HIGHEST, Math.acos(y / far) - rise));
  return [target[0] + far * Math.sin(down) * Math.sin(around), target[1] + far * Math.cos(down), target[2] + far * Math.sin(down) * Math.cos(around)];
}

/** Where the camera and the point it looks at go for a key. Null for a key that means nothing. */
export function keyView(camera: Point, target: Point, key: string, move: boolean): [Point, Point] | null {
  const [x, y, z] = camera.map((value, i) => value - target[i]);
  const far = Math.hypot(x, y, z), around = Math.atan2(x, z), down = Math.acos(y / far);
  const from = (away: number, turn: number, tilt: number): Point => [
    target[0] + away * Math.sin(tilt) * Math.sin(turn), target[1] + away * Math.cos(tilt), target[2] + away * Math.sin(tilt) * Math.cos(turn),
  ];
  if (key === "+" || key === "=") return [from(far * CLOSER, around, down), target];
  if (key === "-" || key === "_") return [from(far / CLOSER, around, down), target];
  const side = key === "ArrowRight" ? 1 : key === "ArrowLeft" ? -1 : 0, ahead = key === "ArrowUp" ? 1 : key === "ArrowDown" ? -1 : 0;
  if (!side && !ahead) return null;
  if (!move) return [from(far, around + side * TURN, Math.min(Math.max(LOWEST, down), Math.max(HIGHEST, down - ahead * TURN))), target];
  const step = far * STEP, dx = (Math.cos(around) * side - Math.sin(around) * ahead) * step;
  const dz = (-Math.sin(around) * side - Math.cos(around) * ahead) * step;
  const along = ([a, b, c]: Point): Point => [a + dx, b, c + dz];
  return [along(camera), along(target)];
}
