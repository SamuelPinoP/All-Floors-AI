import * as THREE from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import type { Preview } from "../../types";
import type { SkyState } from "../skyModel";
import type { TerrainSurface } from "../terrainSurface";
import { BOUNCE_MARK } from "../worldShading";
import { bodiesIn, landPicture, type Body } from "./bodies";
import { BODY, FLAT, FLOORS_ACROSS, GLOW, LAND, LOOK, PACK } from "./shaders";

export interface BounceDetail {
  /** Spots of the box around the viewer: along each side, and upwards. Both are multiples of 16. */
  cells: [number, number];
  /** Directions each probe looks in. */
  rays: number;
}

/** Sunlit things send out a little more than they really would, so that a coloured wall shows on its neighbours. */
const GAIN = 1.5;
/** Metres per spot, close up. Seen from further away, the box grows by doubling them. */
const CELL = 1, TALL = 1.25;
/** Bounces after the first, each from a whole round of drawing. */
const ROUNDS = 3;
/** Frames over which one round is drawn while the sun moves. */
const PARTS = 16;

/** Where the box around the viewer stands: its lowest corner and how large a spot is. */
export interface Box { corner: [number, number, number]; cell: number }

/**
 * The box for a viewer who looks at `focus` and needs `near` metres around it. It moves in steps
 * of 16 spots, so each probe stays where it is in the world and shade holds still.
 */
export function boxAround(focus: { x: number; z: number }, ground: number, near: number, [across, tall]: [number, number], before: Box | null = null): Box {
  const cell = CELL * 2 ** Math.max(0, Math.ceil(Math.log2(near * 2.2 / (across * CELL)) - 0.01)), step = cell * 16, half = across * cell / 2;
  // Below the ground there is little to see, but land falls away on a slope.
  const place = (value: number, last: number | undefined) => last !== undefined && Math.abs(last + half - value) < step * 0.75 ? last : Math.round((value - half) / step) * step;
  const kept = before?.cell === cell ? before.corner : undefined, rise = cell * TALL * 8, wanted = ground - tall * cell * TALL * 0.22;
  const low = kept && Math.abs(kept[1] - wanted) < rise ? kept[1] : Math.round(wanted / rise) * rise;
  return { corner: [place(focus.x, kept?.[0]), low, place(focus.z, kept?.[2])], cell };
}

/**
 * Light that bounces: shade takes light and colour from what is lit around it, and narrow streets,
 * courts and the ground under trees are darker than an open field.
 *
 * The world around the viewer becomes a box of spots, each with a colour and how much of it is
 * filled. Every spot gets the sun, the lamps and what bounced before, and probes between them look
 * around for that light. All of it stays in the world's own places, so nothing swims when the
 * camera moves. It is drawn in full when the box moves and a part per frame while the sun does,
 * and costs nothing in between.
 */
export class Bounce {
  /** Carries the probes to every material, the way the lamps' map travels (worldShading.ts). */
  readonly light = new THREE.SpotLight(0xffffff, 1, 0, 0.1, 0, BOUNCE_MARK);
  private matter: THREE.WebGL3DRenderTarget;
  private glow: THREE.WebGL3DRenderTarget;
  private seen: THREE.WebGLRenderTarget;
  private atlases: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private quad = new FullScreenQuad();
  private space = { corner: { value: new THREE.Vector3() }, extent: { value: new THREE.Vector3(1, 1, 1) }, cells: { value: new THREE.Vector3() } };
  private snow = { value: 0 };
  private high = { value: 0 };
  private land: THREE.ShaderMaterial;
  private sources: THREE.ShaderMaterial;
  private look: THREE.ShaderMaterial;
  private pack: THREE.ShaderMaterial;
  private bodies: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private stage = new THREE.Scene();
  private camera = new THREE.Camera();
  private pictures: THREE.DataTexture[] = [];
  private world: ((x: number, z: number) => number) | null = null;
  private box: Box | null = null;
  /** Rounds still to draw, and how far the one under way is. */
  private rounds = 0;
  private part = 0;
  private front = 0;
  private stale = false;
  private started = false;

  constructor(private renderer: THREE.WebGLRenderer, private detail: BounceDetail, private lamps: THREE.SpotLight, private wide: THREE.DirectionalLight) {
    const [across, tall] = detail.cells, probes = across / 2, floors = tall / 2, rows = floors / FLOORS_ACROSS;
    const volume = (type: THREE.TextureDataType) => {
      const target = new THREE.WebGL3DRenderTarget(across, across, tall, { depthBuffer: false, type });
      target.texture.minFilter = target.texture.magFilter = THREE.LinearFilter;
      return target;
    };
    this.matter = volume(THREE.UnsignedByteType);
    this.glow = volume(THREE.HalfFloatType);
    this.glow.texture.minFilter = THREE.LinearMipmapLinearFilter;
    const flat = (height: number, count = 1) => new THREE.WebGLRenderTarget(probes * FLOORS_ACROSS, height, { depthBuffer: false, type: THREE.HalfFloatType, count });
    this.seen = flat(probes * rows, 4);
    this.atlases = [flat(probes * rows * 4), flat(probes * rows * 4)];
    this.space.cells.value.set(across, across, tall);
    const { space, snow, high } = this, vector = () => ({ value: new THREE.Vector3() }), number = (value = 0) => ({ value });
    const material = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, more: THREE.ShaderMaterialParameters = {}) => new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: FLAT, fragmentShader, uniforms: { ...space, ...uniforms }, depthTest: false, depthWrite: false, ...more,
    });
    this.land = material(LAND, { land: { value: null }, paint: { value: null }, landSize: number(1), landSpots: number(2), high, snow });
    const body = material(BODY.fragment, { high, snow }, {
      vertexShader: BODY.vertex, transparent: true, blending: THREE.CustomBlending, side: THREE.DoubleSide,
      blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    this.sources = material(GLOW, {
      matter: { value: this.matter.texture }, before: { value: null }, lampMap: { value: null }, wideShadow: { value: null }, beforeCorner: vector(), beforeExtent: vector(),
      sunWay: { value: new THREE.Vector3(0, 1, 0) }, sunLight: vector(), skyMean: vector(), lampPlace: { value: new THREE.Matrix4() }, shadowPlace: { value: new THREE.Matrix4() },
      level: number(), lampShine: number(), started: number(), shadowed: number(),
    });
    this.look = material(LOOK, {
      matter: { value: this.matter.texture }, glow: { value: this.glow.texture }, across: number(probes),
      zenith: vector(), horizon: vector(), sunGlow: vector(), sunSpot: vector(), under: vector(), shine: number(1),
    }, { defines: { RAYS: detail.rays, WIDTH: (1.9 / Math.sqrt(detail.rays) * 1.6).toFixed(3) } });
    this.pack = material(PACK, { parts: { value: this.seen.textures } });
    this.bodies = new THREE.Mesh(new THREE.InstancedBufferGeometry(), body);
    this.bodies.frustumCulled = false;
    this.stage.add(this.bodies);
    this.light.shadow.updateMatrices = () => undefined;
    this.light.map = this.atlases[0].texture;
    this.light.color.setRGB(0, 1, 0);
  }

  /** Read a new world, or one that was edited. */
  setWorld(preview: Preview, surface: Pick<TerrainSurface, "cover" | "use" | "look">, ground: (x: number, z: number) => number) {
    this.world = ground;
    this.place(bodiesIn(preview));
    for (const picture of this.pictures) picture.dispose();
    const { land, paint } = landPicture(preview, surface.cover, surface.use, surface.look.tints, surface.look.base), { uniforms } = this.land;
    this.pictures = [land, paint];
    uniforms.land.value = land;
    uniforms.paint.value = paint;
    uniforms.landSize.value = preview.terrain.size_m;
    uniforms.landSpots.value = preview.terrain.resolution;
    this.stale = true;
  }

  private place(bodies: Body[]) {
    const geometry = new THREE.InstancedBufferGeometry(), card = new THREE.PlaneGeometry(1, 1);
    geometry.index = card.index;
    geometry.setAttribute("position", card.attributes.position);
    const at = new Float32Array(bodies.length * 4), half = new Float32Array(bodies.length * 4), colour = new Float32Array(bodies.length * 3);
    bodies.forEach((body, i) => {
      at.set([...body.at, body.turn], i * 4);
      half.set([...body.half, body.form], i * 4);
      body.colour.toArray(colour, i * 3);
    });
    geometry.setAttribute("bodyAt", new THREE.InstancedBufferAttribute(at, 4));
    geometry.setAttribute("bodyHalf", new THREE.InstancedBufferAttribute(half, 4));
    geometry.setAttribute("bodyColour", new THREE.InstancedBufferAttribute(colour, 3));
    geometry.instanceCount = bodies.length;
    this.bodies.geometry.dispose();
    this.bodies.geometry = geometry;
    this.bodies.visible = bodies.length > 0;
  }

  /** Follow the hour and the weather. Changes that aren't `gradual` show at once. */
  apply(state: SkyState, under: readonly [number, number, number], gradual: boolean) {
    const { uniforms: look } = this.look, { uniforms: glow } = this.sources;
    look.zenith.value.fromArray(state.zenith);
    look.horizon.value.fromArray(state.horizon);
    look.sunGlow.value.fromArray(state.glow);
    look.sunSpot.value.fromArray(state.sunDirection);
    look.under.value.fromArray(under);
    look.shine.value = state.skyIntensity;
    glow.sunWay.value.fromArray(state.lightDirection).normalize();
    glow.sunLight.value.fromArray(state.light).multiplyScalar(state.lightIntensity * GAIN);
    glow.skyMean.value.fromArray(state.horizon).lerp(new THREE.Vector3(...state.zenith), 0.5).multiplyScalar(state.skyIntensity);
    glow.lampShine.value = state.lamps;
    this.rounds = Math.max(this.rounds, gradual ? 1 : ROUNDS);
    if (!gradual) this.stale = true;
  }

  /** Call once per frame. `near` is how many metres around `focus` matter most, and `lightning` brightens the sky's share. */
  update(focus: THREE.Vector3, near: number, snow: number, lightning: number) {
    this.light.color.g = 1 + lightning * 2.2;
    if (!this.world) return;
    const box = boxAround(focus, this.world(focus.x, focus.z), near, this.detail.cells, this.box);
    const moved = !this.box || box.cell !== this.box.cell || box.corner.some((value, i) => value !== this.box!.corner[i]);
    if (moved || this.stale || Math.abs(snow - this.snow.value) > 0.12) {
      this.stale = false;
      this.snow.value = snow;
      this.draw(() => {
        this.fill(box);
        this.round(this.started && moved ? 2 : 1);
      });
      this.rounds = ROUNDS - 1;
    } else if (this.rounds > 0) this.draw(() => this.step());
  }

  /** Do what a frame does while the sun moves, to find out what that costs. */
  again() {
    if (!this.box) return;
    this.rounds = Math.max(1, this.rounds);
    this.draw(() => this.step());
  }

  /** Draw everything that is still to come at once. For pictures of a world, not for a running view. */
  finish() {
    if (this.box) this.draw(() => { this.part = 0; this.round(ROUNDS); });
    this.rounds = 0;
  }

  /** Put the land and what stands on it into the box. */
  private fill(box: Box) {
    const [across, tall] = this.detail.cells, { sources, space } = this;
    // What is known so far belongs to the old box.
    sources.uniforms.beforeCorner.value.copy(space.corner.value);
    sources.uniforms.beforeExtent.value.copy(space.extent.value);
    this.box = box;
    this.part = 0;
    space.corner.value.set(...box.corner);
    space.extent.value.set(across * box.cell, tall * box.cell * TALL, across * box.cell);
    for (let floor = 0; floor < tall; floor++) {
      this.high.value = box.corner[1] + (floor + 0.5) * box.cell * TALL;
      this.renderer.setRenderTarget(this.matter, floor);
      this.paint(this.land);
      if (this.bodies.visible) this.renderer.render(this.stage, this.camera);
    }
  }

  /** The light everything sends out, on some of the floors. */
  private shed(from: number, to: number) {
    const { uniforms } = this.sources, { glow, lamps, wide } = this, tall = this.detail.cells[1];
    uniforms.before.value = this.atlases[this.front].texture;
    uniforms.started.value = this.started ? 1 : 0;
    uniforms.lampMap.value = lamps.map;
    uniforms.lampPlace.value.copy(lamps.shadow.matrix);
    if (!lamps.map) uniforms.lampShine.value = 0;
    uniforms.wideShadow.value = wide.shadow.map?.depthTexture ?? null;
    uniforms.shadowed.value = wide.shadow.map ? 1 : 0;
    uniforms.shadowPlace.value.copy(wide.shadow.matrix);
    for (let floor = from; floor < to; floor++) {
      uniforms.level.value = floor;
      // The coarser copies are made once, after the last floor.
      glow.texture.generateMipmaps = floor === tall - 1;
      this.renderer.setRenderTarget(glow, floor);
      this.paint(this.sources);
    }
  }

  /** What the probes see, in some rows of their picture. */
  private gather(from: number, to: number) {
    const { seen } = this;
    seen.scissorTest = true;
    seen.scissor.set(0, Math.floor(seen.height * from), seen.width, Math.ceil(seen.height * to) - Math.floor(seen.height * from));
    this.renderer.setRenderTarget(seen);
    this.paint(this.look);
  }

  private turn() {
    const next = 1 - this.front, { space: { corner, extent }, sources: { uniforms }, light } = this;
    this.renderer.setRenderTarget(this.atlases[next]);
    this.paint(this.pack);
    this.front = next;
    this.started = true;
    uniforms.beforeCorner.value.copy(corner.value);
    uniforms.beforeExtent.value.copy(extent.value);
    light.map = this.atlases[next].texture;
    light.color.r = 1;
    // From a place in the world to the box: east, south, up.
    const { x, y, z } = extent.value, { x: a, y: b, z: c } = corner.value;
    light.shadow.matrix.set(1 / x, 0, 0, -a / x, 0, 0, 1 / z, -c / z, 0, 1 / y, 0, -b / y, 0, 0, 0, 1);
  }

  private round(times: number) {
    for (let i = 0; i < times; i++) {
      this.shed(0, this.detail.cells[1]);
      this.gather(0, 1);
      this.turn();
    }
  }

  private step() {
    const half = PARTS / 2, tall = this.detail.cells[1], part = this.part++;
    if (part < half) this.shed(Math.floor(tall * part / half), Math.floor(tall * (part + 1) / half));
    else this.gather((part - half) / half, (part - half + 1) / half);
    if (this.part < PARTS) return;
    this.turn();
    this.part = 0;
    this.rounds--;
  }

  private paint(material: THREE.ShaderMaterial) {
    this.quad.material = material;
    this.quad.render(this.renderer);
  }

  /** Leaves the renderer as it was. */
  private draw(work: () => void) {
    const { renderer } = this, before = renderer.getRenderTarget(), { autoClear } = renderer, shadows = renderer.shadowMap.needsUpdate;
    renderer.autoClear = false;
    work();
    renderer.autoClear = autoClear;
    renderer.shadowMap.needsUpdate = shadows;
    renderer.setRenderTarget(before);
  }

  dispose() {
    this.light.map = null;
    this.light.dispose();
    for (const item of [this.matter, this.glow, this.seen, ...this.atlases, ...this.pictures, this.land, this.sources, this.look, this.pack, this.bodies.material, this.bodies.geometry, this.quad]) item.dispose();
  }
}
