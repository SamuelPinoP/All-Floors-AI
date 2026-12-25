import * as THREE from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import type { SkyState } from "./skyModel";

/** Metres above the sea where clouds begin, and how tall the tallest are. */
const BASE = 950, TALL = 1500;
/** The ground curves away, so far clouds sink to the horizon. A smaller planet than ours keeps them in reach. */
const PLANET = 340_000;
/** Metres per second at wind speed 1. */
const DRIFT = 11;
/** Frames over which a new picture of the sky is drawn. */
const STRIPS = 40;

export interface CloudDetail {
  /** Pixels of the picture of the whole sky, all the way round and from the horizon to the top. */
  picture: [number, number];
  /** Looks along each line of sight. */
  steps: number;
  /** Spots along each side of the noise the clouds are cut from. */
  noise: number;
  /** Spots along each side of the map of their shadows. */
  shade: number;
}

/** How much of the sky is covered, on the way from a clear sky to a closed layer: where cloud begins in the noise. */
export const coverLimit = (cloud: number) => THREE.MathUtils.lerp(0.92, -0.05, Math.min(1, Math.max(0, cloud)) ** 0.9);

const VERTEX = "out vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";

/** Billows and wisps that repeat without a seam: red for the shapes, green for their ragged edges. */
const NOISE = /* glsl */ `
  precision highp float;
  in vec2 at;
  out vec4 result;
  uniform float slice;
  uvec3 mixed(uvec3 v) {
    v = v * 1664525u + 1013904223u;
    v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
    v ^= v >> 16u;
    v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
    return v;
  }
  vec3 dice(vec3 cell, float period) { return vec3(mixed(uvec3(ivec3(mod(cell, period)) + 17)) & 0xffffu) / 65535.0; }
  float slope(vec3 cell, vec3 f, float period) { return dot(dice(cell, period) * 2.0 - 1.0, f); }
  float smoothNoise(vec3 p, float period) {
    p *= period;
    vec3 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    vec2 o = vec2(0.0, 1.0);
    return mix(mix(mix(slope(i, f, period), slope(i + o.yxx, f - o.yxx, period), u.x), mix(slope(i + o.xyx, f - o.xyx, period), slope(i + o.yyx, f - o.yyx, period), u.x), u.y),
      mix(mix(slope(i + o.xxy, f - o.xxy, period), slope(i + o.yxy, f - o.yxy, period), u.x), mix(slope(i + o.xyy, f - o.xyy, period), slope(i + o.yyy, f - o.yyy, period), u.x), u.y), u.z);
  }
  float billows(vec3 p, float period) {
    p *= period;
    vec3 i = floor(p), f = fract(p);
    float nearest = 1.0;
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
      vec3 o = vec3(x, y, z), d = o + dice(i + o, period) - f;
      nearest = min(nearest, dot(d, d));
    }
    return 1.0 - sqrt(nearest);
  }
  float heaps(vec3 p, float period) { return billows(p, period) * 0.625 + billows(p, period * 2.0) * 0.25 + billows(p, period * 4.0) * 0.125; }
  void main() {
    vec3 p = vec3(at, slice);
    float wisps = 0.0, strength = 0.5;
    for (int i = 0; i < 5; i++) { wisps += smoothNoise(p, 4.0 * exp2(float(i))) * strength; strength *= 0.55; }
    wisps = clamp(0.5 + wisps * 0.95, 0.0, 1.0);
    float round = heaps(p, 4.0);
    result = vec4(smoothstep(0.24, 0.76, wisps * 0.45 + round * 0.55), smoothstep(0.15, 0.80, heaps(p, 8.0)), 0.0, 1.0);
  }`;

const FIELD = /* glsl */ `
  precision highp float;
  precision highp sampler3D;
  uniform sampler3D noiseMap;
  uniform vec3 drift;
  uniform vec3 lightDirection;
  uniform float limit, cloud;
  const float BASE = ${BASE.toFixed(1)}, TALL = ${TALL.toFixed(1)}, PLANET = ${PLANET.toFixed(1)};
  float stretch(float value, float from, float to) { return clamp((value - from) / (to - from), 0.0, 1.0); }
  /** How much cloud stands over a place, from 0 to 1. */
  float coverAt(vec2 at) {
    at += drift.xz;
    float wide = texture(noiseMap, vec3(at.x / 17000.0, 0.31, at.y / 17000.0)).r, near = texture(noiseMap, vec3(at.x / 5200.0, 0.77, at.y / 5200.0)).r;
    return smoothstep(limit, limit + mix(0.30, 0.22, cloud), wide * 0.55 + near * 0.45);
  }
  /** How thick the cloud is at a place \`high\` metres up. \`fine\` adds the ragged edge. */
  float thickness(vec2 at, float high, bool fine) {
    float h = (high - BASE) / TALL;
    if (h <= 0.0 || h >= 1.0) return 0.0;
    float cover = coverAt(at);
    if (cover < 0.01) return 0.0;
    // Small clouds stay low. A closed layer is flat above as well.
    float closed = smoothstep(0.60, 0.92, cloud), top = mix(mix(0.22, 1.0, cover * cover), 0.45, closed);
    float side = smoothstep(0.0, 0.07, h) * smoothstep(top, top * 0.35, h);
    vec3 p = vec3(at.x, high, at.y) + drift;
    float shape = texture(noiseMap, p / vec3(3400.0, 2600.0, 3400.0)).r;
    float d = stretch(shape * side, 1.0 - cover * mix(0.80, 0.92, closed), 1.0) ;
    if (d <= 0.0 || !fine) return d;
    float edge = texture(noiseMap, p / 760.0 + 0.13).g;
    return stretch(d, (1.0 - edge) * mix(0.42, 0.20, h / top), 1.0);
  }`;

const SKY = /* glsl */ `
  ${FIELD}
  in vec2 at;
  out vec4 result;
  uniform vec3 zenith, horizon, glow, light, haze;
  uniform float night, grey, dither;
  void main() {
    float turn = (at.x - 0.5) * 6.2831853, rise = pow(at.y, 1.0 / 0.65) * 1.5707963;
    vec3 ray = vec3(cos(turn) * cos(rise), sin(rise), sin(turn) * cos(rise));
    // Into the layer and out of it again, over the curve of the ground.
    float down = -PLANET * ray.y;
    float from = down + sqrt(down * down + 2.0 * PLANET * BASE + BASE * BASE), to = down + sqrt(down * down + 2.0 * PLANET * (BASE + TALL) + (BASE + TALL) * (BASE + TALL));
    float run = min(to - from, 9000.0), size = run / float(STEPS), forward = dot(ray, lightDirection);
    float start = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + dither);
    vec3 sun = light * mix(0.95, 0.09, night) * (1.0 - grey * 0.55), above = mix(horizon, zenith, 0.6) * mix(0.86, 0.70, grey), below = mix(horizon, haze, 0.5) * mix(0.44, 0.42, grey);
    // Light goes mostly straight on through a thin edge, and evenly out of a thick body.
    float edgeLight = 0.55 + 3.2 * pow(max(forward, 0.0), 9.0) + 0.9 * pow(max(forward, 0.0), 2.0), bodyLight = 0.85 + 0.25 * max(-forward, 0.0);
    vec3 colour = vec3(0.0);
    float left = 1.0, seen = 0.0, weight = 0.0;
    // Long steps through clear air, short ones inside a cloud, so its surface has no grain.
    float t = from + start * size, inch = size / 6.0;
    int clear = 9;
    for (int i = 0; i < STEPS * 3 && t < from + run; i++) {
      vec3 p = ray * t;
      float high = length(vec3(p.x, p.y + PLANET, p.z)) - PLANET;
      if (clear > 8) {
        if (thickness(p.xz, high, false) <= 0.0) { t += size; continue; }
        clear = 0;
        t -= size - inch;
        continue;
      }
      float d = thickness(p.xz, high, true);
      t += inch;
      if (d <= 0.0) { clear++; continue; }
      clear = 0;
      // What stands between this place and the light.
      float shade = 0.0, before = 0.0;
      for (int k = 0; k < LIGHT_STEPS; k++) {
        float next = 60.0 * exp2(float(k) * 1.15), middle = (before + next) * 0.5;
        shade += thickness(p.xz + lightDirection.xz * middle, high + lightDirection.y * middle, k < 2) * (next - before);
        before = next;
      }
      shade *= 0.030;
      float direct = exp(-shade) * edgeLight * 0.66 + exp(-shade * 0.24) * bodyLight * 0.36 + exp(-shade * 0.05) * 0.06;
      float h = clamp((high - BASE) / TALL, 0.0, 1.0), lost = 1.0 - exp(-d * 0.045 * inch);
      vec3 here = sun * direct + mix(below, above, smoothstep(0.0, 0.55, h)) * mix(0.55, 0.95, exp(-d * 1.6)) + glow * direct * 0.22;
      colour += left * lost * here;
      seen += t * left * lost;
      weight += left * lost;
      left *= 1.0 - lost;
      if (left < 0.02) { left = 0.0; break; }
    }
    // Far clouds fade into the haze.
    float away = weight > 0.0 ? seen / weight : 0.0, fade = exp(-pow(away / 21000.0, 1.6));
    result = vec4(mix(haze * (1.0 - left), colour, fade), left);
  }`;

const SHADE = /* glsl */ `
  ${FIELD}
  in vec2 at;
  out vec4 result;
  uniform float reach;
  void main() {
    vec2 ground = (at - 0.5) * reach, slant = lightDirection.xz / max(lightDirection.y, 0.12);
    float sum = 0.0;
    for (int i = 0; i < 10; i++) {
      float high = BASE + TALL * (float(i) + 0.5) / 10.0;
      sum += thickness(ground + slant * high, high, false);
    }
    result = vec4(exp(-sum * TALL / 10.0 * 0.016), 0.0, 0.0, 1.0);
  }`;

/** What the sky dome reads to show the clouds. */
export const createCloudUniforms = () => ({
  cloudFrom: { value: null as THREE.Texture | null }, cloudTo: { value: null as THREE.Texture | null }, cloudBlend: { value: 0 },
});
export type CloudUniforms = ReturnType<typeof createCloudUniforms>;

/**
 * Clouds with depth, and the shadows they throw.
 *
 * Walking through a whole sky of cloud takes too long for one frame. The clouds are far enough
 * away to look the same from everywhere in a world, so a picture of the whole sky is drawn a
 * strip at a time, and the last two pictures blend into each other while the next one is made.
 * Their shadows are one map from above that every material reads, moved along by the wind.
 */
export class Clouds {
  private noise: THREE.WebGL3DRenderTarget;
  private pictures: THREE.WebGLRenderTarget[];
  private sketch: THREE.WebGLRenderTarget;
  private shade: THREE.WebGLRenderTarget;
  private quad = new FullScreenQuad();
  private sky: THREE.ShaderMaterial;
  private shadow: THREE.ShaderMaterial;
  private drift = new THREE.Vector3();
  private shadeDrift = new THREE.Vector3();
  private strip = 0;
  private drawing = 0;
  private from: THREE.WebGLRenderTarget;
  private to: THREE.WebGLRenderTarget;
  private stale = true;
  private shadeAge = Infinity;
  private strength = 0;
  private reach = 3200;

  /** `light` carries the shadow map to every material, the way the street lamps' map travels (worldShading.ts). */
  constructor(private renderer: THREE.WebGLRenderer, private uniforms: CloudUniforms, private light: THREE.SpotLight, detail: CloudDetail) {
    const [width, height] = detail.picture;
    const target = (w: number, h: number) => new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, type: THREE.HalfFloatType, wrapS: THREE.RepeatWrapping });
    this.pictures = [0, 1, 2].map(() => target(width, height));
    this.sketch = target(width >> 2, height >> 2);
    this.from = this.to = this.sketch;
    this.shade = new THREE.WebGLRenderTarget(detail.shade, detail.shade, { depthBuffer: false });
    this.noise = new THREE.WebGL3DRenderTarget(detail.noise, detail.noise, detail.noise, { depthBuffer: false });
    this.noise.texture.minFilter = this.noise.texture.magFilter = THREE.LinearFilter;
    this.noise.texture.wrapS = this.noise.texture.wrapT = this.noise.texture.wrapR = THREE.RepeatWrapping;
    const material = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, defines = {}) => new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: VERTEX, fragmentShader, uniforms, defines, depthTest: false, depthWrite: false,
    });
    const paint = material(NOISE, { slice: { value: 0 } });
    this.draw(() => {
      this.quad.material = paint;
      for (let layer = 0; layer < detail.noise; layer++) {
        paint.uniforms.slice.value = (layer + 0.5) / detail.noise;
        renderer.setRenderTarget(this.noise, layer);
        this.quad.render(renderer);
      }
    });
    paint.dispose();
    const vector = () => ({ value: new THREE.Vector3() });
    const field = () => ({ noiseMap: { value: this.noise.texture }, drift: vector(), lightDirection: { value: new THREE.Vector3(0, 1, 0) }, limit: { value: 1 }, cloud: { value: 0 } });
    this.sky = material(SKY, {
      ...field(), zenith: vector(), horizon: vector(), glow: vector(), light: vector(), haze: vector(), night: { value: 0 }, grey: { value: 0 }, dither: { value: 0 },
    }, { STEPS: detail.steps, LIGHT_STEPS: 5 });
    this.shadow = material(SHADE, { ...field(), reach: { value: this.reach } });
    light.map = this.shade.texture;
  }

  /** Follow the hour and the weather. `gradual` changes wait for the next picture. */
  apply(state: SkyState, worldSize: number, gradual: boolean) {
    const { sky, shadow } = this;
    this.reach = Math.max(2400, worldSize * 4);
    for (const key of ["zenith", "horizon", "glow", "light", "haze"] as const) sky.uniforms[key].value.fromArray(state[key]);
    sky.uniforms.night.value = state.night;
    sky.uniforms.grey.value = THREE.MathUtils.smoothstep(state.cloud, 0.45, 0.95);
    for (const { uniforms } of [sky, shadow]) {
      uniforms.lightDirection.value.fromArray(state.lightDirection).normalize();
      uniforms.limit.value = coverLimit(state.cloud);
      uniforms.cloud.value = state.cloud;
    }
    shadow.uniforms.reach.value = this.reach;
    // Under a closed layer everything is already in its shade.
    this.strength = (1 - THREE.MathUtils.smoothstep(state.cloud, 0.55, 0.92)) * 0.64 * (1 - state.night * 0.5);
    this.shadeAge = Infinity;
    if (!gradual) this.stale = true;
  }

  /** Call once per frame. */
  update(delta: number, wind: THREE.Vector2) {
    this.drift.x -= wind.x * delta * DRIFT;
    this.drift.z -= wind.y * delta * DRIFT;
    this.drift.y -= delta * 1.6;
    this.shadeAge += delta;
    this.draw(() => {
      if (this.stale) {
        // Something changed at once: show a small picture now, and draw the sharp one over the next frames.
        this.stale = false;
        this.begin();
        this.paint(this.sketch, 0, 1);
        this.from = this.to = this.sketch;
      }
      this.paint(this.pictures[this.drawing], this.strip / STRIPS, 1 / STRIPS);
      if (++this.strip === STRIPS) this.turn();
      if (this.shadeAge > 1.5) this.paintShade();
    });
    this.show();
  }

  /** Put the clouds where another sky has them. */
  follow(other: Clouds) {
    this.drift.copy(other.drift);
    this.stale = true;
    this.shadeAge = Infinity;
  }

  /** Draw the whole sharp picture at once. For pictures of a world, not for a running view. */
  finish() {
    this.draw(() => {
      this.begin();
      this.paint(this.pictures[this.drawing], 0, 1);
      this.turn();
      this.from = this.to;
      this.stale = false;
    });
    this.show();
  }

  private show() {
    const { uniforms: { cloudFrom, cloudTo, cloudBlend }, light, reach } = this;
    cloudFrom.value = this.from.texture;
    cloudTo.value = this.to.texture;
    cloudBlend.value = this.strip / STRIPS;
    // From a place in the world to the map: down the light to the ground, then along with the wind.
    const { x, y, z } = this.shadow.uniforms.lightDirection.value as THREE.Vector3, slant = 1 / Math.max(y, 0.12);
    const east = this.drift.x - this.shadeDrift.x, south = this.drift.z - this.shadeDrift.z;
    light.shadow.matrix.set(1 / reach, -x * slant / reach, 0, 0.5 + east / reach, 0, -z * slant / reach, 1 / reach, 0.5 + south / reach, 0, 0, 0, this.strength, 0, 0, 0, 1);
  }

  /** Start the next picture with the clouds where they are now. */
  private begin() {
    this.strip = 0;
    this.drawing = this.pictures.findIndex((picture) => picture !== this.from && picture !== this.to);
    this.sky.uniforms.drift.value.copy(this.drift);
    this.sky.uniforms.dither.value = Math.random();
  }

  private turn() {
    this.from = this.to;
    this.to = this.pictures[this.drawing];
    this.begin();
  }

  private paint(target: THREE.WebGLRenderTarget, from: number, share: number) {
    const start = Math.floor(target.width * from), end = Math.floor(target.width * (from + share) + 0.001);
    target.scissorTest = true;
    target.scissor.set(start, 0, Math.max(1, end - start), target.height);
    this.quad.material = this.sky;
    this.renderer.setRenderTarget(target);
    this.quad.render(this.renderer);
  }

  private paintShade() {
    this.shadeAge = 0;
    this.shadeDrift.copy(this.drift);
    this.shadow.uniforms.drift.value.copy(this.drift);
    this.quad.material = this.shadow;
    this.renderer.setRenderTarget(this.shade);
    this.quad.render(this.renderer);
  }

  /** Draw to pictures of our own and leave the renderer as it was. */
  private draw(work: () => void) {
    const { renderer } = this, before = renderer.getRenderTarget(), shadows = renderer.shadowMap.needsUpdate, clear = renderer.autoClear;
    renderer.autoClear = false;
    work();
    renderer.setRenderTarget(before);
    renderer.autoClear = clear;
    renderer.shadowMap.needsUpdate = shadows;
  }

  dispose() {
    for (const target of [...this.pictures, this.sketch, this.shade, this.noise]) target.dispose();
    this.sky.dispose();
    this.shadow.dispose();
    this.quad.dispose();
    this.light.map = null;
  }
}

/** Reads the picture of the clouds in a direction: their light, and how much sky shows through them. */
export const CLOUDS_GLSL = /* glsl */ `
  uniform sampler2D cloudFrom, cloudTo;
  uniform float cloudBlend;
  vec4 cloudsAt(vec3 ray) {
    vec2 place = vec2(atan(ray.z, ray.x) / 6.2831853 + 0.5, pow(max(asin(clamp(ray.y, 0.0, 1.0)), 0.0) / 1.5707963, 0.65));
    return mix(texture2D(cloudFrom, place), texture2D(cloudTo, place), cloudBlend);
  }
`;
