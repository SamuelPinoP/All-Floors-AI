import * as THREE from "three";

/** What is still getting ready: how many things of how many have what they need. */
export interface Waiting { done: number; total: number }

type Drawable = THREE.Object3D & { isMesh?: boolean; isPoints?: boolean; isLine?: boolean; isSprite?: boolean; geometry?: THREE.BufferGeometry; material?: THREE.Material | THREE.Material[] };
interface Program { usedTimes: number; isReady(): boolean }
interface Known { programs?: Map<string, Program>; currentProgram?: Program; __version?: number }
interface Held { layers: number; materials: THREE.Material[]; since: number; built: boolean; round: number }

/** Nothing waits longer than this, whatever the graphics card says. In milliseconds. */
const LONGEST = 20_000;
/** What one picture may spend on sending pictures and shapes: while nobody sees the world yet, and later. */
const SHARE = { opening: { ms: 14, bytes: 24e6 }, later: { ms: 4, bytes: 6e6 } };

const isDrawable = (object: Drawable) => object.isMesh || object.isPoints || object.isLine || object.isSprite;
/** The same material is built once more for each of these ways to draw it. */
const wayOf = (object: Drawable) => {
  const { isInstancedMesh, isSkinnedMesh, isBatchedMesh, instanceColor, morphTexture } = object as THREE.InstancedMesh & { isSkinnedMesh?: boolean; isBatchedMesh?: boolean };
  return 1 << ((isInstancedMesh ? 1 : 0) + (isSkinnedMesh ? 2 : 0) + (instanceColor ? 4 : 0)) | (isBatchedMesh ? 256 : 0) | (morphTexture ? 512 : 0) | (object.isPoints ? 1024 : 0);
};

/**
 * Where everything new waits until the graphics card has all it needs to draw it. A look that it has never seen has to be
 * built first, which takes from a moment to seconds, and the first picture with that look used to stop until it was done
 * (#527, #532). Here the card builds it beside the running world, pictures and shapes are sent a few at a time, and only
 * then the thing is shown.
 */
export class Wings {
  /** Nothing of a new world shows until all of it can. */
  opening = false;
  private held = new Map<Drawable, Held>();
  private ways = new WeakMap<THREE.Material, number>();
  private shown = new WeakSet<Drawable>();
  private kept = new WeakSet<Program>();
  private total = 0;
  private round = 0;

  constructor(private renderer: THREE.WebGLRenderer, private now = () => performance.now()) {}

  /** What still waits, or null when everything can be seen. */
  get waiting(): Waiting | null {
    if (!this.held.size) return null;
    // Half of it is having a look built, the other half sending it.
    const unbuilt = [...this.held.values()].filter(({ built }) => !built).length;
    return { done: Math.floor(this.total - (this.held.size + unbuilt) / 2), total: this.total };
  }

  /**
   * Call before each picture. Finds what is new in the scene, has it built, and lets out what is ready. `target` is what
   * the scene is drawn into, because a look is built for that. With `atOnce`, only a look that was never built waits: a
   * world that is put together again after a change must not blink.
   */
  usher(scene: THREE.Scene, camera: THREE.Camera, target: THREE.WebGLRenderTarget | null, atOnce = false) {
    const { held } = this, now = this.now(), found: Drawable[] = [], round = ++this.round;
    scene.traverse((object: Drawable) => {
      if (!isDrawable(object) || !object.material) return;
      const waits = held.get(object);
      if (waits) { waits.round = round; return; }
      const way = wayOf(object), materials = Array.isArray(object.material) ? object.material : [object.material];
      if (materials.every((material) => (this.ways.get(material) ?? 0) & way)) { this.shown.add(object); return; }
      for (const material of materials) this.ways.set(material, (this.ways.get(material) ?? 0) | way);
      // Something that somebody sees already stays, in its new look.
      if (this.shown.has(object)) return;
      found.push(object);
      held.set(object, { layers: object.layers.mask, materials, since: now, built: false, round });
      object.layers.mask = 0;
    });
    // Whatever left the world meanwhile isn't waited for.
    for (const [object, { layers, round: last }] of held) if (last !== round) { object.layers.mask = layers; held.delete(object); this.total--; }
    if (found.length) {
      this.total = held.size === found.length ? found.length : this.total + found.length;
      this.prepare(scene, camera, target);
    }
    if (held.size) this.release(now, atOnce);
    else this.total = 0;
  }

  /** Has the looks of something built that isn't in the world yet, such as spells, so that its first moment is like every other. */
  prepare(scene: THREE.Object3D, camera: THREE.Camera, target: THREE.WebGLRenderTarget | null) {
    const { renderer } = this, before = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    renderer.compile(scene, camera);
    renderer.setRenderTarget(before);
    this.keep();
  }

  /** A look that nothing wears any more would be thrown away, and built again for the next thing that has it. */
  private keep() {
    for (const program of (this.renderer.info.programs ?? []) as unknown as Program[]) if (!this.kept.has(program)) { this.kept.add(program); program.usedTimes++; }
  }

  /** Lets out what is ready, as much as one picture has time for. */
  private release(now: number, atOnce: boolean) {
    const { held } = this, limit = this.opening ? SHARE.opening : SHARE.later, began = this.now();
    let bytes = 0;
    for (const item of held.values()) item.built ||= now - item.since > LONGEST || item.materials.every((material) => isBuilt(this.renderer, material));
    // A new world is complete when it shows.
    if (this.opening && [...held.values()].some(({ built }) => !built)) return;
    for (const [object, item] of held) {
      if (!item.built) continue;
      if (!atOnce) {
        if (this.now() - began > limit.ms || bytes > limit.bytes) return;
        if (!this.send(item.materials, began + limit.ms)) return;
        bytes += this.weigh(object);
      }
      object.layers.mask = item.layers;
      this.shown.add(object);
      held.delete(object);
    }
  }

  /** Sends the pictures of a look to the graphics card. False when the time is up before all are there. */
  private send(materials: THREE.Material[], until: number): boolean {
    for (const material of materials) for (const picture of picturesOf(material)) {
      if (!picture.version || knownOf(this.renderer, picture).__version === picture.version) continue;
      if (this.now() > until) return false;
      this.renderer.initTexture(picture);
    }
    return true;
  }

  /** How much of a shape has yet to be sent. */
  private weigh({ geometry }: Drawable): number {
    if (!geometry || this.sent.has(geometry)) return 0;
    this.sent.add(geometry);
    return Object.values(geometry.attributes).reduce((sum, { array }) => sum + (array?.byteLength ?? 0), geometry.index?.array.byteLength ?? 0);
  }
  private sent = new WeakSet<THREE.BufferGeometry>();

  /** Everything shows at once, ready or not. */
  open() {
    for (const [object, { layers }] of this.held) { object.layers.mask = layers; this.shown.add(object); }
    this.held.clear();
    this.total = 0;
    this.opening = false;
  }
}

const knownOf = (renderer: THREE.WebGLRenderer, thing: object) => (renderer.properties as unknown as { get(thing: object): Known }).get(thing);

/** Whether the graphics card has built a look. Asking doesn't stop it. */
export function isBuilt(renderer: THREE.WebGLRenderer, material: THREE.Material): boolean {
  const { programs, currentProgram } = knownOf(renderer, material);
  return programs?.size ? [...programs.values()].every((program) => program.isReady()) : currentProgram?.isReady() ?? true;
}

/** The pictures that a material draws with, in its own slots and in what its own code gets. */
function* picturesOf(material: THREE.Material): Generator<THREE.Texture> {
  const values = [...Object.values(material), ...Object.values((material as THREE.ShaderMaterial).uniforms ?? {}).map((uniform) => uniform?.value)];
  for (const value of values) for (const one of Array.isArray(value) ? value : [value]) {
    if ((one as THREE.Texture | null)?.isTexture && !(one as THREE.Texture).isRenderTargetTexture && !(one as THREE.DepthTexture).isDepthTexture && !(one as THREE.CubeTexture).isCubeTexture) yield one as THREE.Texture;
  }
}
