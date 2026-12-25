import * as THREE from "three";

/** What someone chose for a photo. */
export interface PhotoSettings {
  /** Focal length in millimetres, as on a full-frame camera. */
  lens: number;
  /** Metres to what is sharpest. */
  focus: number;
  /** How far everything else blurs: 0 is all sharp, 1 a wide open lens. */
  blur: number;
  /** Hour of the day. */
  hour: number;
  /** Stops brighter or darker than the world looks. */
  exposure: number;
  /** Whether the player and the guide are in it. */
  people: boolean;
}

export const LENSES = { min: 14, max: 200 } as const;
/** Half the height of a full-frame picture, in millimetres. */
const HALF_FRAME = 12;

export const fieldOfView = (lens: number) => 2 * Math.atan(HALF_FRAME / lens) * 180 / Math.PI;
export const lensOf = (fov: number) => HALF_FRAME / Math.tan(fov * Math.PI / 360);

/**
 * How wide a point that is out of focus becomes, in shares of the picture's height, for something
 * infinitely far away. Nearer things blur by how far they are from the focus (postprocess.ts).
 */
export function blurSize({ lens, focus, blur }: Pick<PhotoSettings, "lens" | "focus" | "blur">): number {
  if (blur <= 0) return 0;
  // From f/16 to f/1.2, evenly in stops.
  const opening = 16 * (1.2 / 16) ** blur, away = Math.max(focus * 1000, lens * 2);
  return lens * lens / (opening * (away - lens)) / (HALF_FRAME * 2);
}

/** The size of a photo in pixels: as large as 4K allows, in the shape of the view. */
export function photoSize(aspect: number, across = 3840, down = 2160): [number, number] {
  const width = Math.min(across, Math.round(down * aspect));
  return [width, Math.round(width / aspect)];
}

/** What the keys ask for as a step, slower close to the ground. */
export function drift(camera: THREE.Camera, keys: ReadonlySet<string>, delta: number, lowest: number): THREE.Vector3 {
  const has = (...names: string[]) => names.some((name) => keys.has(name)) ? 1 : 0;
  const way = new THREE.Vector3(has("d", "arrowright") - has("a", "arrowleft"), 0, has("s", "arrowdown") - has("w", "arrowup")).applyQuaternion(camera.quaternion);
  way.y += has("e") - has("q");
  if (way.lengthSq() > 1) way.normalize();
  const high = Math.max(0, camera.position.y - lowest);
  return way.multiplyScalar(delta * (2.2 + Math.min(20, high * 0.4)) * (has("shift") ? 4 : 1));
}

/** Fly one step, above the ground, below `ceiling` and at most `reach` metres from the middle of the world. */
export function fly(camera: THREE.Camera, keys: ReadonlySet<string>, delta: number, surface: (x: number, z: number) => number, reach: number, ceiling: number) {
  const { position } = camera, clamp = THREE.MathUtils.clamp, lowest = (x: number, z: number) => surface(x, z) + 0.12;
  const next = drift(camera, keys, delta, lowest(position.x, position.z)).add(position), x = clamp(next.x, -reach, reach), z = clamp(next.z, -reach, reach);
  position.set(x, clamp(next.y, lowest(x, z), Math.max(ceiling, lowest(x, z))), z);
}
