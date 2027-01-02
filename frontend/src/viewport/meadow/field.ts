import * as THREE from "three";
import { Places, type Plant, type Slots } from "./places";

const { smoothstep } = THREE.MathUtils;
/** Steps in which a tile's plants are sorted by how soon they shrink away. */
const STEPS = 64;

/**
 * Sorts a tile's slots by how much room each plant needs, and counts them.
 *
 * `need` holds four numbers for each slot of the whole square, the last of them how much room its
 * plant needs: 0 grows anywhere, 1 or more never. `slots` receives the ones that can grow, the
 * least demanding first. Returns how many need less than each 64th of full room.
 */
export function sortSlots(need: Float32Array, side: number, across: number, column: number, row: number, slots: Float32Array): Uint16Array {
  const count = new Uint16Array(STEPS + 1), step = new Uint8Array(across * across).fill(255);
  for (let z = 0; z < across; z++) for (let x = 0; x < across; x++) {
    const value = need[((row * across + z) * side + column * across + x) * 4 + 3];
    if (!(value < 1)) continue;
    const at = Math.max(0, Math.floor(value * STEPS));
    step[z * across + x] = at;
    count[at + 1]++;
  }
  for (let i = 0; i < STEPS; i++) count[i + 1] += count[i];
  const next = count.slice();
  step.forEach((at, slot) => { if (at < 255) slots[next[at]++] = slot; });
  return count;
}

/** How a plant is spread over the ground. */
export interface Spread {
  /** Metres from you where it starts and where it ends. */
  from?: number;
  reach: number;
  /** Metres between slots, and how many of them it fills. */
  gap: number;
  amount: number;
  /** Tiles from one side of the square around you to the other. */
  tiles?: number;
  /** Fields with the same salt and gap have their plants at the same places. */
  salt?: number;
  /** Hears where the plants stand and of what kind they are, four numbers for each slot, whenever the square around you has moved. */
  told?: (roots: Float32Array, kinds: Float32Array) => void;
}

/** The surface whose colour a plant takes, and what each kind of land has of it (places.ts). */
export interface Lands { layer: number; kinds: THREE.Vector3[] }

interface Tile {
  mesh: THREE.Mesh;
  round: THREE.Sphere;
  /** The tile's shapes, with all their joints first. They share the list of slots to draw. */
  shapes: THREE.InstancedBufferGeometry[];
  slots: THREE.InstancedBufferAttribute;
  middle: THREE.Vector3;
  half: number;
  x: number;
  z: number;
  /** What is known about which slots grow, or null while the graphics card hasn't said. */
  count: Uint16Array | null;
}

const UNUSED = new THREE.BufferAttribute(new Float32Array(3), 3);

/**
 * One kind of plant on the ground around the camera.
 *
 * Its slots are a square that moves with the camera, cut into tiles that stay where they are in the
 * world. Only tiles in view are drawn. Which slots of a tile hold a plant at all is read back from
 * the graphics card a moment after the tile came near, so empty ground costs nothing.
 */
export class Field {
  readonly slots: Slots;
  private tiles: Tile[];
  private across: number;
  private wide: number;
  private from: number;
  readonly reach: number;
  private each: number;
  private home = new THREE.Vector2(Infinity, 0);
  private stamp = "";
  /** Counts the times the places were drawn, so that an answer that comes too late is dropped. */
  private drawn = 0;
  private asked = false;
  private needs: Float32Array;
  private material: THREE.Material;
  private told: Spread["told"];
  private kinds: Float32Array | null = null;

  constructor(
    group: THREE.Group, plant: Plant, { from = 0, reach, gap, amount, layer, kinds, tiles = 6, told }: Spread & Lands, salt: number,
    shapes: THREE.BufferGeometry[], makeMaterial: (slots: Slots, uniforms: Record<string, THREE.IUniform>) => THREE.Material,
    private range: (x: number, z: number, wide: number) => [number, number],
  ) {
    // The camera is at most half a tile from the middle, so the square always holds the whole reach.
    this.each = Math.max(2, Math.ceil(reach / (tiles / 2 - 0.5) / gap));
    this.across = tiles; this.wide = this.each * gap; this.from = from; this.reach = reach;
    this.slots = Places.slots(plant, gap, this.each * tiles, salt, amount, layer, kinds);
    this.needs = new Float32Array(this.slots.side ** 2 * 4);
    this.told = told;
    if (told) this.kinds = new Float32Array(this.needs.length);
    const [root, lie, kind, tint] = this.slots.target.textures;
    this.material = makeMaterial(this.slots, {
      meadowRoot: { value: root }, meadowLie: { value: lie }, meadowKind: { value: kind }, meadowTint: { value: tint },
      coverGap: { value: gap }, coverFrom: { value: from }, coverReach: { value: reach },
      coverTile: { value: this.each }, coverSide: { value: this.slots.side }, coverSalt: { value: salt },
    });
    this.tiles = Array.from({ length: tiles * tiles }, () => {
      const slots = new THREE.InstancedBufferAttribute(new Float32Array(this.each ** 2), 1).setUsage(THREE.DynamicDrawUsage);
      const ready = shapes.map((shape) => {
        const geometry = new THREE.InstancedBufferGeometry();
        geometry.setIndex(shape.index);
        for (const [name, attribute] of Object.entries(shape.attributes)) geometry.setAttribute(name, attribute);
        // Plants work out which way they face as they are drawn. Without a normal, three.js would take them for flat.
        if (!shape.attributes.normal) geometry.setAttribute("normal", UNUSED);
        return geometry.setAttribute("slot", slots) as THREE.InstancedBufferGeometry;
      });
      const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(ready[0], this.material), round = new THREE.Sphere();
      // The shapes are only drawn at their place by the graphics card, so each tile says itself where it is.
      Object.assign(mesh, { boundingSphere: round });
      mesh.receiveShadow = true;
      mesh.raycast = () => {};
      group.add(mesh);
      return { mesh, round, shapes: ready, slots, middle: new THREE.Vector3(), half: 0, x: Infinity, z: Infinity, count: null };
    });
  }

  /** Tiles that are new here, or all of them when the ground changed, start with every slot. */
  private lay(all: boolean) {
    const { across, wide, each } = this, half = across / 2;
    for (let row = 0; row < across; row++) for (let column = 0; column < across; column++) {
      // A tile's place in the pictures and in this list is its place in the world, counted round and round.
      const turn = (value: number, first: number) => first + ((value - first) % across + across) % across;
      const x = turn(column, this.home.x - half), z = turn(row, this.home.y - half), tile = this.tiles[row * across + column];
      if (!all && tile.x === x && tile.z === z) continue;
      const [low, high] = this.range(x * wide, z * wide, wide), tall = (high - low) / 2;
      Object.assign(tile, { x, z, count: null, half: Math.hypot(wide * Math.SQRT1_2, tall) });
      tile.mesh.position.set(x * wide, low, z * wide);
      tile.middle.set((x + 0.5) * wide, low + tall, (z + 0.5) * wide);
      // Room for plants at the tile's edge, which lean out of it, and for grass that somebody made tall.
      tile.round.set(new THREE.Vector3(wide / 2, tall, wide / 2), tile.half + this.slots.gap + 3);
      for (let i = 0; i < each ** 2; i++) tile.slots.array[i] = i;
      tile.slots.needsUpdate = true;
    }
  }

  /** Asks the graphics card which slots grow. The picture goes on without the answer. */
  private async ask(renderer: THREE.WebGLRenderer) {
    if (this.asked) return;
    this.asked = true;
    const { side, target } = this.slots, drawn = this.drawn;
    const known = await Promise.all([
      renderer.readRenderTargetPixelsAsync(target, 0, 0, side, side, this.needs),
      this.kinds && renderer.readRenderTargetPixelsAsync(target, 0, 0, side, side, this.kinds, undefined, 2),
    ]).then(() => true, () => false);
    this.asked = false;
    if (!known || !this.tiles.length) return;
    if (drawn !== this.drawn) return void this.ask(renderer);
    this.tiles.forEach((tile, index) => {
      if (tile.count) return;
      tile.count = sortSlots(this.needs, side, this.each, index % this.across, Math.floor(index / this.across), tile.slots.array as Float32Array);
      tile.slots.needsUpdate = true;
    });
    if (this.kinds) this.told?.(this.needs, this.kinds);
  }

  /** `stamp` changes with the ground. Nothing is drawn when `seen` is false. */
  update(renderer: THREE.WebGLRenderer, eye: THREE.Vector3, places: Places, stamp: string, seen: boolean) {
    const { wide, from, reach } = this;
    if (seen) {
      const x = Math.round(eye.x / wide), z = Math.round(eye.z / wide), changed = this.stamp !== stamp;
      if (changed || x !== this.home.x || z !== this.home.y) {
        this.home.set(x, z);
        this.stamp = stamp;
        this.lay(changed);
        this.drawn++;
        places.draw(renderer, this.slots, new THREE.Vector2(x - this.across / 2, z - this.across / 2).multiplyScalar(this.each));
        void this.ask(renderer);
      }
    }
    for (const { mesh, middle, half, shapes, count, slots } of this.tiles) {
      const away = middle.distanceTo(eye), near = Math.max(0, away - half);
      // The most room a plant of this tile has, as the shader works it out for each of them.
      const room = (1 - smoothstep(near, reach * 0.45, reach)) * (from ? smoothstep(away + half, from * 0.55, from) : 1);
      const shape = shapes[near < reach * 0.3 ? 0 : shapes.length - 1], plants = count ? count[Math.ceil(room * STEPS)] : slots.count;
      mesh.visible = seen && room > 0 && plants > 0;
      shape.instanceCount = plants;
      mesh.geometry = shape;
    }
  }

  dispose() {
    for (const { shapes } of this.tiles) for (const shape of shapes) shape.dispose();
    this.tiles = [];
    this.material.dispose();
    this.slots.target.dispose();
  }
}
