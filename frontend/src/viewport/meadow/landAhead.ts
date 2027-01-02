import * as THREE from "three";

/** Points along each side of the piece of land, metres between them, and how far somebody walks before the next piece is measured. */
const SIDE = 128, CELL = 2.5, STEP = 30;
/** How many rows of it are measured in one frame. */
const ROWS = 6;

/**
 * How high the land is around somebody who walked far out of the world. The map that plants stand on ends a little past the
 * world's edge, and one of all the land out there would be huge. So a piece goes along with whoever walks there: it is measured
 * a few rows a frame, and takes the place of the last one when it is whole.
 */
export class LandAhead {
  readonly texture: THREE.DataTexture;
  /** Its corner, its cell, and its points per side, or 0 while there is none. */
  readonly map = { value: new THREE.Vector4(0, 0, CELL, 0) };
  private coming = new Float32Array(SIDE * SIDE);
  private home: THREE.Vector2 | null = null;
  private next: THREE.Vector2 | null = null;
  private row = 0;

  /** `edge` is how many metres from the middle the map of the world itself ends. */
  constructor(private height: (x: number, z: number) => number, private edge: number) {
    this.texture = new THREE.DataTexture(new Float32Array(SIDE * SIDE), SIDE, SIDE, THREE.RedFormat, THREE.FloatType);
    this.texture.needsUpdate = true;
  }

  /** Once a frame: where the eyes are, and how far from them plants grow. */
  update({ x, z }: { x: number; z: number }, reach: number) {
    if (Math.max(Math.abs(x), Math.abs(z)) + reach + STEP < this.edge) {
      if (this.home) { this.home = this.next = null; this.map.value.w = 0; }
      return;
    }
    const spot = new THREE.Vector2(Math.round(x / STEP) * STEP, Math.round(z / STEP) * STEP), wide = SIDE * CELL / 2;
    // Whoever arrives all at once, as a saved game does, can't wait for it.
    const waits = this.home && Math.max(Math.abs(x - this.home.x), Math.abs(z - this.home.y)) + reach < wide;
    if (!this.next && !this.home?.equals(spot) || this.next && !waits && !this.next.equals(spot)) { this.next = spot; this.row = 0; }
    if (!this.next) return;
    const corner = this.next.clone().subScalar((SIDE - 1) * CELL / 2);
    for (const last = waits ? Math.min(SIDE, this.row + ROWS) : SIDE; this.row < last; this.row++) {
      for (let i = 0; i < SIDE; i++) this.coming[this.row * SIDE + i] = this.height(corner.x + i * CELL, corner.y + this.row * CELL);
    }
    if (this.row < SIDE) return;
    (this.texture.image.data as Float32Array).set(this.coming);
    this.texture.needsUpdate = true;
    this.map.value.set(corner.x, corner.y, CELL, SIDE);
    this.home = this.next;
    this.next = null;
  }

  /** The heights it knows in a square. */
  *over(x: number, z: number, wide: number): Generator<number> {
    const { x: left, y: top, z: cell, w: side } = this.map.value, data = this.texture.image.data as Float32Array;
    const from = (value: number, corner: number) => Math.max(0, Math.floor((value - corner) / cell)), to = (value: number, corner: number) => Math.min(side - 1, Math.ceil((value + wide - corner) / cell));
    for (let row = from(z, top); row <= to(z, top); row++) for (let column = from(x, left); column <= to(x, left); column++) yield data[row * side + column];
  }

  dispose() { this.texture.dispose(); }
}
