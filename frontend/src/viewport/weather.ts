import * as THREE from "three";
import type { Preview } from "../types";
import type { QualityLevel } from "./quality";
import type { SkyState } from "./skyModel";
import type { Wind } from "./wind";

/** Metres around the viewer in which rain and snow fall, and that the shelter map covers. */
const RAIN_BOX = [34, 20, 34] as const, SNOW_BOX = [30, 16, 30] as const, SHELTER = 56;
/** Seconds until steady rain has soaked the ground, sun has dried it, snow lies, and it has melted. */
const SOAK = 14, DRY = 50, SETTLE = 45, MELT = 60;

const AMOUNTS: Record<QualityLevel, { rain: number; snow: number; splashes: number; shelter: number }> = {
  low: { rain: 900, snow: 900, splashes: 0, shelter: 128 },
  medium: { rain: 4000, snow: 4500, splashes: 350, shelter: 256 },
  high: { rain: 9000, snow: 10000, splashes: 800, shelter: 512 },
  ultra: { rain: 14000, snow: 16000, splashes: 1200, shelter: 512 },
};

/** How wet and how white the land is, which follows the weather slowly. */
export interface Lying { wet: number; snow: number }

/** Whether nearly all dry land of a world is snowy, as in "a village in winter". Then roofs and trees are white too, in any weather. */
export function isWinter({ hydrology }: Preview["terrain"]): boolean {
  const { snow_fraction: snow = 0, water_fraction: water = 0 } = hydrology?.mask_summary ?? {};
  return snow > 0.6 * (1 - water);
}

/** What lies on the land after `delta` more seconds of this weather. In a winter land at least `winter` of the snow stays. */
export function lie(before: Lying, { rain, snow }: { rain: number; snow: number }, delta: number, winter = 0): Lying {
  const towards = (value: number, goal: number, seconds: number) => goal > value ? Math.min(goal, value + delta / seconds) : Math.max(goal, value - delta / seconds);
  // Snow that melts leaves the ground wet, and rain washes snow away.
  const white = towards(before.snow, Math.max(winter, snow > 0.01 ? Math.min(1, snow * 1.25) : 0), snow > 0.01 ? SETTLE / (0.4 + snow) : MELT / (1 + rain * 3));
  const melting = snow < 0.01 && before.snow > winter + 0.02 ? 0.7 : 0, goal = Math.max(melting, rain > 0.01 ? 0.35 + rain * 0.65 : 0);
  return { snow: white, wet: towards(before.wet, goal, goal > before.wet ? SOAK / (0.4 + rain) : DRY) };
}

const HASH = /* glsl */ `
  vec4 dice(float id) {
    vec4 p = fract(vec4(id) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
    p += dot(p, p.wzxy + 33.33);
    return fract((p.xxyz + p.yzzw) * p.zywx);
  }`;
const ROOF = /* glsl */ `
  uniform sampler2D shelterMap;
  uniform vec4 shelterAt; // centre x and z, metres across, height that counts as 0
  /** How high the topmost thing at a place is, or far below where the map ends. */
  float roofAt(vec2 at) {
    vec2 spot = (at - shelterAt.xy) / shelterAt.z + 0.5;
    if (max(abs(spot.x - 0.5), abs(spot.y - 0.5)) > 0.495) return -10000.0;
    return texture2D(shelterMap, vec2(spot.x, 1.0 - spot.y)).r + shelterAt.w;
  }`;
const LAMPLIGHT = /* glsl */ `
  uniform sampler2D lampMap;
  uniform mat4 lampPlace;
  uniform float lampShine;
  vec3 lampsAt(vec3 at) {
    vec2 spot = (lampPlace * vec4(at, 1.0)).xy;
    if (lampShine < 0.02 || max(abs(spot.x - 0.5), abs(spot.y - 0.5)) > 0.498) return vec3(0.0);
    spot.x *= 0.5;
    float up = texture2D(lampMap, spot + vec2(0.5, 0.0)).y - at.y;
    return texture2D(lampMap, spot).rgb * lampShine * smoothstep(-0.3, 0.6, up);
  }`;

/** Streaks that lean with the wind and end on the first roof, branch or ground below. */
const RAIN = /* glsl */ `
  ${HASH} ${ROOF} ${LAMPLIGHT}
  uniform vec3 eye, look;
  uniform vec2 blow;
  uniform float clock, amount, pixel;
  uniform vec3 tone;
  varying vec3 vTone;
  varying vec2 vAt;
  void main() {
    vec4 d = dice(float(gl_InstanceID) + 1.0);
    vec3 box = vec3(${RAIN_BOX.map((value) => value.toFixed(1)).join(", ")}), centre = eye + look * 9.0;
    float speed = mix(8.5, 11.5, d.w);
    vec3 fall = vec3(blow.x, -speed, blow.y), way = normalize(fall), at = d.xyz * box + fall * clock;
    at = mod(at - centre + box * 0.5, box) + centre - box * 0.5;
    float away = distance(at, eye), shown = step(d.w, amount) * step(roofAt(at.xz), at.y) * smoothstep(1.2, 4.5, away) * (1.0 - smoothstep(box.x * 0.38, box.x * 0.5, distance(at.xz, centre.xz)));
    vec3 side = normalize(cross(way, at - eye));
    // Never much thinner than a pixel, so far drops don't flicker.
    float wide = max(0.0035, away * pixel * 0.62);
    vec3 place = at + way * (uv.y - 0.5) * mix(0.7, 1.5, d.x) + side * (uv.x - 0.5) * wide * 2.0;
    vAt = uv;
    // A falling drop is a thin veil and not a white line: you see through it, a few near ones catch the light, and far ones are only a haze together.
    vTone = tone * (0.10 + 0.34 * d.y * d.y * d.y) * shown * min(1.0, 0.0045 / (away * pixel * 0.62) + 0.20) + lampsAt(at) * 0.06 * shown;
    gl_Position = shown > 0.0 ? projectionMatrix * viewMatrix * vec4(place, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
  }`;
const RAIN_INK = /* glsl */ `
  varying vec3 vTone;
  varying vec2 vAt;
  void main() {
    float body = smoothstep(0.0, 0.5, vAt.x) * smoothstep(1.0, 0.5, vAt.x) * smoothstep(0.0, 0.25, vAt.y) * smoothstep(1.0, 0.6, vAt.y);
    gl_FragColor = vec4(vTone * body, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/** Little crowns where drops hit. Each jumps to a new place when it is done. */
const SPLASH = /* glsl */ `
  ${HASH} ${ROOF} ${LAMPLIGHT}
  uniform vec3 eye, look;
  uniform float clock, amount, waterLevel;
  uniform vec3 tone;
  varying vec3 vTone;
  varying vec2 vAt;
  varying float vAge;
  void main() {
    float id = float(gl_InstanceID) + 1.0, own = dice(id * 1.7).x, turns = clock * mix(2.6, 3.8, own) + own * 17.0;
    vAge = fract(turns);
    vec4 d = dice(id * 0.37 + floor(turns) * 13.7);
    float reach = 15.0 * sqrt(d.x);
    vec2 at = eye.xz + look.xz * 6.0 + vec2(cos(d.y * 6.2831), sin(d.y * 6.2831)) * reach;
    float high = roofAt(at), away = distance(vec3(at.x, high, at.y), eye), shown = step(d.w, amount) * step(waterLevel, high) * step(high, eye.y + 1.0) * step(-9000.0, high) * (1.0 - smoothstep(13.0, 22.0, away));
    vec3 side = normalize(vec3(eye.z - at.y, 0.0, at.x - eye.x));
    float size = mix(0.05, 0.11, d.z) * (0.45 + vAge * 0.75);
    vec3 place = vec3(at.x, high, at.y) + side * (uv.x - 0.5) * size * 2.0 + vec3(0.0, uv.y * size * 1.1, 0.0);
    vAt = uv;
    vTone = (tone * 0.34 + lampsAt(place) * 0.10) * shown;
    gl_Position = shown > 0.0 ? projectionMatrix * viewMatrix * vec4(place, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
  }`;
const SPLASH_INK = /* glsl */ `
  varying vec3 vTone;
  varying vec2 vAt;
  varying float vAge;
  void main() {
    // A ring seen from the side, with a few drops thrown up from it.
    vec2 p = vec2((vAt.x - 0.5) * 2.0, vAt.y);
    float ring = smoothstep(0.16, 0.0, abs(length(vec2(p.x, p.y * 3.4)) - 0.85)) * step(p.y, 0.32);
    float drops = 0.0;
    for (int i = 0; i < 4; i++) {
      float turn = (float(i) - 1.5) * 0.48, t = vAge;
      drops += smoothstep(0.09, 0.0, distance(p, vec2(turn * (0.5 + t), 0.15 + (1.7 * t - 1.9 * t * t) * (1.0 - abs(turn) * 0.4))));
    }
    gl_FragColor = vec4(vTone * (ring * 0.8 + drops) * (1.0 - vAge) * smoothstep(0.0, 0.08, vAge), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/** Soft flakes that tumble and drift. */
const SNOW = /* glsl */ `
  ${HASH} ${ROOF} ${LAMPLIGHT}
  uniform vec3 eye, look;
  uniform vec2 blow;
  uniform float clock, amount, pixel;
  uniform vec3 tone;
  varying vec3 vTone;
  varying vec2 vAt;
  varying float vSolid;
  void main() {
    vec4 d = dice(float(gl_InstanceID) + 1.0), e = dice(float(gl_InstanceID) * 1.31 + 7.0);
    vec3 box = vec3(${SNOW_BOX.map((value) => value.toFixed(1)).join(", ")}), centre = eye + look * 7.0;
    float speed = mix(0.7, 1.5, e.x);
    vec3 at = d.xyz * box + vec3(blow.x * 0.75, -speed, blow.y * 0.75) * clock;
    at.xz += vec2(sin(clock * mix(0.6, 1.4, e.y) + d.w * 40.0), cos(clock * mix(0.5, 1.2, e.z) + d.y * 40.0)) * 0.45;
    at = mod(at - centre + box * 0.5, box) + centre - box * 0.5;
    float away = distance(at, eye);
    vSolid = step(d.w, amount) * step(roofAt(at.xz), at.y) * smoothstep(0.5, 1.6, away) * (1.0 - smoothstep(box.x * 0.38, box.x * 0.5, distance(at.xz, centre.xz)));
    float size = max(mix(0.012, 0.030, e.w * e.w), away * pixel * 1.1);
    vec4 seen = viewMatrix * vec4(at, 1.0);
    seen.xy += (uv - 0.5) * size * 2.0;
    vAt = uv - 0.5;
    vTone = tone + lampsAt(at) * 0.5;
    vSolid *= mix(0.95, 0.55, smoothstep(3.0, 14.0, away));
    gl_Position = vSolid > 0.0 ? projectionMatrix * seen : vec4(2.0, 2.0, 2.0, 1.0);
  }`;
const SNOW_INK = /* glsl */ `
  varying vec3 vTone;
  varying vec2 vAt;
  varying float vSolid;
  void main() {
    gl_FragColor = vec4(vTone, smoothstep(0.5, 0.12, length(vAt)) * vSolid);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

const HEIGHTS = {
  vertexShader: `
    varying float vHigh;
    void main() {
      vec4 at = vec4(position, 1.0);
      #ifdef USE_INSTANCING
        at = instanceMatrix * at;
      #endif
      at = modelMatrix * at;
      vHigh = at.y;
      gl_Position = projectionMatrix * viewMatrix * at;
    }`,
  fragmentShader: "varying float vHigh; uniform float zero; void main() { gl_FragColor = vec4(vHigh - zero, 0.0, 0.0, 1.0); }",
};

/** Lightning: two or three quick, soft pulses, at most one group every few seconds. Never more than three flashes in a second. */
export function flash(sinceStrike: number): number {
  const pulse = (at: number, high: number) => sinceStrike < at ? 0 : high * Math.exp(-(sinceStrike - at) * 9);
  return Math.min(1, pulse(0, 0.75) + pulse(0.38, 1));
}

/** What rain and snow need from the scene. */
export interface WeatherScene {
  scene: THREE.Scene;
  /** Things that keep nobody dry: the sky, water, grass, people and the weather itself. */
  open: () => THREE.Object3D[];
  waterLevel: (x: number, z: number) => number;
}

/**
 * Rain, snow and storms around the viewer, and what they leave on the land.
 *
 * The graphics card moves every drop and flake. A map of the topmost thing at each place, drawn
 * from above when the viewer has walked a few steps, stops them at roofs and branches and says
 * where drops splash.
 */
export class Weather {
  readonly group = new THREE.Group();
  /** What lies on the land. Materials read it through these (worldShading.ts, terrainSurface.ts, waters/surface.ts). */
  readonly uniforms = { groundRain: { value: 0 }, groundFresh: { value: 0 }, rainfall: { value: 0 }, rainClock: { value: 0 } };
  /** Reaches every material the way the clouds' shadows do. */
  lying: Lying = { wet: 0, snow: 0 };
  /** 0 to 1 while lightning lights the land. */
  lightning = 0;
  private shared = {
    eye: { value: new THREE.Vector3() }, look: { value: new THREE.Vector3() }, blow: { value: new THREE.Vector2() }, clock: { value: 0 }, pixel: { value: 0.001 }, tone: { value: new THREE.Vector3(1, 1, 1) },
    shelterMap: { value: null as THREE.Texture | null }, shelterAt: { value: new THREE.Vector4(0, 0, SHELTER, 0) },
    lampMap: { value: null as THREE.Texture | null }, lampPlace: { value: new THREE.Matrix4() }, lampShine: { value: 0 }, waterLevel: { value: -1e4 },
  };
  private rain: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private splashes: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private snow: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private shelter: THREE.WebGLRenderTarget;
  private heights = new THREE.ShaderMaterial({ ...HEIGHTS, uniforms: { zero: { value: 0 } }, side: THREE.DoubleSide });
  private above = new THREE.OrthographicCamera(-SHELTER / 2, SHELTER / 2, SHELTER / 2, -SHELTER / 2, 1, 2000);
  private mapped = new THREE.Vector3(Infinity, 0, 0);
  private wanted = { rain: 0, snow: 0 };
  private storm = 0;
  private strike = 0;
  /** Told when lightning strikes, with how bad the storm is. */
  onStrike: ((storm: number) => void) | null = null;
  private nextStrike = 4;
  private fresh = true;
  private winter = 0;
  /** People who asked their system for less motion get storms without flashes. */
  private calm = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

  constructor(private renderer: THREE.WebGLRenderer, level: QualityLevel, private lamps: THREE.SpotLight) {
    const amounts = AMOUNTS[level], { shared } = this;
    this.shelter = new THREE.WebGLRenderTarget(amounts.shelter, amounts.shelter, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    shared.shelterMap.value = this.shelter.texture;
    this.above.up.set(0, 0, -1);
    const layer = (count: number, vertexShader: string, fragmentShader: string, blending: THREE.Blending) => {
      const card = new THREE.PlaneGeometry(1, 1), geometry = new THREE.InstancedBufferGeometry();
      geometry.setAttribute("position", card.attributes.position);
      geometry.setAttribute("uv", card.attributes.uv);
      geometry.setIndex(card.index);
      geometry.instanceCount = count;
      const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: { ...shared, amount: { value: 0 } }, side: THREE.DoubleSide, transparent: true, depthWrite: false, blending }));
      mesh.frustumCulled = false;
      mesh.raycast = () => {};
      mesh.renderOrder = 1200;
      mesh.visible = false;
      this.group.add(mesh);
      return mesh;
    };
    this.rain = layer(amounts.rain, RAIN, RAIN_INK, THREE.AdditiveBlending);
    this.splashes = layer(amounts.splashes, SPLASH, SPLASH_INK, THREE.AdditiveBlending);
    this.snow = layer(amounts.snow, SNOW, SNOW_INK, THREE.NormalBlending);
    this.group.name = "weather";
  }

  /** Follow the settings. The land itself follows slowly, except when a world has just opened. */
  apply(state: SkyState, { rain, snow, cloud }: { rain: number; snow: number; cloud: number }) {
    this.wanted = { rain, snow };
    this.storm = rain > 0.9 && cloud > 0.9 ? 1 : 0;
    this.uniforms.rainfall.value = rain;
    for (const [mesh, amount] of [[this.rain, rain], [this.splashes, rain], [this.snow, snow]] as const) {
      mesh.visible = amount > 0.01 && mesh.geometry.instanceCount > 0;
      mesh.material.uniforms.amount.value = 0.15 + amount * 0.85;
    }
    // Drops show the sky behind them, and flakes catch light from all sides.
    const bright = 0.35 + state.lightIntensity * 0.12;
    this.shared.tone.value.set(...state.haze).lerp(new THREE.Vector3(...state.light), 0.25).multiplyScalar(snow > rain ? 1.1 + bright * 0.4 : 1);
    if (this.fresh) {
      this.fresh = false;
      this.lying = lie({ wet: 0, snow: 0 }, this.wanted, 1e4, this.winter);
    }
  }

  /** How much rain and snow come down right now. */
  get falling(): { readonly rain: number; readonly snow: number } { return this.wanted; }

  /** A new world starts in its own weather instead of drying from the last one. */
  reset(winter: boolean) {
    this.winter = winter ? 0.85 : 0;
    this.fresh = true;
    this.stale();
  }

  /** Take over what lies on the land, and every drop where it is, from another view of the same world. */
  follow(other: Weather) {
    this.lying = { ...other.lying };
    this.shared.clock.value = other.shared.clock.value;
    this.fresh = false;
  }

  /** Something in the world moved, so what keeps the rain off has to be found again. */
  stale() { this.mapped.x = Infinity; }

  /** Call once per frame. `hurry` makes the land follow faster, for someone who is trying out a slider. */
  update(delta: number, camera: THREE.Camera, wind: Wind, hurry: boolean, { scene, open, waterLevel }: WeatherScene) {
    const { shared, uniforms } = this, strength = wind.strength.value;
    this.lying = lie(this.lying, this.wanted, delta * (hurry ? 10 : 1), this.winter);
    uniforms.groundRain.value = this.lying.wet;
    uniforms.groundFresh.value = this.lying.snow;
    uniforms.rainClock.value = shared.clock.value = (shared.clock.value + delta) % 3600;
    this.lightning = this.calm ? 0 : this.thunder(delta);
    if (!this.rain.visible && !this.snow.visible) return;
    shared.eye.value.copy(camera.position);
    // How many metres a pixel covers one metre away.
    shared.pixel.value = 2 / (camera.projectionMatrix.elements[5] * this.renderer.domElement.height);
    camera.getWorldDirection(shared.look.value).setY(0);
    if (shared.look.value.lengthSq() > 1e-6) shared.look.value.normalize();
    shared.blow.value.copy(wind.direction.value).multiplyScalar(strength * 7);
    shared.lampMap.value = this.lamps.map;
    shared.lampPlace.value.copy(this.lamps.shadow.matrix);
    shared.lampShine.value = this.lamps.map ? this.lamps.intensity : 0;
    shared.waterLevel.value = waterLevel(camera.position.x, camera.position.z) + 0.02;
    if (this.mapped.distanceTo(camera.position) > 7) this.map(scene, camera.position, open());
  }

  private thunder(delta: number): number {
    this.strike += delta;
    this.nextStrike -= delta;
    if (this.storm && this.nextStrike <= 0) {
      this.strike = 0;
      this.onStrike?.(this.storm);
      this.nextStrike = 5 + Math.random() * 11;
    }
    return this.strike < 2 ? flash(this.strike) * this.storm : 0;
  }

  /** Draw how high everything is, seen from above. */
  private map(scene: THREE.Scene, at: THREE.Vector3, open: THREE.Object3D[]) {
    const { renderer, above, heights, shared, shelter } = this, cell = SHELTER / shelter.width;
    this.mapped.copy(at);
    const x = Math.round((at.x + shared.look.value.x * 6) / cell) * cell, z = Math.round((at.z + shared.look.value.z * 6) / cell) * cell;
    above.position.set(x, at.y + 600, z);
    above.lookAt(x, at.y, z);
    above.updateMatrixWorld();
    shared.shelterAt.value.set(x, z, SHELTER, at.y);
    heights.uniforms.zero.value = at.y;
    const hidden = [this.group, ...open].filter((object) => object.visible), before = renderer.getRenderTarget(), shadows = renderer.shadowMap.autoUpdate, stale = renderer.shadowMap.needsUpdate;
    const { background, fog, overrideMaterial } = scene, colour = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
    for (const object of hidden) object.visible = false;
    scene.background = scene.fog = null;
    scene.overrideMaterial = heights;
    renderer.shadowMap.autoUpdate = renderer.shadowMap.needsUpdate = false;
    renderer.setClearColor(new THREE.Color(-1000, 0, 0), 1);
    renderer.setRenderTarget(shelter);
    renderer.clear();
    renderer.render(scene, above);
    renderer.setRenderTarget(before);
    renderer.setClearColor(colour, alpha);
    renderer.shadowMap.autoUpdate = shadows;
    renderer.shadowMap.needsUpdate = stale;
    Object.assign(scene, { background, fog, overrideMaterial });
    for (const object of hidden) object.visible = true;
  }

  dispose() {
    this.group.removeFromParent();
    for (const mesh of [this.rain, this.splashes, this.snow]) { mesh.geometry.dispose(); mesh.material.dispose(); }
    this.heights.dispose();
    this.shelter.dispose();
  }
}

/** Rings that drops make on still water. Gives the slope of the surface. */
export const RINGS_GLSL = /* glsl */ `
  uniform float rainfall, rainClock;
  vec2 rainRings(vec2 at, float away) {
    vec2 slope = vec2(0.0);
    if (rainfall < 0.01) return slope;
    for (int i = 0; i < 3; i++) {
      vec2 p = at * (1.6 + float(i) * 0.55) + float(i) * 17.3, cell = floor(p);
      vec3 q = fract(vec3(cell.xyx) * 0.1031 + float(i) * 0.37);
      q += dot(q, q.yzx + 33.33);
      vec2 dice = fract((q.xx + q.yz) * q.zy);
      float age = fract(rainClock * (0.9 + dice.x * 0.5) + dice.y * 7.0), r = age * 0.42;
      vec2 from = fract(p) - 0.5 - (dice - 0.5) * 0.2;
      float d = length(from), ring = sin((d - r) * 46.0) * smoothstep(0.09, 0.0, abs(d - r)) * (1.0 - age) * step(dice.x, 0.25 + rainfall * 0.75);
      slope += from / max(d, 0.02) * ring;
    }
    return slope * smoothstep(38.0, 8.0, away) * 0.55;
  }
`;
