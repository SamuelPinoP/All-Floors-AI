import * as THREE from "three";
import type { Preview } from "../types";
import { shapeOf } from "./ground/shape";
import type { Quality } from "./quality";
import { GROUND_RULES, KINDS, type TerrainSurface } from "./terrainSurface";

export interface Wind {
  time: THREE.IUniform<number>;
  strength: THREE.IUniform<number>;
  direction: THREE.IUniform<THREE.Vector2>;
}

interface Planting {
  /** Metres of a tall blade. 0 for ground where no grass grows. */
  grass: number;
  /** Up to four flower colours. */
  flowers: string[];
  ferns: number;
  stones: number;
  /** Reeds along rivers and lakes, mushrooms under trees, and shells on beaches. */
  reeds: number;
  mushrooms: number;
  shells: number;
}

/** What there can be more or less of. */
type Amount = Exclude<keyof Planting, "flowers">;

/** What grows on a theme's open ground. */
export function planting(theme: string, preset: string): Planting | null {
  if (theme === "cyberpunk" || theme === "industrial") return null;
  if (preset === "canyon" || preset === "plateau") return { grass: 0.42, flowers: [], ferns: 0, stones: 1.4, reeds: 0.35, mushrooms: 0, shells: 0 };
  if (theme === "post_apocalyptic") return { grass: 0.5, flowers: [], ferns: 0, stones: 1.6, reeds: 0.5, mushrooms: 0.2, shells: 0 };
  if (theme === "fantasy") return { grass: 0.46, flowers: ["#d7b8ff", "#8fe3ff", "#ff9fe0", "#fff3b8"], ferns: 0.8, stones: 0.8, reeds: 0.9, mushrooms: 1, shells: 0.5 };
  if (theme === "coastal") return { grass: 0.36, flowers: ["#fffaf0", "#ffd84a", "#ff8f70", "#f6b7d8"], ferns: 0.5, stones: 0.7, reeds: 0.7, mushrooms: 0.3, shells: 1 };
  return { grass: 0.42, flowers: ["#fffdf5", "#ffd23c", "#e8412f", "#8f86ee"], ferns: 0.8, stones: 0.9, reeds: 0.9, mushrooms: 0.7, shells: 0.4 };
}

const PLACE = /* glsl */ `
  precision highp float;
  precision highp int;
  precision highp sampler2D;
  ${GROUND_RULES}
  uniform sampler2D coverHeights;
  // Corner in metres, metres per point, and points per side of the height map.
  uniform vec3 coverMap;
  uniform vec3 coverEye, coverFeet, coverSun;
  uniform vec2 coverCentre, windDirection;
  uniform float coverGap, coverReach, coverSalt, coverAmount, windTime, windStrength;
  uniform int coverSide;
  // Which surface's colour it takes: grass, or rock for stones.
  uniform vec3 groundTints[KINDS * 7];
  uniform int coverLayer;
  // How much of it each kind of land has.
  uniform float coverKinds[KINDS];
  vec3 coverTint;
  varying vec3 vCover;

  // The height of the very triangles the terrain is drawn with, so nothing floats or sinks.
  float coverHeight(vec2 p, out vec3 up) {
    vec2 g = clamp((p - coverMap.x) / coverMap.y, vec2(0.0), vec2(coverMap.z - 1.001));
    ivec2 i = ivec2(g);
    vec2 f = g - vec2(i);
    float a = texelFetch(coverHeights, i, 0).r, d = texelFetch(coverHeights, i + ivec2(1, 0), 0).r;
    float b = texelFetch(coverHeights, i + ivec2(0, 1), 0).r, c = texelFetch(coverHeights, i + ivec2(1, 1), 0).r;
    up = normalize(vec3(-mix(d - a, c - b, f.y), coverMap.y, -mix(b - a, c - d, f.x)));
    return f.x + f.y <= 1.0 ? a + f.x * (d - a) + f.y * (b - a) : c + (1.0 - f.x) * (b - c) + (1.0 - f.y) * (d - c);
  }
  vec4 coverRandom(vec2 id) {
    vec4 p = fract(id.xyxy * vec4(0.1031, 0.1030, 0.0973, 0.1099));
    p += dot(p, p.wzxy + 33.33);
    return fract((p.xxyz + p.yzzw) * p.zywx);
  }
  // This plant's place: always the same for the same patch of ground, wherever the camera is.
  vec2 coverId; vec4 coverDice; vec3 coverRoot, coverUp;
  float coverAway, coverWeight[7], coverBroad, coverLocal, coverWoods, coverRoom, coverThin;
  void coverSpot() {
    vec2 slot = vec2(gl_InstanceID % coverSide, gl_InstanceID / coverSide) - float(coverSide / 2);
    coverId = floor(coverCentre / coverGap) + slot;
    coverDice = coverRandom(coverId + coverSalt);
    vec2 at = (coverId + coverDice.xy) * coverGap;
    coverRoot = vec3(at.x, coverHeight(at, coverUp), at.y);
    coverAway = distance(coverRoot, coverEye);
    coverThin = 1.0 - smoothstep(coverReach * 0.45, coverReach, coverAway);
    float beyond;
    groundWeights(coverRoot, coverUp, coverWeight, coverBroad, coverLocal, beyond, coverWoods);
    coverTint = vec3(0.0);
    float likes = 0.0;
    for (int k = 0; k < KINDS; k++) { coverTint += groundTints[k * 7 + coverLayer] * groundShares[k]; likes += coverKinds[k] * groundShares[k]; }
    coverThin *= likes;
    float taken = texture2D(groundWear, at / groundSize + 0.5).b * step(beyond, 0.0);
    coverRoom = (1.0 - smoothstep(0.08, 0.5, taken)) * smoothstep(0.1, 0.5, coverRoot.y - groundWaterAt(coverRoot.xz));
  }
  // From 0 to 1: whether it grows here, and how far it has shrunk towards the end of its reach.
  float coverGrow(float share) { return smoothstep(0.0, 0.18, share * coverAmount * coverThin - coverDice.z); }
  vec2 coverSway(float height) {
    float gust = groundNoise(coverRoot.xz * 0.08 - windDirection * windTime * 1.1);
    float flutter = sin(windTime * 5.0 + coverDice.w * 40.0 + coverRoot.x) * 0.05;
    return windDirection * windStrength * height * (0.12 + gust * 0.95 + flutter);
  }
  vec2 coverPush(vec2 at, float height, out float pressed) {
    vec2 from = at - coverFeet.xz;
    float gap = length(from);
    pressed = (1.0 - smoothstep(0.12, 0.62, gap)) * step(abs(coverRoot.y - coverFeet.y), 1.0);
    return from / max(gap, 0.01) * pressed * height * 0.8;
  }
`;

/** Several blades in one tuft. `position` holds side, height along the blade, and which blade. */
function tuft(blades: number, joints: number): THREE.BufferGeometry {
  const position: number[] = [], index: number[] = [];
  for (let blade = 0; blade < blades; blade++) {
    const start = position.length / 3;
    for (let joint = 0; joint < joints; joint++) position.push(-1, joint / joints, blade, 1, joint / joints, blade);
    position.push(0, 1, blade);
    for (let joint = 0; joint < joints - 1; joint++) {
      const a = start + joint * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const last = start + (joints - 1) * 2;
    index.push(last, last + 1, last + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  return geometry;
}

const GRASS = /* glsl */ `
  uniform float coverTall, coverWide;
  void coverVertex(out vec3 point, out vec3 facing) {
    coverSpot();
    float grow = coverGrow(coverWeight[0] * coverRoom + coverWeight[1] * coverRoom * 0.10);
    point = coverRoot; facing = coverUp; vCover = vec3(0.0);
    if (grow <= 0.0) return;
    float t = position.y;
    vec4 dice = coverRandom(coverId * 1.7 + position.z * vec2(13.7, 31.1) + coverSalt);
    float turn = dice.x * 6.2831, lush = smoothstep(0.30, 0.70, coverLocal * 0.6 + coverBroad * 0.4);
    vec2 aim = vec2(cos(turn), sin(turn)), offset = aim * coverGap * 0.75 * sqrt(dice.y);
    float height = coverTall * mix(0.42, 1.0, lush) * mix(0.55, 1.2, dice.z) * mix(0.35, 1.0, grow);
    vec3 root = coverRoot + vec3(offset.x, -dot(coverUp.xz, offset) / coverUp.y - 0.02, offset.y);
    float pressed;
    vec2 bend = vec2(cos(turn + 1.2), sin(turn + 1.2)) * height * mix(0.12, 0.62, dice.w) + coverSway(height);
    bend += coverPush(root.xz, height, pressed);
    height *= 1.0 - pressed * 0.55;
    // A blade curves over instead of growing longer.
    float over = length(bend) / max(height, 0.01);
    point = root + vec3(bend.x * t * t, height * t * (1.0 - 0.28 * min(over, 1.6) * t), bend.y * t * t);
    vec2 look = normalize(coverEye.xz - root.xz + 0.001), across = normalize(vec2(-aim.y, aim.x) + vec2(-look.y, look.x) * 0.7 + 0.001);
    // Never thinner than about a pixel, so far grass doesn't flicker.
    float width = max(coverWide * mix(0.7, 1.25, dice.y), coverAway * 0.0011) * (1.0 - t * t * 0.75);
    point.xz += across * position.x * width;
    facing = normalize(coverUp + vec3(aim.x, 0.0, aim.y) * 0.32 + coverSun * 0.42);
    vec3 meadow = groundMeadow(coverBroad, coverLocal);
    vec3 tone = mix(vec3(0.40, 0.52, 0.21), vec3(0.55, 0.67, 0.28), t * 0.7 + dice.z * 0.3);
    tone = mix(tone, vec3(0.74, 0.68, 0.40), step(0.93, dice.w) * 0.8 * t);
    tone *= coverTint * meadow;
    vCover = tone * tone * mix(0.40, 1.0, smoothstep(0.0, 0.8, t)) * (0.88 + coverBroad * 0.24);
  }
`;

/** A stem with a ring of petals and a round middle. `part`: 0 stem, 1 petal, 2 middle. */
function flower(): THREE.BufferGeometry {
  const position: number[] = [], part: number[] = [], index: number[] = [];
  const add = (x: number, y: number, z: number, kind: number) => { position.push(x, y, z); part.push(kind); return part.length - 1; };
  const stem = [add(-1, 0, 0, 0), add(1, 0, 0, 0), add(-1, 0.55, 0, 0), add(1, 0.55, 0, 0), add(0, 1, 0, 0)];
  index.push(stem[0], stem[1], stem[2], stem[1], stem[3], stem[2], stem[2], stem[3], stem[4]);
  for (let i = 0; i < 7; i++) {
    const a = i / 7 * Math.PI * 2, wide = 0.34, reach = 1;
    const at = (turn: number, r: number, y: number) => add(Math.cos(turn) * r, y, Math.sin(turn) * r, 1);
    const near = at(a, 0.16, 0), left = at(a - wide, reach * 0.72, 0.16), right = at(a + wide, reach * 0.72, 0.16), tip = at(a, reach, 0.10);
    index.push(near, right, left, left, right, tip);
  }
  const middle = add(0, 0.2, 0, 2), ring = Array.from({ length: 6 }, (_, i) => add(Math.cos(i / 3 * Math.PI) * 0.27, 0.06, Math.sin(i / 3 * Math.PI) * 0.27, 2));
  ring.forEach((point, i) => index.push(middle, ring[(i + 1) % 6], point));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("part", new THREE.Float32BufferAttribute(part, 1));
  geometry.setIndex(index);
  return geometry;
}

const FLOWER = /* glsl */ `
  attribute float part;
  uniform vec3 coverPetals[4];
  void coverVertex(out vec3 point, out vec3 facing) {
    coverSpot();
    float field = groundNoise(coverRoot.xz * 0.06 + 71.0) * 0.65 + groundNoise(coverRoot.xz * 0.23 + 17.0) * 0.35;
    float grow = coverGrow(coverWeight[0] * coverRoom * smoothstep(0.43, 0.62, field));
    point = coverRoot; facing = coverUp; vCover = vec3(0.0);
    if (grow <= 0.0) return;
    vec4 dice = coverRandom(coverId * 2.3 + coverSalt * 1.9);
    float turn = dice.x * 6.2831, height = mix(0.26, 0.50, dice.y) * grow;
    vec2 aim = vec2(cos(turn), sin(turn));
    float pressed;
    vec2 bend = aim * height * 0.22 + coverSway(height) * 0.8 + coverPush(coverRoot.xz, height, pressed);
    height *= 1.0 - pressed * 0.5;
    vec3 top = coverRoot + vec3(bend.x, height, bend.y);
    if (part < 0.5) {
      float t = position.y;
      vec2 look = normalize(coverEye.xz - coverRoot.xz + 0.001);
      point = coverRoot + vec3(bend.x * t * t, height * t, bend.y * t * t);
      point.xz += vec2(-look.y, look.x) * position.x * max(0.006, coverAway * 0.0006);
      facing = normalize(coverUp + coverSun * 0.4);
      vCover = vec3(0.10, 0.17, 0.045) * mix(0.4, 1.0, t);
    } else {
      float size = max(mix(0.042, 0.072, dice.z), coverAway * 0.0011) * grow;
      vec3 axis = normalize(vec3(bend.x, height * 1.1, bend.y) + vec3(aim.x, 0.0, aim.y) * 0.25 * height);
      vec3 east = normalize(cross(axis, vec3(0.31, 0.12, 0.94))), north = cross(east, axis);
      point = top + (east * position.x + north * position.z + axis * position.y) * size;
      facing = normalize(axis + coverSun * 0.35);
      int kind = int(clamp(floor(groundNoise(coverRoot.xz * 0.045 + 40.0) * 4.6 - 0.3 + (coverDice.w - 0.5) * 1.1), 0.0, 3.0));
      vCover = part < 1.5 ? coverPetals[kind] * mix(0.7, 1.0, length(position.xz)) : (kind == 1 ? vec3(0.45, 0.20, 0.03) : vec3(0.80, 0.50, 0.04));
    }
  }
`;

/** Arching fronds with a toothed edge. `position`: side, distance along the frond, which frond. */
function fern(fronds: number): THREE.BufferGeometry {
  const position: number[] = [], index: number[] = [], joints = 9;
  for (let frond = 0; frond < fronds; frond++) {
    const start = position.length / 3;
    for (let i = 0; i <= joints; i++) {
      const t = i / joints, wide = Math.sin(Math.min(1, t * 1.25 + 0.12) * Math.PI) * (i % 2 ? 1 : 0.42);
      position.push(-wide, t, frond, 0, t, frond, wide, t, frond);
    }
    for (let i = 0; i < joints; i++) for (const side of [0, 1]) {
      const a = start + i * 3 + side;
      index.push(a, a + 1, a + 3, a + 1, a + 4, a + 3);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  return geometry;
}

const FERN = /* glsl */ `
  uniform float coverFronds;
  void coverVertex(out vec3 point, out vec3 facing) {
    coverSpot();
    float grow = coverGrow((coverWeight[5] * 0.9 + coverWeight[0] * coverWoods * 0.5 + coverWeight[0] * 0.02) * coverRoom);
    point = coverRoot; facing = coverUp; vCover = vec3(0.0);
    if (grow <= 0.0) return;
    float t = position.y;
    vec4 dice = coverRandom(coverId * 3.1 + position.z * vec2(7.7, 3.1) + coverSalt);
    float turn = (position.z + dice.x * 0.7) / coverFronds * 6.2831 + coverDice.w * 6.0;
    float reach = mix(0.32, 0.62, coverDice.w) * mix(0.75, 1.15, dice.y) * grow, pressed;
    vec2 aim = vec2(cos(turn), sin(turn));
    vec2 bend = aim * reach * t + (coverSway(reach) * 0.4 + coverPush(coverRoot.xz, reach, pressed)) * t * t;
    float rise = reach * (1.25 * t - 0.95 * t * t) * (1.0 - pressed * 0.7);
    point = coverRoot + vec3(bend.x, rise - dot(coverUp.xz, bend) / coverUp.y * 0.6, bend.y);
    point += vec3(-aim.y, 0.0, aim.x) * position.x * reach * 0.20;
    point.y -= abs(position.x) * reach * 0.05;
    facing = normalize(coverUp + vec3(aim.x, 0.0, aim.y) * 0.25 + coverSun * 0.35);
    vec3 tone = mix(vec3(0.27, 0.40, 0.14), vec3(0.47, 0.62, 0.22), t * 0.7 + dice.z * 0.3) * mix(1.0, 0.82, abs(position.x) * 0.5) * coverTint;
    vCover = tone * tone * mix(0.35, 1.0, smoothstep(0.0, 0.5, t));
  }
`;

const STONE = /* glsl */ `
  uniform float coverBig;
  float stoneBump(vec3 way, vec2 seed) {
    return groundNoise(way.xy * 1.7 + seed) + groundNoise(way.yz * 1.7 + seed.yx + 9.0) + groundNoise(way.zx * 3.1 + seed) * 0.5 - 1.25;
  }
  void coverVertex(out vec3 point, out vec3 facing) {
    coverSpot();
    float share = coverWeight[1] * 0.55 + coverWeight[2] * 0.40 + coverWeight[3] * 0.05 + coverWeight[5] * 0.10 + coverWeight[0] * 0.022;
    float grow = coverGrow(share * coverRoom);
    point = coverRoot; facing = coverUp; vCover = vec3(0.0);
    if (grow <= 0.0) return;
    vec4 dice = coverRandom(coverId * 4.7 + coverSalt);
    float size = coverBig * (0.16 + 0.84 * dice.x * dice.x * dice.x) * grow, turn = dice.y * 6.2831;
    vec2 seed = dice.zw * 40.0;
    vec3 way = normalize(position), shape = vec3(1.0, mix(0.45, 0.8, dice.z), mix(0.65, 1.0, dice.w));
    // Some faces are cut flat, the way broken rock is.
    vec3 cut = normalize(dice.wxz - 0.5);
    float radius = 1.0 + stoneBump(way, seed) * 0.34;
    radius = min(radius, 0.72 / max(dot(way, cut), 0.3));
    vec3 body = way * radius * shape * size, normalAt = normalize(way / shape);
    mat2 spin = mat2(cos(turn), -sin(turn), sin(turn), cos(turn));
    body.xz = spin * body.xz; normalAt.xz = spin * normalAt.xz;
    point = coverRoot + body + coverUp * size * 0.14;
    facing = normalize(mix(normalAt, normalize(body), 0.4));
    vec3 tone = mix(vec3(0.42, 0.40, 0.375), vec3(0.64, 0.615, 0.575), dice.w * 0.7 + stoneBump(way * 2.0, seed) * 0.3) * coverTint;
    tone = mix(tone, vec3(0.40, 0.43, 0.24), smoothstep(0.45, 0.95, facing.y) * smoothstep(0.35, 0.6, coverLocal) * 0.35 * (1.0 - groundPaved - groundSandy));
    vCover = tone * tone * mix(0.5, 1.0, smoothstep(-0.5, 0.3, way.y));
  }
`;

/** Reeds: tall leaves, and stems with a brown head. The first stalk of each clump has the head. */
const REED = /* glsl */ `
  void coverVertex(out vec3 point, out vec3 facing) {
    coverSpot();
    // Along a river's edge and around a lake, in groups. Not by the sea.
    vec4 pond = groundLakeAt(coverRoot.xz);
    float bank = groundBank(texture2D(groundWear, coverRoot.xz / groundSize + 0.5).a), deep = coverRoot.y - pond.w;
    float river = smoothstep(-2.6, -1.4, bank) * smoothstep(2.4, 0.2, bank);
    float lake = pond.z > 0.0 ? smoothstep(-0.55, -0.2, deep) * smoothstep(0.5, 0.15, deep) : 0.0;
    float group = smoothstep(0.50, 0.66, groundNoise(coverRoot.xz * 0.07 + 23.0) * 0.7 + groundNoise(coverRoot.xz * 0.31) * 0.3);
    float inside = step(max(abs(coverRoot.x), abs(coverRoot.z)), groundSize * 0.5 - 1.0);
    float grow = coverGrow(max(river, lake) * group * inside * (1.0 - coverWeight[2] - coverWeight[4]));
    point = coverRoot; facing = coverUp; vCover = vec3(0.0);
    if (grow <= 0.0) return;
    float t = position.y;
    vec4 dice = coverRandom(coverId * 1.3 + position.z * vec2(17.7, 5.1) + coverSalt);
    bool headed = position.z < 0.5 && coverDice.w > 0.45;
    float turn = dice.x * 6.2831, height = mix(1.15, 2.1, dice.z) * mix(0.5, 1.0, grow) * (headed ? 1.08 : 1.0), pressed;
    vec2 aim = vec2(cos(turn), sin(turn)), offset = aim * 0.34 * sqrt(dice.y);
    vec3 root = coverRoot + vec3(offset.x, -dot(coverUp.xz, offset) / coverUp.y - 0.1, offset.y);
    vec2 bend = aim * height * (headed ? 0.05 : mix(0.10, 0.42, dice.w)) + coverSway(height) * (headed ? 0.35 : 0.55) + coverPush(root.xz, height * 0.5, pressed);
    point = root + vec3(bend.x * t * t, height * t * (1.0 - 0.12 * dot(bend, bend) / (height * height) * t), bend.y * t * t);
    vec2 look = normalize(coverEye.xz - root.xz + 0.001), across = vec2(-look.y, look.x);
    float width = headed ? (t > 0.72 && t < 0.97 ? 0.020 : 0.0045) : 0.013 * (1.0 - t * t);
    point.xz += across * position.x * max(width, coverAway * 0.0007);
    facing = normalize(vec3(look.x, 0.55, look.y) + coverSun * 0.4 + vec3(across.x, 0.0, across.y) * position.x * 0.5);
    vec3 tone = mix(vec3(0.36, 0.46, 0.22), vec3(0.60, 0.66, 0.34), t * 0.8 + dice.y * 0.2);
    tone = mix(tone, vec3(0.70, 0.62, 0.40), step(0.8, dice.w) * 0.8);
    if (headed && t > 0.72 && t < 0.97) tone = vec3(0.36, 0.23, 0.13);
    vCover = tone * tone * coverTint * mix(0.45, 1.0, smoothstep(0.0, 0.5, t));
  }
`;

/** A stem and a round cap. `position`: around, up its outline from the foot to the top of the cap, and nothing. */
function mushroom(): THREE.BufferGeometry {
  const rows = 9, sides = 9, position: number[] = [], index: number[] = [];
  for (let row = 0; row < rows; row++) for (let k = 0; k <= sides; k++) position.push(k / sides, row, 0);
  for (let row = 0; row < rows - 1; row++) for (let k = 0; k < sides; k++) {
    const a = row * (sides + 1) + k;
    index.push(a, a + sides + 1, a + 1, a + 1, a + sides + 1, a + sides + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  return geometry;
}

const MUSHROOM = /* glsl */ `
  void coverVertex(out vec3 point, out vec3 facing) {
    coverSpot();
    float group = smoothstep(0.60, 0.72, groundNoise(coverRoot.xz * 0.42 + 91.0));
    float grow = coverGrow((coverWeight[5] + coverWeight[0] * coverWoods * 0.3) * group * coverRoom);
    point = coverRoot; facing = coverUp; vCover = vec3(0.0);
    if (grow <= 0.0) return;
    // Outline from the foot to the top: how wide, and how high.
    const vec2 LINE[9] = vec2[9](vec2(0.20, -0.1), vec2(0.15, 0.25), vec2(0.13, 0.62), vec2(0.72, 0.60), vec2(1.0, 0.66), vec2(0.94, 0.80), vec2(0.68, 0.96), vec2(0.34, 1.05), vec2(0.0, 1.08));
    int row = int(position.y);
    vec4 dice = coverRandom(coverId * 5.3 + coverSalt);
    float size = mix(0.05, 0.15, dice.x * dice.x) * grow, wide = mix(0.45, 0.85, dice.y), turn = position.x * 6.2831;
    vec2 line = LINE[row], next = LINE[min(8, row + 1)], last = LINE[max(0, row - 1)], along = next - last;
    vec3 out3 = vec3(cos(turn), 0.0, sin(turn));
    point = coverRoot + out3 * line.x * size * wide + vec3((dice.z - 0.5) * 0.3 * line.y, line.y, (dice.w - 0.5) * 0.3 * line.y) * size;
    facing = normalize(out3 * along.y + vec3(0.0, -along.x * wide, 0.0) * 1.0 + vec3(0.0, 0.001, 0.0));
    if (row >= 4) facing = normalize(out3 * line.x * 0.8 + vec3(0.0, 0.25 + line.y * 0.6, 0.0));
    vec3 cap = dice.w < 0.35 ? vec3(0.62, 0.13, 0.07) : dice.w < 0.75 ? vec3(0.55, 0.36, 0.19) : vec3(0.80, 0.68, 0.48);
    if (dice.w < 0.35 && row > 4 && row < 8 && mod(position.x * 9.0 + float(row) * 2.0, 3.0) < 1.0) cap = vec3(0.92, 0.88, 0.80);
    vec3 tone = row < 4 ? vec3(0.84, 0.78, 0.66) * (row == 3 ? 0.6 : 1.0) : cap;
    vCover = tone * tone;
  }
`;

/** Half a scallop with ribs. `position`: across the fan from -1 to 1, out from the hinge, and nothing. */
function shell(): THREE.BufferGeometry {
  const across = 12, out = 4, position: number[] = [], index: number[] = [];
  for (let row = 0; row <= out; row++) for (let k = 0; k <= across; k++) position.push(k / across * 2 - 1, row / out, 0);
  for (let row = 0; row < out; row++) for (let k = 0; k < across; k++) {
    const a = row * (across + 1) + k;
    index.push(a, a + 1, a + across + 1, a + 1, a + across + 2, a + across + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  return geometry;
}

const SHELL = /* glsl */ `
  void coverVertex(out vec3 point, out vec3 facing) {
    coverSpot();
    float rise = coverRoot.y - groundWater, line = smoothstep(0.25, 0.5, rise) * smoothstep(1.9, 0.9, rise);
    float grow = coverGrow(coverWeight[3] * line * smoothstep(0.35, 0.65, groundNoise(coverRoot.xz * 0.25 + 61.0)) * coverRoom);
    point = coverRoot; facing = coverUp; vCover = vec3(0.0);
    if (grow <= 0.0) return;
    vec4 dice = coverRandom(coverId * 6.1 + coverSalt);
    float size = mix(0.025, 0.07, dice.x * dice.x) * grow, fan = position.x * 1.15, far = position.y * (1.0 - 0.12 * position.x * position.x), turn = dice.y * 6.2831;
    float rib = abs(fract(position.x * 6.0) - 0.5) * 2.0, dome = sin(min(1.0, far * 1.05 + 0.08) * 3.0) * (1.0 - position.x * position.x * 0.55);
    vec3 body = vec3(sin(fan) * far, dome * 0.30 + rib * 0.03 * far, cos(fan) * far);
    vec3 way = normalize(vec3(sin(fan) * far * 0.9, 0.9, (far - 0.45) * cos(fan) * 1.3));
    mat2 spin = mat2(cos(turn), -sin(turn), sin(turn), cos(turn));
    body.xz = spin * body.xz; way.xz = spin * way.xz;
    point = coverRoot + body * size + coverUp * size * 0.02;
    facing = way;
    vec3 tone = dice.w < 0.4 ? vec3(0.95, 0.88, 0.80) : dice.w < 0.7 ? vec3(0.93, 0.70, 0.60) : vec3(0.80, 0.62, 0.50);
    tone *= mix(0.86, 1.05, rib) * mix(0.75, 1.0, far);
    vCover = tone * tone;
  }
`;

interface Layer { mesh: THREE.Mesh; reach: number; uniforms: Record<string, THREE.IUniform> }

/**
 * Grass, flowers, ferns and stones on the ground around the camera.
 *
 * Nothing is stored per plant. Each layer is a square of slots that moves with the camera, and
 * the graphics card works out what grows at each slot's fixed place from the terrain's height,
 * its cover and what people built there. A plant is always in the same spot, wherever you
 * come from, and an edit to the ground shows at once.
 */
export class GroundCover {
  readonly group = new THREE.Group();
  private layers: Layer[] = [];
  private heights: THREE.DataTexture;
  private eye = { value: new THREE.Vector3() };
  private feet = { value: new THREE.Vector3(0, -1e5, 0) };
  private look = new THREE.Vector3();

  constructor(
    preview: Preview, growing: Array<Planting | null>, private surface: TerrainSurface,
    outside: (x: number, z: number) => number, quality: Quality, private wind: Wind, sun: THREE.IUniform<THREE.Vector3>,
  ) {
    this.group.name = "ground-cover";
    const { resolution: n, size_m: size, heights } = preview.terrain, cell = size / (n - 1);
    // The map runs past the terrain's edge, so the meadow doesn't stop there either.
    const margin = Math.ceil(120 / cell), side = n + margin * 2, corner = -size / 2 - margin * cell;
    let map = new Float32Array(side * side);
    for (let iz = 0; iz < side; iz++) for (let ix = 0; ix < side; ix++) {
      const x = ix - margin, z = iz - margin;
      map[iz * side + ix] = x >= 0 && z >= 0 && x < n && z < n ? heights[z * n + x] ?? 0 : outside(corner + ix * cell, corner + iz * cell);
    }
    // Inside the world plants stand on its finer ground (ground/shape.ts).
    const shape = shapeOf(preview.terrain), times = shape?.times ?? 1, wide = (side - 1) * times + 1;
    if (shape && times > 1) {
      const coarse = map, first = margin * times;
      map = new Float32Array(wide * wide);
      for (let iz = 0; iz < wide; iz++) for (let ix = 0; ix < wide; ix++) {
        const x = ix - first, z = iz - first;
        if (x >= 0 && z >= 0 && x < shape.side && z < shape.side) { map[iz * wide + ix] = shape.heights[z * shape.side + x]; continue; }
        const cx = Math.min(side - 2, Math.floor(ix / times)), cz = Math.min(side - 2, Math.floor(iz / times)), fx = ix / times - cx, fz = iz / times - cz;
        const a = coarse[cz * side + cx], d = coarse[cz * side + cx + 1], b = coarse[(cz + 1) * side + cx], c = coarse[(cz + 1) * side + cx + 1];
        map[iz * wide + ix] = fx + fz <= 1 ? a + (d - a) * fx + (b - a) * fz : c + (b - c) * (1 - fx) + (d - c) * (1 - fz);
      }
    }
    this.heights = new THREE.DataTexture(map, wide, wide, THREE.RedFormat, THREE.FloatType);
    this.heights.needsUpdate = true;
    const place = { coverHeights: { value: this.heights }, coverMap: { value: new THREE.Vector3(corner, cell / times, wide) }, sun };
    // One set of layers for all the kinds of land here, each with its own share of every plant.
    const most = (what: Amount) => Math.max(...growing.map((plants) => plants?.[what] ?? 0));
    const plants = { grass: most("grass"), ferns: most("ferns"), stones: most("stones"), reeds: most("reeds"), mushrooms: most("mushrooms"), shells: most("shells"),
      flowers: growing.map((one) => one?.flowers ?? []).sort((a, b) => b.length - a.length)[0] };
    const of = (what: Amount | "flowers", layer: number) => ({ coverLayer: { value: layer }, coverKinds: { value: Array.from({ length: KINDS }, (_, kind) => {
      const one = growing[kind];
      return !one ? 0 : what === "flowers" ? Math.sign(one.flowers.length) : what === "grass" ? Math.sign(one.grass) : one[what] / Math.max(0.001, plants[what]);
    }) } });
    const petals = plants.flowers.map((colour) => new THREE.Color(colour)).map(({ r, g, b }) => new THREE.Vector3(r, g, b));

    const { coverDensity: density, coverReach: stretch } = quality, fine = density >= 0.5;
    const add = (reach: number, gap: number, amount: number, geometry: THREE.BufferGeometry, code: string, extra: Record<string, THREE.IUniform>, both = true) =>
      this.add(place, reach * stretch, gap / Math.sqrt(density), amount, geometry, code, extra, both);
    if (plants.grass) {
      const tall = plants.grass, wide = 1 / Math.sqrt(density), green = of("grass", 0);
      add(17, 0.19, 1.2, tuft(4, fine ? 4 : 2), GRASS, { ...green, coverTall: { value: tall }, coverWide: { value: 0.0065 * wide } });
      add(48, 0.40, 1.15, tuft(4, 2), GRASS, { ...green, coverTall: { value: tall }, coverWide: { value: 0.012 * wide } });
      if (fine) add(125, 1.05, 1.1, tuft(5, 1), GRASS, { ...green, coverTall: { value: tall * 1.1 }, coverWide: { value: 0.03 * wide } });
    }
    if (plants.flowers.length) add(46, 0.55, 0.85, flower(), FLOWER, { ...of("flowers", 0), coverPetals: { value: petals } });
    if (plants.ferns) add(42, 1.15, plants.ferns, fern(7), FERN, { ...of("ferns", 0), coverFronds: { value: 7 } });
    if (plants.reeds) add(95, 0.62, plants.reeds * 1.5, tuft(6, fine ? 6 : 3), REED, of("reeds", 0));
    if (plants.mushrooms && fine) add(22, 0.30, plants.mushrooms, mushroom(), MUSHROOM, of("mushrooms", 0));
    if (plants.shells && fine) add(20, 0.34, plants.shells * 0.35, shell(), SHELL, of("shells", 0));
    if (plants.stones) {
      const stone = () => new THREE.IcosahedronGeometry(1, 1).deleteAttribute("uv").deleteAttribute("normal");
      add(30, 0.75, plants.stones, stone(), STONE, { ...of("stones", 2), coverBig: { value: 0.11 } }, false);
      add(110, 4.6, plants.stones, new THREE.IcosahedronGeometry(1, fine ? 3 : 1).deleteAttribute("uv").deleteAttribute("normal"), STONE,
        { ...of("stones", 2), coverBig: { value: 0.5 } }, false);
    }
  }

  private add(
    place: { coverHeights: THREE.IUniform; coverMap: THREE.IUniform; sun: THREE.IUniform }, reach: number, gap: number, amount: number,
    shape: THREE.BufferGeometry, code: string, extra: Record<string, THREE.IUniform>, both: boolean,
  ) {
    const side = Math.ceil(reach * 1.5 / gap);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setIndex(shape.index);
    for (const [name, attribute] of Object.entries(shape.attributes)) geometry.setAttribute(name, attribute);
    geometry.instanceCount = side * side;
    const uniforms: Record<string, THREE.IUniform> = {
      ...Object.fromEntries(Object.entries(this.surface.uniforms).filter(([name]) => !["groundColour", "groundShape"].includes(name))),
      coverHeights: place.coverHeights, coverMap: place.coverMap, coverSun: place.sun,
      coverEye: this.eye, coverFeet: this.feet, coverCentre: { value: new THREE.Vector2() },
      coverGap: { value: gap }, coverReach: { value: reach }, coverSide: { value: side },
      coverSalt: { value: 17.3 * (this.layers.length + 1) }, coverAmount: { value: amount },
      windTime: this.wind.time, windStrength: this.wind.strength, windDirection: this.wind.direction, ...extra,
    };
    const material = new THREE.MeshStandardMaterial({ roughness: both ? 0.78 : 0.93, metalness: 0, side: both ? THREE.DoubleSide : THREE.FrontSide });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = PLACE + code + shader.vertexShader
        .replace("#include <beginnormal_vertex>", "vec3 coverPoint, objectNormal;\n coverVertex(coverPoint, objectNormal);")
        .replace("#include <begin_vertex>", "vec3 transformed = coverPoint;");
      // Blades are too thin to shine: wet grass is only darker.
      shader.fragmentShader = "#define OWN_WET\nvarying vec3 vCover;\n" + shader.fragmentShader
        .replace("#include <map_fragment>", "diffuseColor.rgb = vCover;")
        // Thin leaves catch the light from both sides.
        .replace("#include <normal_fragment_begin>", "vec3 normal = normalize(vNormal);\n vec3 nonPerturbedNormal = normal;");
    };
    material.customProgramCacheKey = () => `ground-cover-${code.length}`;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.raycast = () => {};
    this.layers.push({ mesh, reach, uniforms });
    this.group.add(mesh);
  }

  /** `feet` is where the player stands, or null outside Play. `ground` is the height under the camera. */
  update(camera: THREE.Camera, ground: number, feet: THREE.Vector3 | null) {
    this.eye.value.copy(camera.position);
    if (feet) this.feet.value.copy(feet);
    else this.feet.value.set(0, -1e5, 0);
    camera.getWorldDirection(this.look).setY(0);
    if (this.look.lengthSq() > 1e-6) this.look.normalize();
    for (const { mesh, reach, uniforms } of this.layers) {
      mesh.visible = camera.position.y - ground < reach;
      // More of it in front of the camera than behind.
      (uniforms.coverCentre.value as THREE.Vector2).set(
        camera.position.x + this.look.x * reach * 0.42, camera.position.z + this.look.z * reach * 0.42);
    }
  }

  dispose() {
    this.group.removeFromParent();
    this.heights.dispose();
    for (const { mesh } of this.layers) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
    this.layers = [];
  }
}
