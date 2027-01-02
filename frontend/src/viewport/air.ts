import * as THREE from "three";
import { FullScreenQuad, Pass } from "three/addons/postprocessing/Pass.js";
import type { AtmosphereSettings, Preview } from "../types";
import { waterLevelAt } from "./water";
import { mixRgb, smooth, type SkyState } from "./skyModel";

/** Spots along each side of the map that says where mist lies, and how far it reaches in terrain sizes. */
const SIDE = 96;
const REACH = 2.5;
/** Metres over which mist thins to about a third. */
const MIST_HEIGHT = 7;

/** How misty the air is, from 0 to 1. Mornings and wet days are; a dry afternoon isn't. */
export function mistiness({ hour, fog, rain, cloud }: Pick<AtmosphereSettings, "hour" | "fog" | "rain" | "cloud">): number {
  const dawn = smooth(3.5, 5.8, hour) * (1 - smooth(7.5, 10.5, hour)), night = Math.max(smooth(18.5, 21, hour), 1 - smooth(3.5, 5.8, hour));
  return Math.min(1, 0.05 + dawn * 0.75 + night * 0.25 + rain * 0.5 + cloud * 0.08 + fog * 0.5);
}

const DRY = ["canyon", "plateau"];

/**
 * Where mist lies: for each spot the height of the low ground around it, and how much gathers there.
 * It fills hollows and lies over water, and leaves ridges free.
 */
export function mistField(preview: Preview, ground: (x: number, z: number) => number): { level: Float32Array; amount: Float32Array; size: number } {
  const size = preview.terrain.size_m * REACH, cell = size / SIDE, heights = new Float32Array(SIDE * SIDE), wet = new Float32Array(SIDE * SIDE);
  for (let row = 0; row < SIDE; row++) for (let column = 0; column < SIDE; column++) {
    const x = ((column + 0.5) / SIDE - 0.5) * size, z = ((row + 0.5) / SIDE - 0.5) * size, i = row * SIDE + column, height = ground(x, z);
    const water = waterLevelAt(preview, x, z);
    heights[i] = Math.max(height, water ?? -Infinity);
    wet[i] = water !== null && water > height ? 1 : 0;
  }
  const over = (values: Float32Array, radius: number, join: (list: number[]) => number) => {
    const pass = (from: Float32Array, stepColumn: number, stepRow: number) => from.map((_, i) => {
      const column = i % SIDE, row = Math.floor(i / SIDE), list: number[] = [];
      for (let k = -radius; k <= radius; k++) {
        const c = column + k * stepColumn, r = row + k * stepRow;
        if (c >= 0 && c < SIDE && r >= 0 && r < SIDE) list.push(from[r * SIDE + c]);
      }
      return join(list);
    });
    return pass(pass(values, 1, 0), 0, 1);
  };
  const mean = (list: number[]) => list.reduce((sum, value) => sum + value, 0) / list.length;
  const near = Math.max(1, Math.round(45 / cell)), wide = Math.max(2, Math.round(180 / cell));
  const level = over(over(heights, near, (list) => Math.min(...list)), near, mean), around = over(heights, wide, mean), damp = over(wet, near + 1, mean);
  const dry = DRY.includes(preview.terrain.preset) ? 0.1 : preview.lighting?.neon ? 0.45 : 1;
  const amount = level.map((low, i) => dry * Math.min(1, 0.03 + 0.5 * smooth(0.2, 1.8, (around[i] - low) / 22) + 0.65 * smooth(0, 0.4, damp[i])));
  return { level, amount, size };
}

const VERTEX = "varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";
const DEPTH = `
  uniform sampler2D depthMap;
  uniform mat4 unproject;
  uniform vec2 pixel;
  varying vec2 at;
  vec3 viewAt(vec2 uv) {
    vec4 p = unproject * vec4(vec3(uv, texture2D(depthMap, uv).x) * 2.0 - 1.0, 1.0);
    return p.xyz / p.w;
  }`;

const marcher = (layers: number) => `
  ${DEPTH}
  uniform mat4 cameraWorld;
  uniform vec3 sunWay, sunLight, skyLight;
  uniform float haze, mist, beam, skyPart, lampShine, drift;
  uniform vec2 wind;
  uniform float mistSize, worldEnd, closing;
  uniform sampler2D mistMap, lampMap;
  uniform mat4 lampPlace;
  ${Array.from({ length: layers }, (_, i) => `uniform sampler2DShadow shadow${i}; uniform mat4 shadowPlace${i};`).join("\n")}
  const int SPREAD[16] = int[](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  /** Whether the sun reaches a spot in the air, from the sharpest shadow map that covers it. */
  float sunlit(vec3 p) {
    vec4 c;
    vec2 off;
    ${Array.from({ length: layers }, (_, i) => `
    c = shadowPlace${i} * vec4(p, 1.0);
    c.xyz /= c.w;
    off = abs(c.xy - 0.5);
    if (max(off.x, off.y) < 0.485 && c.z < 1.0) return texture(shadow${i}, vec3(c.xy, c.z - 0.0004));`).join("")}
    return 1.0;
  }
  /** Light sent on towards the eye. Drops in the air send most of it straight ahead. */
  float onward(float way, float g) { return (1.0 - g * g) / (12.566 * pow(1.0 + g * g - 2.0 * g * way, 1.5)); }
  void main() {
    vec2 spot = (floor(at / pixel) + 0.5) * pixel;
    vec3 there = viewAt(spot), eye = cameraWorld[3].xyz, ray = mat3(cameraWorld) * there;
    float far = length(ray);
    ray /= far;
    far = min(far, FAR);
    // Each pixel of a block of 4 x 4 looks at other depths; the blur after this joins them again.
    ivec2 q = ivec2(gl_FragCoord.xy) & 3;
    float start = (float(SPREAD[q.y * 4 + q.x]) + 0.5) / 16.0;
    float forward = dot(ray, sunWay), clear = 1.0, before = 0.0;
    float sharp = onward(forward, 0.6) * 0.7 + 0.3 / 12.566, soft = onward(forward, 0.4) * 0.5 + 0.5 / 12.566;
    vec3 light = vec3(0.0);
    float open = 1.0;
    for (int i = 0; i < STEPS; i++) {
      float share = (float(i) + start) / float(STEPS), t = far * share * sqrt(share), next = float(i + 1) / float(STEPS);
      float end = far * next * sqrt(next), run = end - before;
      before = end;
      vec3 p = eye + ray * t;
      vec4 lies = texture2D(mistMap, p.xz / mistSize + 0.5);
      vec2 blown = p.xz - wind * drift;
      float patches = 0.5 + 0.5 * sin(blown.x * 0.031 + sin(blown.y * 0.043) * 1.7) * sin(blown.y * 0.027 + p.y * 0.11 + sin(blown.x * 0.019) * 2.1);
      float thick = mist * lies.g * patches * exp(-max(0.0, p.y - lies.r) / ${MIST_HEIGHT.toFixed(1)}) * smoothstep(1.0, 0.8, 2.0 * max(abs(p.x), abs(p.z)) / mistSize);
      // Mist is seen as it gathers further off; the ground at your feet stays clear.
      thick *= 0.25 + 0.75 * smoothstep(5.0, 70.0, t);
      // Where the land ends a bank of mist stands, for whoever comes near it.
      float bank = closing * 0.075 * smoothstep(-16.0, 26.0, max(abs(p.x), abs(p.z)) - worldEnd) * (0.55 + 0.45 * patches) * exp(-max(0.0, p.y - eye.y - 9.0 - patches * 9.0) / 11.0);
      thick += bank;
      open *= exp(-bank * run);
      float reached = sunlit(p);
      vec3 sent = sunLight * reached * (haze * sharp + thick * soft) + skyLight * thick;
      #ifdef LAMPS
        vec2 lampAt = (lampPlace * vec4(p, 1.0)).xy;
        if (lampShine > 0.02 && all(lessThan(abs(lampAt - 0.5), vec2(0.498)))) {
          lampAt.x *= 0.5;
          float up = texture2D(lampMap, lampAt + vec2(0.5, 0.0)).y - p.y;
          sent += texture2D(lampMap, lampAt).rgb * lampShine * smoothstep(-0.3, 0.6, up) * (haze * 5.0 + thick + 0.0012) * 0.16;
        }
      #endif
      float passes = exp(-thick * run);
      // The light of this stretch, weakened by the mist inside it.
      light += clear * sent * (thick > 0.00001 ? (1.0 - passes) / thick : run);
      clear *= passes;
    }
    // The sky was painted with its own haze already, so it gets less of this.
    if (texture2D(depthMap, spot).x >= 0.99999) light *= mix(1.0, skyPart, open);
    // Beams: what the sun sends between leaves and trunks, close enough to see the edges. They are seen looking towards it.
    float sentOn = beam * onward(forward, 0.72);
    if (sentOn > 0.0002) {
      float close = min(far, NEAR), stretch = close / float(BEAMS), lit = 0.0;
      for (int i = 0; i < BEAMS; i++) {
        float t = (float(i) + start) * stretch;
        vec3 p = eye + ray * t;
        // Dust and drops aren't spread evenly.
        float dust = 0.8 + 0.2 * sin(p.x * 0.9 + drift * 0.11 + sin(p.y * 1.3 - drift * 0.07) * 1.6) * sin(p.z * 0.8 + p.y * 0.6);
        lit += sunlit(p) * dust * smoothstep(1.0, 0.45, t / NEAR);
      }
      // A beam shows where light and shade lie side by side, so what is lit halfway keeps a little less than half.
      light += sunLight * sentOn * lit * stretch * (0.35 + 0.65 * lit / float(BEAMS));
    }
    gl_FragColor = vec4(light, clear);
  }`;

const BLUR = `${DEPTH}
  uniform sampler2D air;
  void main() {
    vec2 whole = pixel * 2.0;
    float here = viewAt(at).z;
    vec4 sum = vec4(0.0);
    float total = 0.0;
    for (int y = -2; y <= 1; y++) for (int x = -2; x <= 1; x++) {
      vec2 spot = at + vec2(x, y) * whole;
      float weight = 1.0 / (0.05 + abs(viewAt(spot).z - here) / max(1.0, -here * 0.06));
      sum += texture2D(air, spot) * weight;
      total += weight;
    }
    gl_FragColor = sum / total;
  }`;

const BLEND = `${DEPTH}
  uniform sampler2D picture, air;
  void main() {
    vec4 colour = texture2D(picture, at), sum = vec4(0.0);
    float here = viewAt(at).z, total = 0.0;
    for (int i = 0; i < 4; i++) {
      vec2 spot = at + (vec2(i & 1, i >> 1) * 2.0 - 1.0) * pixel;
      float weight = 1.0 / (0.02 + abs(viewAt(spot).z - here) / max(1.0, -here * 0.03));
      sum += texture2D(air, spot) * weight;
      total += weight;
    }
    sum /= total;
    gl_FragColor = vec4(colour.rgb * sum.a + sum.rgb, colour.a);
  }`;

/** What the air needs to know about the lights. */
export interface AirLights { sun: THREE.DirectionalLight[]; lamps: THREE.SpotLight }

/**
 * Light and mist in the air: a walk along every line of sight that adds up the sunlight the
 * shadow maps let through, the glow of the lamps, and the mist that lies in low places.
 */
export class Air extends Pass {
  private targets = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, type: THREE.HalfFloatType }));
  private quad = new FullScreenQuad();
  private march: THREE.ShaderMaterial;
  private blur: THREE.ShaderMaterial;
  private blend: THREE.ShaderMaterial;
  private map: THREE.DataTexture | null = null;
  /** How far away everything in the picture is. */
  depth: () => THREE.DepthTexture | null = () => null;

  constructor(private camera: THREE.PerspectiveCamera, private lights: AirLights, steps: number) {
    super();
    const shared = () => ({ depthMap: { value: null as THREE.Texture | null }, unproject: { value: new THREE.Matrix4() }, pixel: { value: new THREE.Vector2() } });
    const uniforms: Record<string, THREE.IUniform> = {
      ...shared(), cameraWorld: { value: new THREE.Matrix4() }, sunWay: { value: new THREE.Vector3(0, 1, 0) }, sunLight: { value: new THREE.Color() },
      skyLight: { value: new THREE.Color() }, haze: { value: 0 }, mist: { value: 0 }, beam: { value: 0 }, skyPart: { value: 0.3 }, lampShine: { value: 0 }, drift: { value: 0 }, wind: { value: new THREE.Vector2() },
      mistSize: { value: 1 }, worldEnd: { value: 1e6 }, closing: { value: 0 }, mistMap: { value: null }, lampMap: { value: null }, lampPlace: { value: new THREE.Matrix4() },
    };
    lights.sun.forEach((_, i) => { uniforms[`shadow${i}`] = { value: null }; uniforms[`shadowPlace${i}`] = { value: new THREE.Matrix4() }; });
    this.march = new THREE.ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: marcher(lights.sun.length), defines: { STEPS: steps, BEAMS: Math.round(steps * 0.75), FAR: "600.0", NEAR: "46.0", LAMPS: "" }, depthTest: false, depthWrite: false });
    this.blur = new THREE.ShaderMaterial({ uniforms: { ...shared(), air: { value: null } }, vertexShader: VERTEX, fragmentShader: BLUR, depthTest: false, depthWrite: false });
    this.blend = new THREE.ShaderMaterial({ uniforms: { ...shared(), air: { value: null }, picture: { value: null } }, vertexShader: VERTEX, fragmentShader: BLEND, depthTest: false, depthWrite: false });
  }

  /** Find where mist lies in a new world. */
  fill(preview: Preview, ground: (x: number, z: number) => number) {
    this.map?.dispose();
    const { level, amount, size } = mistField(preview, ground), data = new Float32Array(SIDE * SIDE * 2);
    level.forEach((value, i) => { data[i * 2] = value; data[i * 2 + 1] = amount[i]; });
    this.map = new THREE.DataTexture(Uint16Array.from(data, THREE.DataUtils.toHalfFloat), SIDE, SIDE, THREE.RGFormat, THREE.HalfFloatType);
    this.map.minFilter = this.map.magFilter = THREE.LinearFilter;
    this.map.needsUpdate = true;
    this.march.uniforms.mistMap.value = this.map;
    this.march.uniforms.mistSize.value = size;
  }

  /** Follow the hour and the weather. */
  apply(state: SkyState, settings: AtmosphereSettings, sunk = false) {
    const { uniforms } = this.march, amount = mistiness(settings);
    uniforms.sunWay.value.set(...state.lightDirection).normalize();
    uniforms.sunLight.value.setRGB(...state.light).multiplyScalar(state.lightIntensity * (1 - state.night * 0.6));
    // Mist in the shade is lit by the whole sky, so it is cooler than the haze at the horizon.
    uniforms.skyLight.value.setRGB(...mixRgb(state.haze, state.zenith, 0.3)).multiplyScalar(1.35);
    // Even clear air shows light, a little more than it hides.
    uniforms.haze.value = Math.min(0.0016, 0.0001 + state.hazeDensity * 0.25 + amount * 0.0005);
    uniforms.mist.value = amount ** 1.5 * 0.06;
    uniforms.beam.value = (0.002 + amount * 0.0128) * (1 - state.night * 0.8);
    uniforms.lampShine.value = state.lamps;
    // Under water there is no air to light.
    if (sunk) uniforms.haze.value = uniforms.mist.value = uniforms.beam.value = uniforms.lampShine.value = 0;
  }

  /** How many metres from the middle the world ends, and how near to that somebody is: 0 far from it, 1 when they stand before the bank of mist that lies there. */
  end(far: number, closing: number) {
    Object.assign(this.march.uniforms.worldEnd, { value: far });
    Object.assign(this.march.uniforms.closing, { value: closing });
  }

  /** Once a frame: how far the mist has drifted. */
  move(delta: number, wind: THREE.Vector2) {
    this.march.uniforms.drift.value += delta * 1.6;
    this.march.uniforms.wind.value.copy(wind);
  }

  setSize(width: number, height: number) {
    for (const target of this.targets) target.setSize(Math.max(1, width >> 1), Math.max(1, height >> 1));
    for (const { uniforms } of [this.march, this.blur, this.blend]) uniforms.pixel.value.set(1 / width, 1 / height);
  }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    const { march, blur, blend, targets: [first, second] } = this, { sun, lamps } = this.lights;
    for (const { uniforms } of [march, blur, blend]) {
      uniforms.depthMap.value = this.depth();
      uniforms.unproject.value.copy(this.camera.projectionMatrixInverse);
    }
    march.uniforms.cameraWorld.value.copy(this.camera.matrixWorld);
    sun.forEach(({ shadow }, i) => { march.uniforms[`shadow${i}`].value = shadow.map?.depthTexture ?? null; march.uniforms[`shadowPlace${i}`].value.copy(shadow.matrix); });
    march.uniforms.lampMap.value = lamps.map;
    march.uniforms.lampPlace.value.copy(lamps.shadow.matrix);
    if (!lamps.map) march.uniforms.lampShine.value = 0;
    blur.uniforms.air.value = first.texture;
    blend.uniforms.air.value = second.texture;
    blend.uniforms.picture.value = readBuffer.texture;
    for (const [material, target] of [[march, first], [blur, second], [blend, this.renderToScreen ? null : writeBuffer]] as const) {
      this.quad.material = material;
      renderer.setRenderTarget(target);
      this.quad.render(renderer);
    }
  }

  dispose() {
    this.map?.dispose();
    for (const target of this.targets) target.dispose();
    for (const material of [this.march, this.blur, this.blend]) material.dispose();
    this.quad.dispose();
  }
}
