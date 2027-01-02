import * as THREE from "three";
import type { AtmosphereSettings } from "../types";
import { Clouds } from "./clouds";
import { shadowTurns } from "./shadowTurns";
import type { Quality } from "./quality";
import { applySky, createSkyDomeMaterial, createSkyUniforms } from "./skyDome";
import { createReflectionSky } from "./skyEnvironment";
import { skyState, type SkyState } from "./skyModel";
import { AIR, CLOUD_MARK, HAZE_HEIGHT, installWorldShading } from "./worldShading";

interface Layer {
  light: THREE.DirectionalLight;
  centre: THREE.Vector3;
  radius: number;
  direction: THREE.Vector3;
  /** Something it shows changed. It is drawn again when its turn comes. */
  stale: boolean;
  /** When it was drawn last, in milliseconds. */
  at: number;
}

/** The sun or moon, the sky around the world, its haze and the light it sends from all sides. */
export class LightRig {
  readonly group = new THREE.Group();
  readonly uniforms = createSkyUniforms();
  state: SkyState | null = null;
  private settings: AtmosphereSettings | null = null;
  private dome: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private layers: Layer[] = [];
  private generator: THREE.PMREMGenerator;
  /** Brings the clouds' shadows, and the snow and water that lie on things, to every material (worldShading.ts). */
  private carrier = new THREE.SpotLight(0x000000, 1, 0, 0.1, 0, CLOUD_MARK);
  private flashing = 0;
  /** Clouds with depth, from medium quality up. */
  readonly clouds: Clouds | null = null;
  private environment: THREE.WebGLRenderTarget | null = null;
  private environmentKey = "";
  private environmentAt = -Infinity;
  private size = 800;
  private tall = 100;

  constructor(private scene: THREE.Scene, private renderer: THREE.WebGLRenderer, private quality: Quality) {
    installWorldShading();
    this.generator = new THREE.PMREMGenerator(renderer);
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 20), createSkyDomeMaterial(this.uniforms, quality.detailedGround, Boolean(quality.clouds)));
    this.dome.frustumCulled = false;
    // After everything solid, which hides most of it.
    this.dome.renderOrder = 1000;
    this.group.add(this.dome);
    for (let i = 0; i < quality.shadowLayers; i++) {
      // Only the first light shines. The others lend it their shadow maps (worldShading.ts).
      const light = new THREE.DirectionalLight(0xffffff, 0);
      light.castShadow = true;
      light.shadow.mapSize.set(quality.shadowSize, quality.shadowSize);
      light.shadow.autoUpdate = false;
      light.shadow.radius = i === 0 ? 1.6 : 1.2;
      this.group.add(light, light.target);
      this.layers.push({ light, centre: new THREE.Vector3(Infinity, 0, 0), radius: 0, direction: new THREE.Vector3(), stale: false, at: 0 });
    }
    this.carrier.shadow.updateMatrices = () => undefined;
    this.carrier.visible = false;
    this.group.add(this.carrier);
    if (quality.clouds) {
      this.clouds = new Clouds(renderer, this.uniforms, this.carrier, quality.clouds);
      this.carrier.visible = true;
    }
    this.group.visible = false;
    scene.add(this.group);
  }

  get active(): boolean { return this.group.visible; }

  /** The lights whose shadow maps say where the sun reaches, the sharpest first. */
  get suns(): THREE.DirectionalLight[] { return this.layers.map(({ light }) => light); }

  /** The glow a big city throws on the night sky above it, or null for dark country. */
  city: readonly [number, number, number] | null = null;

  /** Set the size of the world the light has to cover. */
  setWorld(size: number, tallest: number) {
    this.size = size;
    this.tall = Math.max(40, tallest);
    for (const layer of this.layers) layer.radius = 0;
  }

  /** Where the light will come from at an hour, in the current weather. */
  lightAt(hour: number): readonly number[] {
    return this.settings ? skyState({ ...this.settings, hour }, this.size).lightDirection : [0.6, 0.5, 0.6];
  }

  /** Without haze, as when the whole world is looked at from outside. */
  clear = false;

  /** The colour and thickness of the water around the viewer's eyes. Null in the air. */
  private sunk: { colour: number[]; density: number } | null = null;

  /** The viewer's eyes are under water, or come out of it. */
  dive(water: { colour: number[]; density: number } | null, eyes: number) {
    this.dome.visible = !water;
    this.sunk = water && { ...water, density: water.density / (Math.exp(-Math.max(eyes, -40) / HAZE_HEIGHT) + AIR) };
    this.haze();
  }

  private haze() {
    const { sunk, state } = this, fog = this.scene.fog;
    if (!state || !(fog instanceof THREE.FogExp2)) return;
    const [r, g, b] = sunk?.colour ?? state.haze;
    fog.color.setRGB(r, g, b);
    fog.density = sunk ? sunk.density : (this.clear ? 0 : state.hazeDensity) + this.closing * 0.05;
  }

  private closing = 0;

  /** The haze closes in, up to 1, where there is no mist in the air to do it. */
  closeIn(amount: number) {
    if (amount === this.closing) return;
    this.closing = amount;
    this.haze();
  }

  /** `gradual` is for a moving sun: its reflections are redrawn at most twice a second. */
  apply(settings: AtmosphereSettings, gradual = false) {
    this.settings = settings;
    const state = skyState(settings, this.size), { city } = this;
    if (city && state.night > 0) for (const part of ["horizon", "haze"] as const) state[part] = state[part].map((value, i) => value + city[i] * state.night) as typeof state.haze;
    this.state = state;
    this.group.visible = true;
    this.scene.background = null;
    applySky(this.uniforms, state);
    this.clouds?.apply(state, this.size, gradual);
    this.layers.forEach(({ light }, index) => {
      light.color.setRGB(...state.light);
      light.intensity = index === 0 ? state.lightIntensity : 0;
    });
    if (!(this.scene.fog instanceof THREE.FogExp2)) this.scene.fog = new THREE.FogExp2(0xffffff, 0);
    this.haze();
    this.renderer.toneMappingExposure = state.exposure;
    this.scene.environmentIntensity = state.skyIntensity;
    const key = [state.zenith, state.horizon, state.glow, state.sunDirection].flat().map((v) => v.toFixed(2)).join();
    const now = performance.now();
    if (key !== this.environmentKey && (!gradual || now - this.environmentAt > 500)) {
      this.environmentKey = key;
      this.environmentAt = now;
      const picture = createReflectionSky(state);
      const next = this.generator.fromEquirectangular(picture);
      picture.dispose();
      this.scene.environment = next.texture;
      this.environment?.dispose();
      this.environment = next;
    }
  }

  /** Lay snow and water on the land, each from 0 to 1, and light it up with `lightning`. */
  weather({ snow, wet }: { snow: number; wet: number }, lightning: number) {
    const { carrier, layers, state } = this;
    carrier.color.setRGB(snow, wet, 0);
    // Without clouds to carry, dry weather costs nothing.
    carrier.visible = Boolean(this.clouds) || snow + wet > 0.004;
    if (!state || (!lightning && !this.flashing)) return;
    this.flashing = lightning;
    this.uniforms.flash.value = lightning;
    layers[0].light.intensity = state.lightIntensity + lightning * 1.6;
    layers[0].light.color.setRGB(...state.light).lerp(new THREE.Color(0.75, 0.82, 1), lightning * 0.8);
    this.scene.environmentIntensity = state.skyIntensity * (1 + lightning * 2.2);
  }

  /** Redraw every shadow in the next few pictures, one in each, after something in the world changed. */
  invalidate() {
    for (const layer of this.layers) { layer.stale = true; layer.at = -Infinity; }
  }

  /** Redraw every shadow soon, one after another, after things only got more or less detail. */
  stale() {
    for (const layer of this.layers) layer.stale = true;
  }

  /** Draw the sharpest shadows again in the next picture, though nothing moved. */
  refresh() {
    if (!this.layers.length || !this.state) return;
    this.layers[0].light.shadow.needsUpdate = true;
    this.renderer.shadowMap.needsUpdate = true;
  }

  /** The sky stands around whoever looks. Call it before a picture from somewhere else is drawn. */
  around(camera: THREE.Camera) { this.dome.position.copy(camera.position); }

  /** Call once per frame. `near` is the radius in metres that gets the sharpest shadows. With `all`, no shadow waits for its turn. */
  update(delta: number, camera: THREE.Camera, focus: THREE.Vector3, near: number, moving: boolean, wind: THREE.Vector2, all = false) {
    this.around(camera);
    this.uniforms.cloudTime.value += delta;
    this.uniforms.cloudWind.value.copy(wind);
    if (!this.state) return;
    this.clouds?.update(delta, wind);
    const wanted = new THREE.Vector3(...this.state.lightDirection).normalize();
    const whole = this.size * 0.72, count = this.layers.length;
    const now = performance.now(), wishes = this.layers.map((layer, index) => {
      const last = index === count - 1;
      const radius = last ? whole : Math.min(whole, near * 4.5 ** index);
      const centre = last ? new THREE.Vector3() : focus;
      const turned = layer.direction.angleTo(wanted) > (index === 0 ? 0.0015 : 0.006);
      const moved = layer.centre.distanceTo(centre) > radius * (index === 0 && moving ? 0.002 : 0.16);
      const resized = Math.abs(layer.radius - radius) > radius * 0.12;
      return { centre, radius: layer.radius && !resized ? layer.radius : radius, drawn: layer.radius > 0, at: layer.at,
        wanted: turned || moved || resized || layer.stale, always: moving && index === 0 };
    });
    for (const index of shadowTurns(wishes, now, all)) {
      this.place(this.layers[index], wishes[index].centre, wishes[index].radius, wanted);
      this.layers[index].at = now;
    }
  }

  private place(layer: Layer, centre: THREE.Vector3, radius: number, direction: THREE.Vector3) {
    const { light } = layer, texel = radius * 2 / this.quality.shadowSize;
    // Move in whole shadow pixels, so edges don't crawl while the camera moves.
    const view = new THREE.Matrix4().lookAt(direction, new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
    const across = new THREE.Vector3().setFromMatrixColumn(view, 0), up = new THREE.Vector3().setFromMatrixColumn(view, 1);
    const snap = (axis: THREE.Vector3) => Math.round(centre.dot(axis) / texel) * texel - centre.dot(axis);
    const at = centre.clone().addScaledVector(across, snap(across)).addScaledVector(up, snap(up));
    const reach = Math.min(this.size * 2.5, radius * 1.5 + this.tall / Math.max(0.12, direction.y));
    light.target.position.copy(at);
    light.position.copy(at).addScaledVector(direction, reach);
    light.target.updateMatrixWorld();
    light.updateMatrixWorld();
    const camera = light.shadow.camera;
    camera.left = camera.bottom = -radius;
    camera.right = camera.top = radius;
    camera.near = 0.1;
    camera.far = reach * 2 + this.tall;
    camera.updateProjectionMatrix();
    light.shadow.normalBias = texel * 1.8 + 0.01;
    light.shadow.bias = -0.00012;
    light.shadow.needsUpdate = true;
    this.renderer.shadowMap.needsUpdate = true;
    layer.centre.copy(centre);
    layer.radius = radius;
    layer.direction.copy(direction);
    layer.stale = false;
  }

  hide() {
    this.group.visible = false;
    this.scene.fog = null;
    this.scene.environment = null;
    this.environmentKey = "";
  }

  dispose() {
    this.hide();
    this.scene.remove(this.group);
    this.dome.geometry.dispose();
    this.dome.material.dispose();
    for (const { light } of this.layers) light.dispose();
    this.clouds?.dispose();
    this.carrier.dispose();
    this.environment?.dispose();
    this.generator.dispose();
  }
}
