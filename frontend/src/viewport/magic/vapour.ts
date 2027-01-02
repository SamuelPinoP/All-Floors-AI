import * as THREE from "three";
import { come, edge, fallen, turnOf, type Field } from "../../engine/fields";
import type { SpellLook } from "../../engine/spells";
import { DYED, PLAIN, type Dye } from "./dye";
import { AROUND, type Around } from "./light";

/** What can hang over the ground of a field: flames, mist, the air before lightning, and the cold that flows off ice. */
export type Hangs = "fire" | "mist" | "lightning" | "ice";
const KINDS: Record<Hangs, number> = { fire: 1, mist: 2, lightning: 3, ice: 4 };
/** Metres around a field that its light and its edges still reach. */
const ROOM: Record<Hangs, number> = { fire: 6, mist: 2.5, lightning: 4, ice: 2 };
/** Metres around it that it hangs over itself. */
const SPREADS: Record<Hangs, number> = { fire: 0.7, mist: 2.5, lightning: 0.8, ice: 1.6 };
/** Metres over its height that flames and shreds still reach. */
const OVER: Record<Hangs, number> = { fire: 1.5, mist: 1, lightning: 0.5, ice: 0.3 };

const VERTEX = `
  uniform vec3 least, most, middle;
  uniform vec2 ahead;
  varying vec3 vWorld;
  varying float vAway;
  void main() {
    vec3 own = mix(least, most, position + 0.5);
    vWorld = middle + vec3(own.z * ahead.x - own.x * ahead.y, own.y, own.z * ahead.y + own.x * ahead.x);
    vec4 at = viewMatrix * vec4(vWorld, 1.0);
    vAway = -at.z;
    gl_Position = projectionMatrix * at;
  }`;

/**
 * The eye's line goes through the field in steps. A picture of its ground says how far each place is from its edge,
 * when that place has its turn and how high the ground is, so every outline is drawn by the same few lines.
 */
const FRAGMENT = `
  precision highp sampler3D;
  ${AROUND}
  ${DYED}
  uniform sampler2D ground;
  uniform sampler3D rolls;
  uniform vec3 least, most, middle, dye;
  uniform vec2 ahead;
  /** Metres around it that only its light reaches. */
  uniform float room;
  /** How high it is, how much of it has come, how much of it is gone, and how thick it is. */
  uniform vec4 state;
  /** For a dome: half of how far it is across. 0 for the others. */
  uniform float dome, seed, clear;
  /** What mist is coloured in. */
  uniform vec3 tint;
  varying vec3 vWorld;
  varying float vAway;
  float roll(vec3 p) { vec3 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f); return texture(rolls, (i + f + 0.5) / 32.0).r; }
  float rough(vec3 p) { return roll(p) * 0.54 + roll(p * 2.07 + 5.3) * 0.29 + roll(p * 4.3 + 11.9) * 0.17; }
  vec3 toOwn(vec3 v) { return vec3(-v.x * ahead.y + v.z * ahead.x, v.y, v.x * ahead.x + v.z * ahead.y); }
  /** Metres to its edge, when its turn is, and how high the ground is. */
  vec3 foot(vec3 p) { return texture2D(ground, (p.xz - least.xz) / (most.xz - least.xz)).rgb; }
  /** How much of it is at a place on the ground yet, and how much still. */
  float there(float turn) { return smoothstep(turn - 0.02, turn + 0.10, state.y * 1.12 - 0.01) * (1.0 - state.z); }
  float phase(float c) { return 0.42 + 0.9 * pow(max(0.0, c * 0.5 + 0.5), 5.0); }

  /** How much fire is at a place, from below 0, none, to 1, its heart. */
  float flame(vec3 p, vec3 f, float h) {
    float up = state.x * (0.62 + 0.75 * roll(vec3(p.xz * 0.55 + seed, time * 0.55)));
    vec3 sway = vec3(roll(vec3(p.xz * 0.6, p.y * 0.5 - time * 1.3)) - 0.5, 0.0, roll(vec3(p.xz * 0.6 + 9.0, p.y * 0.5 - time * 1.3)) - 0.5) * min(h, 2.0) * 0.55;
    vec3 q = vec3(p.x + sway.x, p.y * 0.52 - time * 2.35, p.z + sway.z) * 1.85 + seed;
    float torn = rough(q);
    if (dome > 0.0) {
      // It licks over the dome from its foot to its top, and is thin enough there to see out.
      float round = length(vec3(p.xz / dome, h / state.x)), thin = abs(round - 1.0) * min(dome, state.x), share = clamp(h / state.x, 0.0, 1.0);
      return 0.72 - thin * (1.5 + 1.2 * share) - share * 0.52 + (torn - 0.5) * (1.7 + 0.8 * share);
    }
    float share = h / up;
    return 0.86 - max(0.0, f.x + 0.25) * 2.2 - share * 1.02 + (torn - 0.5) * (1.25 + 1.5 * share) + 0.10 * smoothstep(0.0, -1.5, f.x);
  }
  /** How thick mist is at a place. */
  float mist(vec3 p, vec3 f, float h, float up) {
    vec3 drift = vec3(time * 0.16, -time * 0.03, time * 0.11);
    float slow = roll(p * 0.23 + drift * 0.6 + seed), fine = rough(p * 0.62 + drift * 1.5 + seed), curl = rough(p * 1.7 - drift * 2.1 + seed * 3.0);
    float top = up * (0.55 + 0.75 * slow), side = smoothstep(0.7, -0.9, f.x + 0.35 + (fine - 0.5) * 3.4 + (curl - 0.5) * 1.5);
    if (dome > 0.0) { float round = length(vec3(p.xz / dome, h / up)); side = 1.0; top = 1e3; side *= smoothstep(1.02, 0.84, round + 0.04 + ((fine - 0.5) * 2.8 + (curl - 0.5) * 1.5) / max(dome, 4.0)); }
    float body = side * smoothstep(top, top * 0.30, h);
    return body * smoothstep(0.34, 0.66, fine * 0.62 + curl * 0.38 + body * 0.26);
  }

  void main() {
    vec3 way3 = normalize(vWorld - cameraPosition), way = toOwn(way3), from = toOwn(cameraPosition - middle);
    vec3 inv = 1.0 / (way + vec3(equal(way, vec3(0.0))) * 1e-6), a = (least - from) * inv, b = (most - from) * inv, low = min(a, b), high = max(a, b);
    float start = max(max(max(low.x, low.y), low.z), 0.0), stop = min(min(high.x, high.y), high.z);
    bool meets = false;
    vec3 kept = vec3(1.0), shine = vec3(0.0), base = vec3(0.0);
    #ifdef PICTURE
      float seen = farAt(gl_FragCoord.xy / screen) * length(vWorld - cameraPosition) / vAway;
      meets = seen < stop;
      base = texture2D(picture, gl_FragCoord.xy / screen).rgb;
      if (meets && seen > start) {
        // What it does to the ground under it, and the light that it throws on what is around.
        vec3 p = from + way * seen, f = foot(p);
        float h = p.y - f.z, on = there(f.y), close = smoothstep(0.35, 0.05, abs(h)), inside_ = smoothstep(0.30, -0.35, f.x + (rough(p * 1.7) - 0.5) * 0.9) * close * on;
        #if KIND == 1
          float torn = rough(vec3(p.xz * 2.6, seed)), ember = smoothstep(0.50, 0.66, rough(vec3(p.xz * 5.0, time * 0.35))) * inside_;
          kept *= 1.0 - 0.86 * inside_ * smoothstep(0.15, 0.55, torn + 0.3);
          shine += burning(0.25 + 0.45 * ember) * ember * 0.9;
          vec3 own = clamp(base / (dot(sunLight * 0.16 + skyLight * 0.55, vec3(0.3333)) + 0.01), 0.012, 0.6);
          float near_ = max(0.0, f.x) + max(0.0, h - state.x * 0.6);
          shine += own * vec3(2.3, 0.82, 0.20) * on * (0.82 + 0.32 * roll(vec3(time * 4.0, seed, p.x * 0.1))) * min(1.0, state.x / 2.5) * 1.5 / (1.0 + near_ * near_ * 0.55) * smoothstep(6.0, 3.5, f.x);
        #elif KIND == 3
          vec3 own = clamp(base / (dot(sunLight * 0.16 + skyLight * 0.55, vec3(0.3333)) + 0.01), 0.012, 0.6);
          float beat = pow(roll(vec3(time * 11.0, seed, 2.5)), 4.0), vein = 1.0 - smoothstep(0.0, 0.05, abs(rough(vec3(p.xz * 1.1, floor(time * 9.0) * 3.7)) - 0.5));
          shine += vec3(0.55, 0.75, 2.6) * vein * inside_ * (0.35 + 2.4 * beat);
          shine += own * vec3(0.55, 0.68, 1.9) * on * (0.25 + 2.2 * beat) / (1.0 + max(0.0, f.x) * max(0.0, f.x)) * smoothstep(4.0, 2.0, f.x);
          kept *= 1.0 - 0.35 * inside_;
        #elif KIND == 4
          // Rime creeps over the ground, thick in the middle and feathered at its edge.
          float feather = rough(vec3(p.xz * 4.6, seed)) * 0.6 + rough(vec3(p.xz * 15.0, seed)) * 0.4, rime = smoothstep(0.34, 0.58, feather + 0.30 * inside_ - 0.14) * smoothstep(0.55, -0.45, f.x + (feather - 0.5) * 1.6) * close * on;
          vec3 white = vec3(0.60, 0.82, 1.0) * (sunLight * (0.14 + 0.16 * max(0.0, sunWay.y)) + skyLight * 0.95);
          kept *= 1.0 - 0.82 * rime;
          shine += white * 0.82 * rime;
        #endif
      }
      stop = min(stop, seen);
    #endif
    float clear_ = 1.0;
    vec3 glow = vec3(0.0);
    // Steps are only spent where there can be something.
    a = (least + vec3(room, 0.0, room) - from) * inv; b = (most - vec3(room, 0.0, room) - from) * inv; low = min(a, b); high = max(a, b);
    start = max(max(max(low.x, low.y), low.z), 0.0); stop = min(stop, min(min(high.x, high.y), high.z));
    if (stop > start) {
      // Steps get longer with the distance, so a field of 200 metres is still fine close by.
      float long_ = stop - start, shift = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + seed + time * 7.31), bend = mix(1.0, 2.1, smoothstep(14.0, 70.0, long_)), last = 0.0;
      float lit = phase(dot(way3, sunWay));
      for (int i = 0; i < STEPS; i++) {
        float next = pow((float(i) + 1.0) / float(STEPS), bend) * long_, stride = next - last;
        vec3 p = from + way * (start + last + stride * (0.25 + 0.5 * shift)), f = foot(p);
        last = next;
        float h = p.y - f.z, on = there(f.y);
        if (on < 0.004 || h < -0.3) continue;
        #if KIND == 1
          float body = flame(p, f, h) - (1.0 - on) * 1.3;
          if (body > 0.0) {
            float thick = smoothstep(0.0, 0.62, body), heat = clamp(0.19 + body * 0.60 - clamp(h / state.x, 0.0, 1.3) * 0.16, 0.05, 0.93), takes = 1.0 - exp(-thick * stride * 2.9);
            glow += clear_ * takes * burning(heat) * 1.05;
            clear_ *= 1.0 - takes * 0.90;
          }
        #elif KIND == 2
          float thick = mist(p, f, h, state.x) * on;
          if (thick > 0.002) {
            vec3 to = toOwn(sunWay);
            float above = mist(p + to * 0.9, foot(p + to * 0.9), h + to.y * 0.9, state.x), takes = 1.0 - exp(-thick * stride * mix(0.6, 6.5, state.w * state.w) * (1.0 - clear));
            vec3 light = skyLight * vec3(0.94, 1.0, 1.05) * 1.3 * (0.55 + 0.75 * clamp(h / state.x, 0.0, 1.0)) * (0.50 + 0.62 * exp(-above * 1.9)) + sunLight * vec3(0.86, 0.96, 1.06) * 0.17 * lit * (0.10 + 1.1 * exp(-above * 2.6));
            glow += clear_ * takes * light * tint;
            clear_ *= 1.0 - takes;
          }
        #elif KIND == 3
          float side = smoothstep(0.5, -0.9, f.x), cloud = dome > 0.0 ? smoothstep(0.28, 0.0, abs(length(vec3(p.xz / dome, h / state.x)) - 1.0)) : side * smoothstep(state.x, state.x * 0.25, h);
          float torn = rough(p * 0.8 + vec3(time * 0.9, time * -0.4, time * 0.7) + seed), thick = cloud * smoothstep(0.35, 0.8, torn) * on;
          if (thick > 0.002) {
            float takes = 1.0 - exp(-thick * stride * 0.75), cell = roll(vec3(floor(time * 13.0) * 5.1 + p.x * 0.35, p.y * 0.35, p.z * 0.35 + seed));
            glow += clear_ * takes * (vec3(0.10, 0.13, 0.34) * (0.5 + dot(skyLight, vec3(0.5))) + vec3(0.18, 0.25, 0.9) * smoothstep(0.70, 0.97, cell));
            clear_ *= 1.0 - takes * 0.8;
          }
        #else
          float torn = rough(p * vec3(0.9, 1.6, 0.9) + vec3(time * 0.22, time * 0.05, time * 0.17) + seed), up = 0.35 + 0.65 * torn;
          float thick = smoothstep(1.4, -0.8, f.x + (torn - 0.5) * 2.4) * smoothstep(up, 0.0, h) * smoothstep(0.3, 0.7, torn) * on;
          if (thick > 0.002) {
            float takes = 1.0 - exp(-thick * stride * 0.9);
            glow += clear_ * takes * (skyLight * vec3(0.72, 0.84, 0.95) + sunLight * 0.10 * lit);
            clear_ *= 1.0 - takes;
          }
        #endif
        if (clear_ < 0.02) break;
      }
    }
    #if KIND == 1 || KIND == 3
      glow = dyed(glow, dye); shine = dyed(shine, dye);
    #endif
    vec3 left = kept * clear_, out_ = glow + shine * clear_;
    float gone = 1.0 - dot(left, vec3(0.3333));
    if (gone < 0.002 && dot(out_, vec3(1.0)) < 0.002) discard;
    #ifdef PICTURE
      gl_FragColor = vec4(out_, gone);
    #else
      float part = clamp(max(gone, max(out_.r, max(out_.g, out_.b))), 0.001, 1.0);
      gl_FragColor = vec4(out_ / part, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      gl_FragColor = vec4(gl_FragColor.rgb * part, gone);
    #endif
  }`;

const WHITE = new THREE.Color(1, 1, 1), TINTS = new WeakMap<SpellLook, THREE.Color>();
/** What mist takes of the light: all colours alike, or more of some where it was given one. */
export function tintOf(look: SpellLook | undefined): THREE.Color {
  if (!look?.color && (look?.bright ?? 1) === 1) return WHITE;
  const known = TINTS.get(look!);
  if (known) return known;
  const colour = new THREE.Color(look!.color ?? "#ffffff"), most = Math.max(colour.r, colour.g, colour.b, 0.01), dark = 0.25 + 0.75 * most;
  for (const part of ["r", "g", "b"] as const) colour[part] = (0.12 + 0.88 * colour[part] / most) * dark * look!.bright;
  TINTS.set(look!, colour);
  return colour;
}

let chances: THREE.Data3DTexture | null = null;
/** Chance, once and for all: 32 by 32 by 32 numbers that the shader smooths into clouds and flames. */
function rolls(): THREE.Data3DTexture {
  if (chances) return chances;
  const data = new Uint8Array(32 ** 3);
  let seed = 7;
  for (let i = 0; i < data.length; i++) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; data[i] = seed >>> 24; }
  chances = new THREE.Data3DTexture(data, 32, 32, 32);
  chances.format = THREE.RedFormat;
  chances.minFilter = chances.magFilter = THREE.LinearFilter;
  chances.wrapS = chances.wrapT = chances.wrapR = THREE.RepeatWrapping;
  chances.unpackAlignment = 1;
  chances.needsUpdate = true;
  return chances;
}

/** The box around a field on its own axes: metres to the right and ahead of where it stands. */
export function boundsOf(field: Pick<Field, "shape" | "x" | "z" | "ahead" | "trail">, room: number): [least: [number, number], most: [number, number]] {
  const { shape: { long, wide, outline = "line" }, x, z, ahead, trail = [] } = field, half = outline === "wall" ? long / 2 : outline === "ring" || outline === "dome" ? long / 2 : wide / 2;
  if (outline === "path") {
    const own = trail.map((spot) => { const dx = spot.x - x, dz = spot.z - z; return [dx * -ahead.z + dz * ahead.x, dx * ahead.x + dz * ahead.z]; }), out = wide / 2 + room;
    return [[Math.min(0, ...own.map(([a]) => a)) - out, Math.min(0, ...own.map(([, b]) => b)) - out], [Math.max(0, ...own.map(([a]) => a)) + out, Math.max(0, ...own.map(([, b]) => b)) + out]];
  }
  if (outline === "wall") return [[-half - room, -wide / 2 - room], [half + room, wide / 2 + room]];
  if (outline === "ring" || outline === "dome") return [[-half - room, -half - room], [half + room, half + room]];
  return [[-half - room, -room], [half + room, long + room]];
}

/** What hangs over one field. Its ground is written down once, and again when it grows where somebody walks. */
export class Vapour extends THREE.Mesh<THREE.BoxGeometry, THREE.ShaderMaterial> {
  private ground: THREE.DataTexture | null = null;
  private written = -1;
  private low = 0;

  constructor(private hangs: Hangs, private around: Around, private pictured: boolean, steps: number, seed: number) {
    super(new THREE.BoxGeometry(1, 1, 1), new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, defines: { KIND: KINDS[hangs], STEPS: steps, ...(pictured ? { PICTURE: "" } : {}) },
      uniforms: {
        ...around, ground: { value: null }, rolls: { value: rolls() }, least: { value: new THREE.Vector3() }, most: { value: new THREE.Vector3() }, middle: { value: new THREE.Vector3() }, ahead: { value: new THREE.Vector2(0, 1) },
        state: { value: new THREE.Vector4() }, dome: { value: 0 }, clear: { value: 0 }, tint: { value: new THREE.Vector3(1, 1, 1) }, room: { value: ROOM[hangs] - SPREADS[hangs] }, seed: { value: seed }, dye: { value: new THREE.Vector3(0, 1, 1) },
      },
      // Its own axes are mirrored, so these are its far sides: the eye may stand in it.
      side: THREE.FrontSide, transparent: true, depthWrite: false, depthTest: !pictured,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    }));
    this.frustumCulled = false;
    // After dark glass and before sparks.
    this.renderOrder = hangs === "ice" ? -9 : 8;
  }

  /** Writes down how far each place is from the edge, when it has its turn, and how high it is. */
  private write(field: Field, height: (x: number, z: number) => number) {
    const { hangs, material: { uniforms } } = this, { x, z, ahead, shape } = field, [least, most] = boundsOf(field, ROOM[hangs]), across = most[0] - least[0], along = most[1] - least[1];
    // As fine as a quarter of a metre where there is room, and never more than 256 places a side.
    const wide = Math.min(256, Math.max(16, Math.ceil(across / 0.3))), long = Math.min(256, Math.max(16, Math.ceil(along / 0.3))), data = new Uint16Array(wide * long * 4), half = THREE.DataUtils.toHalfFloat;
    this.low = height(x, z);
    let lowest = Infinity, highest = -Infinity;
    for (let j = 0; j < long; j++) for (let i = 0; i < wide; i++) {
      const a = least[0] + across * (i + 0.5) / wide, b = least[1] + along * (j + 0.5) / long, px = x + ahead.x * b - ahead.z * a, pz = z + ahead.z * b + ahead.x * a, ground = height(px, pz) - this.low, k = (j * wide + i) * 4;
      lowest = Math.min(lowest, ground); highest = Math.max(highest, ground);
      data[k] = half(Math.max(-30, Math.min(30, edge(field, px, pz))));
      data[k + 1] = half(turnOf(field, px, pz));
      data[k + 2] = half(Math.max(-200, Math.min(200, ground)));
      data[k + 3] = half(1);
    }
    if (this.ground && (this.ground.image.width !== wide || this.ground.image.height !== long)) { this.ground.dispose(); this.ground = null; }
    if (!this.ground) {
      this.ground = new THREE.DataTexture(data, wide, long, THREE.RGBAFormat, THREE.HalfFloatType);
      this.ground.minFilter = this.ground.magFilter = THREE.LinearFilter;
    } else this.ground.image.data = data;
    this.ground.needsUpdate = true;
    uniforms.ground.value = this.ground;
    uniforms.least.value.set(least[0], lowest - 0.3, least[1]);
    uniforms.most.value.set(most[0], highest + (hangs === "ice" ? 1.1 : shape.high) + OVER[hangs], most[1]);
    uniforms.middle.value.set(x, this.low, z);
    uniforms.ahead.value.set(ahead.x, ahead.z);
  }

  show(field: Field, height: (x: number, z: number) => number, eye: THREE.Vector3, dye: Dye = PLAIN, whose: "friend" | "enemy" = "friend") {
    const { shape, trail } = field, { uniforms } = this.material, mark = trail ? trail.length + trail[0].x * 7 + trail[trail.length - 1].z + shape.wide * 100 : shape.long * 1e4 + shape.wide * 100 + shape.high + field.x * 3.1 + field.z * 7.7;
    if (this.written !== mark) { this.write(field, height); this.written = mark; }
    // Flames go out from above, and mist thins.
    uniforms.state.value.set(shape.high, come(field), fallen(field), shape.darkness);
    // Mist takes the sight of enemies only: whoever is a friend looks through what hangs close around them.
    const into = THREE.MathUtils.clamp(0.5 - edge(field, eye.x, eye.z), 0, 1) * (eye.y < height(eye.x, eye.z) + shape.high * 1.2 ? 1 : 0);
    uniforms.clear.value = whose === "friend" ? into * 0.82 : -into * 1.5;
    uniforms.dome.value = shape.outline === "dome" ? shape.long / 2 : 0;
    uniforms.dye.value.set(dye.turn, dye.full, dye.bright);
    const colour = field.of === "mist" ? tintOf(field.look) : WHITE;
    uniforms.tint.value.set(colour.r, colour.g, colour.b);
    this.visible = true;
    if (this.pictured) return;
    // Without a picture to look at, the world hides it as it hides anything. From inside, its far side is what counts.
    const { least: { value: a }, most: { value: b }, middle: { value: m } } = uniforms, dx = eye.x - m.x, dz = eye.z - m.z, across = dx * -field.ahead.z + dz * field.ahead.x, along = dx * field.ahead.x + dz * field.ahead.z;
    const inside = across > a.x && across < b.x && along > a.z && along < b.z && eye.y < m.y + b.y;
    this.material.side = inside ? THREE.FrontSide : THREE.BackSide;
    this.material.depthTest = !inside;
  }

  dispose() {
    this.ground?.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}
