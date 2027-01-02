import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { GROUND_MEADOW, GROUND_NOISE, GROUND_VARIES } from "../terrainSurface";
import { WIND_GLSL } from "../wind";
import { BLADE, DICE_GLSL } from "./places";
import { TRODDEN_GLSL } from "./trodden";

/** What every plant's vertex program starts with: its place from the pictures of places.ts, and what bends it. */
export const PLANT = /* glsl */ `
  precision highp float;
  precision highp int;
  precision highp sampler2D;
  uniform sampler2D meadowRoot, meadowLie, meadowKind, meadowTint;
  uniform vec3 coverEye, coverFeet, coverSun;
  uniform vec2 windDirection;
  attribute float slot;
  uniform float coverGap, coverFrom, coverReach, coverSalt, windTime, windStrength;
  uniform int coverTile, coverSide;
  varying vec3 vCover;
  // Across a blade from -1 to 1, along it from 0 to 1, how close by it is, and how much it shines.
  varying vec4 vBlade;
  // How much sun finds its way to it past the grass around it. coverMown is how tall that grass is, in metres, or 0 where the picture quality leaves its shade out.
  varying float vSunlit;
  uniform float coverMown;
  ${GROUND_NOISE}
  ${GROUND_VARIES}
  ${GROUND_MEADOW}
  ${DICE_GLSL}
  ${WIND_GLSL}
  ${TRODDEN_GLSL}

  vec2 coverId; vec4 coverDice, coverKind; vec3 coverRoot, coverUp, coverTint;
  float coverAway, coverRoom, coverNeed, coverBroad, coverLocal, coverGreen;
  // This plant's place: always the same for the same patch of ground, wherever the camera is.
  void coverSpot() {
    int own = int(slot + 0.5);
    ivec2 cell = ivec2(floor(modelMatrix[3].xz / coverGap + 0.5)) + ivec2(own % coverTile, own / coverTile);
    ivec2 spot = (cell + coverSide * 1024) % coverSide;
    vec4 root = texelFetch(meadowRoot, spot, 0), lie = texelFetch(meadowLie, spot, 0);
    coverKind = texelFetch(meadowKind, spot, 0);
    vec4 land = texelFetch(meadowTint, spot, 0);
    coverTint = land.rgb; coverGreen = land.a;
    coverId = vec2(cell);
    coverDice = coverRandom(coverId + coverSalt);
    coverRoot = root.xyz; coverNeed = root.w;
    coverUp = vec3(lie.x, sqrt(max(0.05, 1.0 - dot(lie.xy, lie.xy))), lie.y);
    coverBroad = lie.z; coverLocal = lie.w;
    coverAway = distance(coverRoot, coverEye);
    // Less room towards the end of its reach, and none where a finer layer stands closer by.
    coverRoom = (1.0 - smoothstep(coverReach * 0.45, coverReach, coverAway)) * smoothstep(coverFrom * 0.55, coverFrom, coverAway + 0.01);
    vBlade = vec4(0.0);
  }
  // From 0 to 1: whether it grows here, and how far it has shrunk towards the end of its reach.
  float coverGrow() { return smoothstep(0.0, 0.18, max(coverDice.z, 0.002) * (coverRoom / coverNeed - 1.0)); }
  // A flower's own colour, or the one that somebody chose for the flowers here (places.ts).
  vec3 coverPetals3(vec3 usual) {
    if (coverKind.y < 0.5) return usual;
    int packed3 = int(coverKind.y - 0.5);
    return pow(vec3(packed3 % 256, packed3 / 256 % 256, packed3 / 65536) / 255.0, vec3(2.2));
  }
  vec2 coverSway(float height) {
    float flutter = sin(windTime * 5.0 + coverDice.w * 40.0 + coverRoot.x) * 0.05;
    return windDirection * windStrength * height * (0.10 + windGust(coverRoot.xz, windTime, windDirection) + flutter);
  }
  // How high the grass stands at a place: by parts of the meadow, and bunch by bunch.
  float coverTop(vec2 at) {
    return coverMown * mix(0.40, 0.96, smoothstep(0.30, 0.70, groundLocal(at) * 0.6 + coverBroad * 0.4)) * mix(0.72, 1.12, groundNoise(at * 1.7 + 4.0))
      // Where it was trodden down, the sun gets to what lies there.
      * (1.0 - 0.85 * smoothstep(0.15, 0.75, troddenAt(at).z));
  }
  float coverLight(vec3 at) {
    float stands = COVER_STANDS;
    if (coverMown * stands <= 0.0) return 1.0;
    float climb = max(coverSun.y, 0.07), flat2 = max(length(coverSun.xz), 0.001), high = at.y - coverRoot.y;
    vec2 way = coverSun.xz / flat2;
    // Blades between here and the open sky: the lower the sun, the longer its way through them.
    float light = exp(-max(0.0, coverTop(at.xz) * 0.92 - high) / climb * 1.5);
    // Tall bunches towards the sun, which lean with the wind.
    vec2 lean = coverSway(coverMown * 0.8);
    if (coverAway < 26.0) for (int i = 0; i < 3; i++) {
      float far = i == 0 ? 0.32 : i == 1 ? 0.85 : 1.9;
      float over = coverTop(at.xz + way * far - lean) - dot(coverUp.xz, way) / coverUp.y * far - high - far * climb / flat2;
      light *= 1.0 - 0.60 * smoothstep(-0.04, 0.14, over) * (1.0 - smoothstep(16.0, 26.0, coverAway));
    }
    return mix(1.0, mix(0.10, 1.0, light), stands);
  }
  vec2 coverPush(vec2 at, float height, out float pressed) {
    vec2 from = at - coverFeet.xz;
    float gap = length(from);
    pressed = (1.0 - smoothstep(0.12, 0.62, gap)) * step(abs(coverRoot.y - coverFeet.y), 1.0);
    vec2 push = from / max(gap, 0.01) * pressed * height * 0.8;
    // Where somebody went a while ago it still lies, and gets up again: each plant in its own time, first a little and then all the way.
    vec4 trod = troddenAt(at);
    float late = coverDice.w * 0.5, lies = smoothstep(late, late + 0.45, trod.z) * 0.92;
    push = mix(trod.xy * lies * height * 0.95, push, pressed);
    pressed = max(pressed, lies);
    return push;
  }
`;

/** Several blades in one tuft. `position` holds side, height along the blade, and which blade. */
export function tuft(blades: number, joints: number): THREE.BufferGeometry {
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
  return shape(position, index);
}

function shape(position: number[], index: number[]) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  return geometry;
}

/** Three sorts of grass: soft meadow grass, broad arching blades, and fine upright bunches. */
export const GRASS = /* glsl */ `
  uniform float coverTall, coverWide, coverLoose;
  void coverVertex(out vec3 point, out vec3 facing) {
    coverSpot();
    float grow = coverGrow();
    point = coverRoot; facing = coverUp; vCover = vec3(0.0);
    if (grow <= 0.0) return;
    float t = position.y, dry = coverKind.w;
    int sort = int(coverKind.x + 0.05);
    vec4 dice = coverRandom(coverId * 1.7 + position.z * vec2(13.7, 31.1) + coverSalt);
    // How tall, how wide and how far it arches.
    vec3 build = sort == 1 ? vec3(1.14, 1.75, 1.0) : sort == 2 ? vec3(0.74, 0.62, 0.42) : vec3(1.0, 1.0, 0.68);
    float turn = dice.x * 6.2831, lush = smoothstep(0.30, 0.70, coverLocal * 0.6 + coverBroad * 0.4);
    vec2 aim = vec2(cos(turn), sin(turn)), offset = aim * coverGap * 0.75 * coverLoose * sqrt(dice.y);
    float height = coverTall * build.x * coverKind.y * mix(0.50, 1.0, lush) * mix(0.55, 1.18, dice.z) * mix(0.35, 1.0, grow), pressed;
    vec3 root = coverRoot + vec3(offset.x, -dot(coverUp.xz, offset) / coverUp.y - 0.02, offset.y);
    vec2 lean = normalize(aim + vec2(cos(coverKind.z), sin(coverKind.z)) * 0.8 + 0.001);
    float arch = build.z * mix(0.30, 1.0, dice.w), gust = windGust(root.xz, windTime, windDirection);
    // Each blade swings back and forth a little in the gust that holds it down.
    float swing = sin(windTime * (5.0 + dice.z * 3.0) + dice.w * 40.0 + root.x * 1.7) * (0.03 + gust * 0.10);
    vec2 push = windDirection * windStrength * height * (0.10 + gust * 1.15 + swing) + coverPush(root.xz, height, pressed);
    height *= 1.0 - pressed * 0.74;
    vec2 tip = lean * height * arch * 0.75 + push;
    float over = min(length(tip) / max(height, 0.01), 1.5);
    // It curves over instead of growing longer: the further out its tip, the lower it hangs.
    vec3 knee = vec3(tip.x * 0.24, height * mix(0.62, 0.92, arch), tip.y * 0.24), end = vec3(tip.x, height * (1.0 - 0.30 * arch - 0.30 * over * over), tip.y);
    point = root + knee * 2.0 * t * (1.0 - t) + end * t * t;
    vec3 along = normalize(knee * (1.0 - t) + (end - knee) * t + vec3(0.0, 0.001, 0.0));
    vec2 look = normalize(coverEye.xz - root.xz + 0.001), side = vec2(-lean.y, lean.x), wide = vec2(-look.y, look.x);
    // Turned a little towards you, or half of all blades would be seen from their edge.
    side = normalize(side * (dot(side, wide) < 0.0 ? -1.0 : 1.0) + wide * 0.55 + 0.001);
    // Never thinner than about a pixel, so far grass doesn't flicker.
    float width = max(coverWide * build.y * mix(0.75, 1.2, dice.y) * (1.0 + fract(coverKind.x + 0.01) * 1.6), coverAway * 0.0011) * (1.0 - pow(t, 2.3)) * mix(0.68, 1.0, smoothstep(0.0, 0.3, t));
    vec3 across = vec3(side.x, 0.0, side.y);
    point += across * position.x * width;
    float near = 1.0 - smoothstep(5.0, 24.0, coverAway);
    vec3 flat3 = normalize(cross(along, across));
    if (flat3.y < 0.0) flat3 = -flat3;
    vec3 soft = normalize(coverUp + vec3(lean.x, 0.0, lean.y) * 0.25 + coverSun * 0.40);
    facing = normalize(mix(soft, normalize(flat3 + across * position.x * 0.6 * near), mix(0.22, 0.50, near)));
    vec3 low = sort == 1 ? vec3(0.26, 0.40, 0.16) : sort == 2 ? vec3(0.40, 0.46, 0.20) : vec3(0.33, 0.45, 0.15);
    vec3 high = sort == 1 ? vec3(0.51, 0.68, 0.29) : sort == 2 ? vec3(0.74, 0.76, 0.40) : vec3(0.64, 0.75, 0.28);
    vec3 tone = mix(low, high, t * 0.75 + dice.z * 0.25) * coverTint * groundMeadow(coverBroad, coverLocal);
    // Dry tips in dry places, and some dead blades everywhere.
    vec3 own = coverTint * vec3(${BLADE.join(", ")}), straw = mix(vec3(0.70, 0.61, 0.38), mix(vec3(dot(own, vec3(0.3, 0.6, 0.1))), own, 0.6) * 1.1 + 0.10, coverGreen);
    tone = mix(tone, straw, max(step(0.95 - dry * 0.32, dice.w) * 0.9, dry * mix(0.35, 0.75, smoothstep(0.2, 1.0, t))));
    vCover = tone * tone * mix(0.30, 1.0, smoothstep(0.0, 0.60, t)) * (0.88 + coverBroad * 0.24) * mix(0.86, 1.14, fract(coverKind.z * 3.7))
      // Blades with short turf between them are no lighter than that turf.
      * mix(0.38, 1.0, coverLoose);
    vBlade = vec4(position.x, t, near, mix(1.0, 0.35, dry));
  }
`;

/** Last year's grass: short stalks that lie on the ground and hide it. */
export const THATCH = /* glsl */ `
  void coverVertex(out vec3 point, out vec3 facing) {
    coverSpot();
    float grow = coverGrow();
    point = coverRoot; facing = coverUp; vCover = vec3(0.0);
    if (grow <= 0.0) return;
    float t = position.y;
    vec4 dice = coverRandom(coverId * 2.9 + position.z * vec2(5.3, 23.9) + coverSalt), more = coverRandom(coverId * 3.7 + position.z * vec2(9.1, 2.3));
    float turn = dice.x * 6.2831, span = mix(0.09, 0.26, dice.y) * grow, high = mix(0.012, 0.055, dice.z);
    vec2 aim = vec2(cos(turn), sin(turn)), start = (more.xy - 0.5) * coverGap * 1.6, at = start + aim * span * (t - 0.5);
    point = coverRoot + vec3(at.x, -dot(coverUp.xz, at) / coverUp.y + high * (0.25 + sin(t * 3.0) * 0.9), at.y);
    vec2 side = vec2(-aim.y, aim.x);
    point += vec3(side.x, 0.0, side.y) * position.x * max(0.0028, coverAway * 0.0009) * (1.0 - t * t * 0.6);
    facing = normalize(coverUp + vec3(side.x, 0.0, side.y) * (position.x * 0.5 + more.z - 0.5) * 0.6);
    vec3 tone = mix(vec3(0.33, 0.27, 0.15), vec3(0.60, 0.51, 0.31), more.w);
    tone = mix(tone, vec3(0.27, 0.34, 0.14), step(0.55, more.z) * 0.85);
    vCover = tone * tone * coverTint * mix(0.45, 0.95, dice.z);
  }
`;

/** Clover: `position` holds a point of a leaflet, and which of nine it is. Three make a leaf. */
export function clover(): THREE.BufferGeometry {
  const outline = [[0, 0], [-0.52, 0.52], [-0.40, 0.95], [0, 0.84], [0.40, 0.95], [0.52, 0.52]], position: number[] = [], index: number[] = [];
  for (let leaflet = 0; leaflet < 9; leaflet++) {
    const start = position.length / 3;
    for (const [x, y] of outline) position.push(x, y, leaflet);
    for (let k = 1; k < outline.length - 1; k++) index.push(start, start + k + 1, start + k);
  }
  return shape(position, index);
}

export const CLOVER = /* glsl */ `
  void coverVertex(out vec3 point, out vec3 facing) {
    coverSpot();
    float grow = coverGrow();
    point = coverRoot; facing = coverUp; vCover = vec3(0.0);
    if (grow <= 0.0) return;
    float leaf = floor(position.z / 3.0), part = position.z - leaf * 3.0, pressed;
    vec4 dice = coverRandom(coverId * 1.9 + leaf * vec2(17.3, 4.1) + coverSalt), more = coverRandom(coverId * 4.3 + leaf * vec2(3.7, 11.9));
    float high = mix(0.035, 0.115, dice.x) * mix(0.5, 1.0, grow), size = mix(0.016, 0.028, dice.y) * mix(0.6, 1.0, grow);
    vec2 start = (more.xy - 0.5) * coverGap * 1.3, bend = coverSway(high) * 0.5 + coverPush(coverRoot.xz + start, high, pressed) * 0.5;
    vec3 middle = coverRoot + vec3(start.x + bend.x, -dot(coverUp.xz, start) / coverUp.y + high * (1.0 - pressed * 0.6), start.y + bend.y);
    float turn = dice.z * 6.2831 + part * 2.0944;
    vec2 out2 = vec2(cos(turn), sin(turn)), side = vec2(-out2.y, out2.x);
    // Leaflets are folded along their middle, and each leaf is tilted its own way.
    vec3 tilt = normalize(vec3(more.z - 0.5, 1.6, more.w - 0.5));
    vec2 flat2 = out2 * position.y + side * position.x;
    point = middle + vec3(flat2.x, abs(position.x) * 0.30 + position.y * 0.10 - dot(flat2, tilt.xz) / tilt.y, flat2.y) * size;
    facing = normalize(tilt - vec3(side.x, 0.0, side.y) * position.x * 0.7 + coverSun * 0.15);
    vec3 tone = mix(vec3(0.27, 0.45, 0.15), vec3(0.40, 0.58, 0.22), dice.w) * coverTint;
    // The pale band across each leaflet.
    tone = mix(tone, vec3(0.50, 0.62, 0.38), step(0.5, position.y) * step(position.y, 0.6) * 0.55);
    vCover = tone * tone * mix(0.40, 1.0, smoothstep(0.0, 0.5, position.y)) * mix(0.55, 1.0, dice.x);
    vBlade = vec4(position.x * 1.6, position.y, 1.0 - smoothstep(3.0, 9.0, coverAway), 0.7);
  }
`;

/** A tall stem with a seed head. `position`: side or corner, along the stem or which grain, and 0 for the stem or 1 for a grain. */
export function stalk(grains: number, joints: number): THREE.BufferGeometry {
  const position: number[] = [], index: number[] = [];
  for (let joint = 0; joint <= joints; joint++) {
    position.push(-1, joint / joints, 0, 1, joint / joints, 0);
    if (joint) { const a = joint * 2; index.push(a - 2, a - 1, a, a - 1, a + 1, a); }
  }
  for (let grain = 0; grain < grains; grain++) {
    const start = position.length / 3;
    for (let corner = 0; corner < 4; corner++) position.push(corner, grain / (grains - 1), 1);
    index.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }
  return shape(position, index);
}

/** Two sorts: a dense brush, and loose grains that nod on thin branches. */
export const STALK = /* glsl */ `
  uniform float coverTall;
  void coverVertex(out vec3 point, out vec3 facing) {
    coverSpot();
    float grow = coverGrow();
    point = coverRoot; facing = coverUp; vCover = vec3(0.0);
    if (grow <= 0.0) return;
    vec4 dice = coverRandom(coverId * 2.7 + coverSalt * 1.3);
    bool loose = coverKind.x > 0.5;
    float turn = dice.x * 6.2831, height = coverTall * coverKind.y * mix(1.35, 2.05, dice.y) * mix(0.4, 1.0, grow), pressed;
    vec2 aim = vec2(cos(turn), sin(turn)), push = coverSway(height) * 1.05 + coverPush(coverRoot.xz, height, pressed);
    height *= 1.0 - pressed * 0.5;
    vec2 tip = aim * height * mix(0.05, 0.30, dice.z) + push;
    float over = min(length(tip) / height, 1.4), t = position.z < 0.5 ? position.y : mix(loose ? 0.62 : 0.80, 1.0, position.y);
    vec3 knee = vec3(tip.x * 0.25, height * 0.66, tip.y * 0.25), end = vec3(tip.x, height * (1.0 - 0.32 * over * over), tip.y);
    point = coverRoot + knee * 2.0 * t * (1.0 - t) + end * t * t;
    vec3 along = normalize(knee * (1.0 - t) + (end - knee) * t);
    vec2 look = normalize(coverEye.xz - coverRoot.xz + 0.001);
    vec3 across = vec3(-look.y, 0.0, look.x);
    vec3 straw = mix(vec3(0.66, 0.58, 0.36), vec3(0.58, 0.60, 0.33), dice.w);
    if (position.z < 0.5) {
      point += across * position.x * max(0.0015, coverAway * 0.00055);
      facing = normalize(vec3(look.x, 0.5, look.y) + coverSun * 0.4);
      vec3 tone = mix(vec3(0.34, 0.44, 0.18), straw, smoothstep(0.1, 0.8, t));
      vCover = tone * tone * coverTint * mix(0.35, 1.0, smoothstep(0.0, 0.5, t));
    } else {
      float round3 = position.y * 57.0, spin = round3 * 2.4 + dice.x * 9.0;
      vec3 east = normalize(cross(along, vec3(0.31, 0.12, 0.94))), out3 = east * cos(spin) + cross(along, east) * sin(spin);
      float reach = loose ? mix(0.052, 0.010, position.y) * mix(0.5, 1.0, fract(round3 * 0.37)) : 0.0035 * sin(min(1.0, position.y * 0.9 + 0.12) * 3.0);
      vec3 seat = point + out3 * reach - (loose ? vec3(0.0, reach * 0.55, 0.0) : vec3(0.0));
      vec3 grain = loose ? normalize(out3 * 0.5 + along * 0.2 - vec3(0.0, 0.9, 0.0)) : normalize(along + out3 * 0.55);
      float span = max(loose ? 0.009 : 0.012, coverAway * 0.0011), wide = max(span * 0.26, coverAway * 0.0006);
      vec3 cross3 = normalize(cross(grain, vec3(look.x, 0.3, look.y)));
      int corner = int(position.x + 0.5);
      point = seat + (corner == 0 ? vec3(0.0) : corner == 1 ? grain * span * 0.45 + cross3 * wide : corner == 2 ? grain * span : grain * span * 0.45 - cross3 * wide);
      facing = normalize(out3 + coverUp * 0.6 + coverSun * 0.5);
      vec3 tone = loose ? straw * mix(0.85, 1.12, fract(round3 * 0.61)) : mix(straw, vec3(0.50, 0.40, 0.33), dice.z * 0.7);
      vCover = tone * tone * mix(0.6, 1.0, float(corner == 2));
      vBlade = vec4(0.0, 0.0, 0.0, 0.0);
    }
  }
`;

/** A flower from some steps away: a stem, seven petals and a round middle. `part`: 0 stem, 1 petal, 2 middle; `which` petal, from 0 to 1. */
export function flower(): THREE.BufferGeometry {
  const position: number[] = [], part: number[] = [], index: number[] = [];
  const add = (x: number, y: number, z: number, kind: number, which = 0) => { position.push(x, y, z); part.push(kind, which); return part.length / 2 - 1; };
  const stem = [add(-1, 0, 0, 0), add(1, 0, 0, 0), add(-1, 0.55, 0, 0), add(1, 0.55, 0, 0), add(0, 1, 0, 0)];
  index.push(stem[0], stem[1], stem[2], stem[1], stem[3], stem[2], stem[2], stem[3], stem[4]);
  for (let i = 0; i < 7; i++) {
    const a = i / 7 * Math.PI * 2, wide = 0.40;
    const at = (turn: number, r: number, y: number) => add(Math.cos(turn) * r, y, Math.sin(turn) * r, 1, i / 6);
    const near = at(a, 0.16, 0), left = at(a - wide, 0.76, 0.16), right = at(a + wide, 0.76, 0.16), tip = at(a, 1, 0.10);
    index.push(near, right, left, left, right, tip);
  }
  const middle = add(0, 0.2, 0, 2), ring = Array.from({ length: 6 }, (_, i) => add(Math.cos(i / 3 * Math.PI) * 0.27, 0.06, Math.sin(i / 3 * Math.PI) * 0.27, 2));
  ring.forEach((point, i) => index.push(middle, ring[(i + 1) % 6], point));
  return shape(position, index).setAttribute("part", new THREE.Float32BufferAttribute(part, 2));
}

/** Stands where the modelled flowers stand (flowers.ts), and is as tall, wide and coloured as they are. */
export const FLOWER = /* glsl */ `
  attribute vec2 part;
  uniform vec3 coverPetals[4];
  void coverVertex(out vec3 point, out vec3 facing) {
    coverSpot();
    float grow = coverGrow();
    point = coverRoot; facing = coverUp; vCover = vec3(0.0);
    if (grow <= 0.0) return;
    vec4 dice = coverRandom(coverId * 2.3 + coverSalt * 1.9);
    int kind = int(coverKind.x + 0.5);
    // Daisy, dandelion, poppy, bellflower, lavender: how tall the plant and how wide its flower is.
    vec2 build = kind == 0 ? vec2(0.50, 0.040) : kind == 1 ? vec2(0.30, 0.034) : kind == 2 ? vec2(0.54, 0.052) : kind == 3 ? vec2(0.58, 0.022) : vec2(0.48, 0.017);
    float turn = dice.x * 6.2831, grown = mix(0.78, 1.22, dice.y) * grow, height = build.x * grown, pressed;
    vec2 aim = vec2(cos(turn), sin(turn));
    vec2 bend = aim * height * 0.08 + coverSway(height) * 0.9 + coverPush(coverRoot.xz, height, pressed);
    height *= 1.0 - pressed * 0.5;
    if (part.x < 0.5) {
      float t = position.y;
      vec2 look = normalize(coverEye.xz - coverRoot.xz + 0.001);
      point = coverRoot + vec3(bend.x * t * t, height * t, bend.y * t * t);
      point.xz += vec2(-look.y, look.x) * position.x * max(0.004, coverAway * 0.0005);
      facing = normalize(coverUp + coverSun * 0.4);
      vCover = vec3(0.10, 0.17, 0.045) * mix(0.4, 1.0, t);
    } else {
      // Bells and lavender hang along the upper half of their stem.
      float size = max(build.y * grown, coverAway * 0.0011), along = kind > 2 ? (kind == 3 ? mix(0.52, 1.0, part.y) : mix(0.76, 1.0, part.y)) : 1.0;
      vec3 seat = coverRoot + vec3(bend.x * along * along, height * along, bend.y * along * along);
      vec3 axis = normalize(vec3(bend.x, height * 1.1, bend.y) + vec3(aim.x, 0.0, aim.y) * 0.25 * height);
      vec3 east = normalize(cross(axis, vec3(0.31, 0.12, 0.94))), north = cross(east, axis);
      float cup = kind == 2 ? 3.2 : kind > 2 ? 4.0 : 1.0;
      point = seat + (east * position.x + north * position.z + axis * position.y * cup) * size;
      if (kind > 2 && part.x > 1.5) point = seat;
      facing = normalize(axis + coverSun * 0.35);
      vec3 own = coverPetals3(coverPetals[min(kind, 3)]) * (0.86 + dice.w * 0.22);
      vCover = part.x < 1.5 ? own * mix(0.7, 1.0, length(position.xz)) : kind == 2 ? vec3(0.05, 0.05, 0.04) : kind == 1 ? own * vec3(0.9, 0.75, 0.6) : vec3(0.80, 0.50, 0.04);
    }
  }
`;

/** Arching fronds with a toothed edge. `position`: side, distance along the frond, which frond. */
export function fern(fronds: number): THREE.BufferGeometry {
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
  return shape(position, index);
}

/** The same fronds close by: a stem with leaflets of their own, longest below the middle and swept towards the tip. */
export function leafyFern(fronds: number, pairs: number): THREE.BufferGeometry {
  const position: number[] = [], index: number[] = [];
  for (let frond = 0; frond < fronds; frond++) {
    let row = position.length / 3;
    for (let i = 0; i <= 6; i++, row += 2) {
      position.push(-0.03 * (1.1 - i / 6), i / 6, frond, 0.03 * (1.1 - i / 6), i / 6, frond);
      if (i) index.push(row - 2, row - 1, row, row - 1, row + 1, row);
    }
    for (let i = 0; i < pairs; i++) for (const side of [-1, 1]) {
      const t = 0.14 + 0.84 * (i + (side > 0 ? 0.5 : 0)) / pairs, long = Math.sin(Math.min(1, (t - 0.05) * 1.12) ** 0.72 * Math.PI) * 1.12 + 0.05, wide = 0.40 / pairs, sweep = 0.055 * long, first = position.length / 3;
      // Foot, front, tip and back, with a lobe on each side of the middle.
      for (const [out, along] of [[0, -0.5], [0, 0.5], [0.34, 1], [0.70, 0.62], [1, 0], [0.70, -0.62], [0.34, -1]]) position.push(side * long * out, t + sweep * out * out + wide * along, frond);
      for (let k = 1; k < 6; k++) index.push(first, first + k, first + k + 1);
    }
  }
  return shape(position, index);
}

export const FERN = /* glsl */ `
  uniform float coverFronds;
  void coverVertex(out vec3 point, out vec3 facing) {
    coverSpot();
    float grow = coverGrow();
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
    point.y -= position.x * position.x * reach * 0.07;
    facing = normalize(coverUp + vec3(aim.x, 0.0, aim.y) * 0.25 + vec3(-aim.y, 0.0, aim.x) * position.x * 0.45 + coverSun * 0.2);
    vec3 tone = mix(vec3(0.27, 0.40, 0.14), vec3(0.47, 0.62, 0.22), t * 0.7 + dice.z * 0.3) * mix(1.0, 0.82, abs(position.x) * 0.5) * coverTint;
    vCover = tone * tone * mix(0.35, 1.0, smoothstep(0.0, 0.5, t));
  }
`;

export const STONE = /* glsl */ `
  uniform float coverBig;
  float stoneBump(vec3 way, vec2 seed) {
    return groundNoise(way.xy * 1.7 + seed) + groundNoise(way.yz * 1.7 + seed.yx + 9.0) + groundNoise(way.zx * 3.1 + seed) * 0.5 - 1.25;
  }
  void coverVertex(out vec3 point, out vec3 facing) {
    coverSpot();
    float grow = coverGrow();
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
    tone = mix(tone, vec3(0.40, 0.43, 0.24), smoothstep(0.45, 0.95, facing.y) * smoothstep(0.35, 0.6, coverLocal) * 0.35 * coverGreen);
    // Under trees moss creeps over the top of a stone and down into its dents.
    float moss = smoothstep(0.25, 0.75, coverKind.x) * smoothstep(0.05, 0.55, facing.y + stoneBump(way * 1.6, seed + 5.0) * 0.9 + (dice.y - 0.5) * 0.7);
    tone = mix(tone, mix(vec3(0.27, 0.38, 0.12), vec3(0.46, 0.56, 0.19), groundNoise(way.xz * 9.0 + seed)), moss * 0.92);
    vCover = tone * tone * mix(0.5, 1.0, smoothstep(-0.5, 0.3, way.y));
  }
`;

/** Reeds: tall leaves, and stems with a brown head. The first stalk of each clump has the head. */
/** Lumps of soil and small stones: each is a ball, and how far its points lie from the middle says which of them it is. The first two can be large. `details` is how finely each is made. */
export function crumbs(details: readonly number[]): THREE.BufferGeometry {
  const position: number[] = [], index: number[] = [];
  details.forEach((detail, one) => {
    const ball = mergeVertices(new THREE.IcosahedronGeometry(1, detail).deleteAttribute("uv").deleteAttribute("normal")), corners = ball.getAttribute("position"), first = position.length / 3;
    for (let i = 0; i < corners.count; i++) position.push(corners.getX(i) * (one + 1), corners.getY(i) * (one + 1), corners.getZ(i) * (one + 1));
    for (const corner of ball.index!.array) index.push(first + corner);
  });
  return shape(position, index);
}

export const CRUMB = /* glsl */ `
  float crumbBump(vec3 way, vec2 seed) { return groundNoise(way.xy * 2.1 + seed) + groundNoise(way.yz * 2.1 + seed.yx + 9.0) - 1.0; }
  void coverVertex(out vec3 point, out vec3 facing) {
    coverSpot();
    float grow = coverGrow();
    point = coverRoot; facing = coverUp; vCover = vec3(0.0);
    if (grow <= 0.0) return;
    float which = floor(length(position) - 0.5);
    vec3 way = normalize(position);
    vec4 dice = coverRandom(coverId * 3.1 + which * vec2(17.3, 7.9) + coverSalt), roll = coverRandom(coverId * 6.3 + which * vec2(3.7, 29.1) + coverSalt);
    // Most are tiny, a few are as large as a walnut. About one in three is a pebble, the rest is soil that holds together.
    bool stone3 = roll.x < 0.34;
    float size = (which < 1.5 ? mix(0.0040, stone3 ? 0.014 : 0.019, dice.x * dice.x * dice.x) : mix(0.0020, 0.0062, dice.x * dice.x)) * mix(0.6, 1.0, grow), turn = dice.y * 6.2831;
    vec2 seed = dice.zw * 40.0;
    vec3 shape3 = vec3(1.0, stone3 ? mix(0.50, 0.78, dice.z) : mix(0.60, 0.95, dice.z), mix(0.70, 1.0, dice.w));
    float bump = crumbBump(way, seed), radius = 1.0 + bump * (stone3 ? 0.22 : 0.55);
    // Soil breaks along flat faces.
    vec3 cut = normalize(dice.wxz - 0.5), cut2 = normalize(roll.wxy - 0.5);
    if (!stone3) radius = min(radius, min(0.66 / max(dot(way, cut), 0.3), 0.72 / max(dot(way, cut2), 0.3)));
    vec3 body = way * radius * shape3 * size, normalAt = normalize(way / shape3);
    mat2 spin = mat2(cos(turn), -sin(turn), sin(turn), cos(turn));
    body.xz = spin * body.xz; normalAt.xz = spin * normalAt.xz;
    // The small ones lie close around the larger ones.
    vec2 off = (roll.yz - 0.5) * coverGap * 1.9 * mix(0.35, 1.0, roll.w);
    vec3 foot = coverRoot + vec3(off.x, -dot(coverUp.xz, off) / coverUp.y, off.y);
    point = foot + body + coverUp * size * (stone3 ? 0.18 : 0.30);
    facing = normalize(mix(normalAt, normalize(body), 0.35));
    vec3 earth = mix(vec3(0.34, 0.255, 0.18), vec3(0.60, 0.475, 0.355), roll.w * 0.75 + bump * 0.25) * coverTint;
    vec3 rock = mix(vec3(0.46, 0.405, 0.345), vec3(0.76, 0.70, 0.61), roll.w) * mix(vec3(1.0), coverTint, 0.4);
    vec3 tone = stone3 ? rock : earth;
    // Dark where it meets the ground.
    vCover = tone * tone * mix(0.45, 1.05, smoothstep(-0.55, 0.45, way.y + bump * 0.2));
    vBlade = vec4(0.5, 0.0, 0.0, 0.0);
  }
`;

export const REED = /* glsl */ `
  void coverVertex(out vec3 point, out vec3 facing) {
    coverSpot();
    float grow = coverGrow();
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
export function mushroom(): THREE.BufferGeometry {
  const rows = 9, sides = 9, position: number[] = [], index: number[] = [];
  for (let row = 0; row < rows; row++) for (let k = 0; k <= sides; k++) position.push(k / sides, row, 0);
  for (let row = 0; row < rows - 1; row++) for (let k = 0; k < sides; k++) {
    const a = row * (sides + 1) + k;
    index.push(a, a + sides + 1, a + 1, a + 1, a + sides + 1, a + sides + 2);
  }
  return shape(position, index);
}

export const MUSHROOM = /* glsl */ `
  void coverVertex(out vec3 point, out vec3 facing) {
    coverSpot();
    float grow = coverGrow();
    point = coverRoot; facing = coverUp; vCover = vec3(0.0);
    if (grow <= 0.0) return;
    // Outline from the foot to the top: how wide, and how high.
    const vec2 LINE[9] = vec2[9](vec2(0.20, -0.1), vec2(0.15, 0.25), vec2(0.13, 0.62), vec2(0.72, 0.60), vec2(1.0, 0.66), vec2(0.94, 0.80), vec2(0.68, 0.96), vec2(0.34, 1.05), vec2(0.0, 1.08));
    int row = int(position.y);
    vec4 dice = coverRandom(coverId * 5.3 + coverSalt);
    float size = mix(0.03, 0.09, dice.x * dice.x) * grow, wide = mix(0.45, 0.85, dice.y), turn = position.x * 6.2831;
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
export function shell(): THREE.BufferGeometry {
  const across = 12, out = 4, position: number[] = [], index: number[] = [];
  for (let row = 0; row <= out; row++) for (let k = 0; k <= across; k++) position.push(k / across * 2 - 1, row / out, 0);
  for (let row = 0; row < out; row++) for (let k = 0; k < across; k++) {
    const a = row * (across + 1) + k;
    index.push(a, a + 1, a + across + 1, a + 1, a + across + 2, a + across + 1);
  }
  return shape(position, index);
}

export const SHELL = /* glsl */ `
  void coverVertex(out vec3 point, out vec3 facing) {
    coverSpot();
    float grow = coverGrow();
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
