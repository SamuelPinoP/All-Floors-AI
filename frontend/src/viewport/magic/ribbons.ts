import * as THREE from "three";
import { AROUND, type Around } from "./light";

/** What a band of light or air does: blows away in crescents, draws somebody along, circles slowly over a head, winds up around a body, or opens as a ring of pressed air. */
export const GUST = 0, TETHER = 1, HALO = 2, COIL = 3, RING = 4;

/** One band. For a gust or a ring, `to` is the way it blows and `wide` how large it is; for a halo or a coil, `to.x` is how far from the middle it circles and `to.y` how tall it is. */
export interface Band {
  kind: typeof GUST | typeof TETHER | typeof HALO | typeof COIL | typeof RING;
  from: THREE.Vector3;
  to: THREE.Vector3;
  /** From 0, just begun, to 1, over. */
  age: number;
  seed: number;
  wide: number;
  /** How much of it there is. */
  power: number;
  colour: THREE.Color;
}

const STEPS = 30, MOST = 160;
const VERTEX = `
  attribute vec4 start, goal, is, tint;
  varying vec2 vUv;
  varying vec4 vIs, vTint;
  varying float vAway, vKind;
  uniform float time;
  vec3 along(float u) {
    float seed = is.x, age = goal.w, wide = is.y;
    if (start.w < 0.5) {
      // A crescent, open towards where it comes from, that grows as it runs.
      vec3 way = goal.xyz, side = vec3(-way.z, 0.0, way.x), up = vec3(0.0, 1.0, 0.0);
      float turn = (u - 0.5) * (2.5 - 0.5 * age), lean = (fract(seed * 7.31) - 0.5) * 1.5, size = wide * (0.55 + 0.75 * age);
      vec3 over = normalize(side * cos(lean) + up * sin(lean));
      float gone = 1.0 - (1.0 - age) * (1.0 - age);
      return start.xyz + way * (gone * wide * 4.2 + (cos(turn) - 1.0) * size * 0.9) + over * sin(turn) * size;
    }
    if (start.w < 1.5) {
      // Threads that wind around each other and pull tight.
      vec3 way = goal.xyz - start.xyz, flat_ = normalize(vec3(-way.z, 0.0, way.x) + vec3(1e-5)), up = normalize(cross(way, flat_));
      float turn = seed * 6.2831853 + u * 7.0 - time * 5.0, loose = wide * sin(3.14159265 * pow(u, 0.7)) * (1.0 - 0.75 * smoothstep(0.1, 0.9, age));
      return start.xyz + way * u + (flat_ * cos(turn) + up * sin(turn)) * loose + vec3(0.0, sin(3.14159265 * u) * length(way) * 0.05, 0.0);
    }
    if (start.w > 3.5) {
      // Seen from behind it opens like a wave on water, and it runs on through whoever was hit.
      vec3 way = goal.xyz, side = vec3(-way.z, 0.0, way.x);
      float turn = u * 6.2831853 + seed * 6.0, gone = 1.0 - pow(1.0 - age, 2.5), size = wide * (0.25 + gone) * (1.0 + 0.05 * sin(turn * 3.0 + seed * 20.0));
      return start.xyz + way * wide * gone * (0.9 + 0.12 * sin(turn * 2.0 + seed * 9.0)) + (side * cos(turn) + vec3(0.0, 1.0, 0.0) * sin(turn)) * size;
    }
    if (start.w > 2.5) {
      // It rises from the feet, and its tail follows.
      float up = clamp(goal.w * 1.65 - (1.0 - u) * 0.62, 0.0, 1.05), turn = seed * 6.2831853 + up * 8.5, out_ = goal.x * (0.72 + 0.42 * sin(3.14159265 * min(1.0, up)));
      return start.xyz + vec3(cos(turn) * out_, 0.04 + up * goal.y, sin(turn) * out_);
    }
    float turn = seed * 6.2831853 + u * 3.3 + time * (0.7 + 0.25 * fract(seed * 5.0)), out_ = goal.x * (1.0 + 0.10 * sin(u * 5.0 + time * 1.3 + seed * 9.0));
    return start.xyz + vec3(cos(turn) * out_, goal.y * (fract(seed * 3.7) - 0.5) + sin(turn * 1.0 + seed * 20.0) * goal.x * 0.16, sin(turn) * out_);
  }
  void main() {
    float u = position.x;
    vec3 at = along(u), next = along(u + 0.012), look = normalize(at - cameraPosition), run = next - at;
    vec3 side = cross(normalize(run + vec3(1e-6)), look);
    // A band that runs straight at the eye keeps a width.
    side = length(side) > 0.02 ? normalize(side) : vec3(0.0);
    float shape = start.w < 0.5 ? pow(max(0.0, sin(3.14159265 * u)), 0.8) : start.w < 1.5 ? 1.0 : start.w < 2.5 ? pow(max(0.0, sin(3.14159265 * u)), 0.6) : start.w > 3.5 ? 1.0 : smoothstep(0.0, 0.85, u) * (1.0 - smoothstep(0.92, 1.0, u));
    at += side * position.y * is.z * shape;
    vUv = vec2(u, position.y); vIs = is; vTint = tint; vKind = start.w;
    vec4 seen = viewMatrix * vec4(at, 1.0);
    vAway = -seen.z;
    gl_Position = projectionMatrix * seen;
  }`;
const FRAGMENT = `
  ${AROUND}
  varying vec2 vUv;
  varying vec4 vIs, vTint;
  varying float vAway, vKind;
  void main() {
    float u = vUv.x, across = abs(vUv.y), seed = vIs.x * 40.0, body = pow(max(0.0, 1.0 - across), 1.5), core = pow(max(0.0, 1.0 - across), 9.0), ends, flow;
    if (vKind < 0.5) { ends = pow(max(0.0, sin(3.14159265 * u)), 1.2); flow = 0.35 + 0.65 * noise(vec3(u * 9.0, vUv.y * 2.0, seed + time * 2.0)); }
    else if (vKind < 1.5) { ends = smoothstep(0.0, 0.08, u) * smoothstep(1.0, 0.85, u); flow = 0.25 + 1.1 * pow(noise(vec3(u * 9.0 - time * 9.0, vUv.y, seed)), 2.0); }
    else if (vKind > 3.5) { ends = 1.0; flow = 0.15 + 0.85 * smoothstep(0.25, 0.75, noise(vec3(cos(u * 6.2831853) * 2.2, sin(u * 6.2831853) * 2.2, seed))); }
    else if (vKind > 2.5) { ends = smoothstep(0.0, 0.5, u); flow = 0.75 + 0.45 * noise(vec3(u * 14.0, vUv.y, seed - time * 3.0)); }
    else { ends = pow(max(0.0, sin(3.14159265 * u)), 1.5); flow = 0.45 + 0.55 * noise(vec3(u * 5.0 - time * 0.5, vUv.y * 1.5, seed)); }
    float there = ends * flow * vIs.w;
    #ifdef PICTURE
      there *= clamp((farAt(gl_FragCoord.xy / screen) - vAway) / 0.15, 0.0, 1.0);
    #endif
    there *= smoothstep(0.35, vKind > 0.5 && vKind < 1.5 ? 2.6 : 1.3, vAway);
    float thick = there * (0.55 * body + 0.35 * core) * vTint.w;
    vec3 day = skyLight * 0.9 + sunLight * 0.10;
    // Air is lit by the world. Light shines by itself, but covers a little too, so it shows before a bright sky.
    vec3 colour = vKind < 0.5 || vKind > 3.5 ? vTint.rgb * day * thick : vTint.rgb * there * (0.35 * body + (vKind < 1.5 || vKind > 2.5 ? 1.25 : 0.45) * core) * (0.75 + 1.3 * dot(skyLight, vec3(0.3333)));
    if (thick + dot(colour, vec3(1.0)) < 0.002) discard;
    gl_FragColor = vec4(colour, thick);
    #ifndef PICTURE
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    #endif
  }`;

/** Bands of light and air, all in one draw call. */
export class Ribbons extends THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> {
  private parts = ["start", "goal", "is", "tint"].map(() => new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(THREE.DynamicDrawUsage));

  constructor(around: Around, pictured: boolean) {
    const geometry = new THREE.InstancedBufferGeometry(), place: number[] = [], index: number[] = [];
    for (let i = 0; i <= STEPS; i++) place.push(i / STEPS, -1, 0, i / STEPS, 1, 0);
    for (let i = 0; i < STEPS; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(place, 3));
    geometry.setIndex(index);
    super(geometry, new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { ...around }, defines: pictured ? { PICTURE: "" } : {}, side: THREE.DoubleSide,
      transparent: true, depthWrite: false, depthTest: !pictured, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    }));
    ["start", "goal", "is", "tint"].forEach((name, i) => geometry.setAttribute(name, this.parts[i]));
    geometry.instanceCount = 0;
    this.visible = this.frustumCulled = false;
  }

  show(bands: readonly Band[]) {
    const shown = Math.min(MOST, bands.length), [start, goal, is, tint] = this.parts;
    for (let i = 0; i < shown; i++) {
      const { kind, from, to, age, seed, wide, power, colour } = bands[i];
      start.setXYZW(i, from.x, from.y, from.z, kind);
      goal.setXYZW(i, to.x, to.y, to.z, age);
      is.setXYZW(i, seed, wide, kind === GUST ? wide * 0.30 : kind === RING ? wide * 0.17 * (1 - 0.6 * age) : kind === TETHER ? 0.07 + wide * 0.04 : kind === HALO ? to.x * 0.34 : wide * 0.155, power);
      tint.setXYZW(i, colour.r, colour.g, colour.b, kind === GUST || kind === RING ? 1.7 : kind === TETHER ? 0.55 : kind === HALO ? 1.6 : 0.6);
    }
    for (const part of this.parts) part.needsUpdate = shown > 0;
    this.geometry.instanceCount = shown;
    this.visible = shown > 0;
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
    this.removeFromParent();
  }
}
