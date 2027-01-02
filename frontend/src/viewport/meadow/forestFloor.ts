import * as THREE from "three";
import { LITTER } from "../groundUse";

/*
 * What lies under trees: fallen leaves that curl as they dry, needles, twigs and cones.
 * places.ts says where; the shaders here give every one its own size, turn, curl and colour.
 */

/** A net of corners in `position`: across from -1 to 1, along from 0 to 1, and which piece. */
function net(across: number, along: number, pieces = 1, round = false): THREE.BufferGeometry {
  const position: number[] = [], index: number[] = [];
  for (let piece = 0; piece < pieces; piece++) {
    const first = position.length / 3;
    for (let row = 0; row <= along; row++) for (let k = 0; k <= across; k++) position.push(round ? k / across : k / across * 2 - 1, row / along, piece);
    for (let row = 0; row < along; row++) for (let k = 0; k < across; k++) {
      const a = first + row * (across + 1) + k, b = a + across + 1;
      index.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  return geometry;
}

/** How many shoots stand on a cushion of moss. */
const SHOOTS = 150;

export const FLOOR = {
  leaf: (fine: boolean) => net(2, fine ? 5 : 2),
  needles: () => net(1, 1, 9),
  twig: () => net(4, 5, 2, true),
  cone: () => net(12, 14, 1, true),
  moss: () => new THREE.IcosahedronGeometry(1, 1).deleteAttribute("uv").deleteAttribute("normal"),
  /** The single shoots of a cushion, that you only see from close by. */
  shoots: () => net(1, 2, SHOOTS),
  seedling: (fine: boolean) => net(2, fine ? 4 : 2, fine ? 10 : 7),
};

/** Turns a corner that is given over flat ground so that it lies on this ground. */
const LIE = /* glsl */ `
  vec3 floorLie(vec3 flat3) {
    vec3 side = normalize(cross(coverUp, vec3(0.0, 0.0, 1.0))), ahead = cross(side, coverUp);
    return side * flat3.x + coverUp * flat3.y + ahead * flat3.z;
  }
  vec3 floorTurn(vec3 at, float turn) { return vec3(at.x * cos(turn) - at.z * sin(turn), at.y, at.x * sin(turn) + at.z * cos(turn)); }
`;

export const LEAF = /* glsl */ `
  ${LIE}
  // How wide a leaf is along its middle: a beech's is oval, an oak's has lobes, a birch's and a poplar's are broad at the stalk, and a willow's is a narrow blade.
  float floorWide(float along, int whose, float slim) {
    float t = clamp(along, 0.0, 1.0);
    if (whose == ${LITTER.oak}) return sin(3.1416 * pow(t, 1.35)) * (abs(t - 0.6) < 0.09 ? 0.55 : 1.0) * slim * 1.15 + 0.012;
    if (whose == ${LITTER.birch} || whose == ${LITTER.poplar}) return smoothstep(0.02, 0.26, t) * pow(1.0 - t, 0.85) * slim * 1.75 + 0.012;
    if (whose == ${LITTER.willow}) return pow(max(0.0, sin(3.1416 * pow(t, 0.85))), 0.8) * slim * 0.42 + 0.010;
    return pow(max(0.0, sin(3.1416 * pow(t, 0.80))), 0.75) * slim * (whose == ${LITTER.apple} ? 1.2 : 1.0) + 0.012;
  }
  // A leaf with a stalk: its halves fold up, and its tip and edges curl more the drier it is.
  vec3 floorLeaf(float across, float along, float curl, float fold, float slim, int whose) {
    float wide = floorWide(along, whose, slim), x = across * wide;
    float lift = abs(x) * fold + x * x * curl * 2.2 + pow(max(0.0, along - 0.35), 2.0) * curl * 1.6 + sin(along * 9.0 + across * 2.0) * abs(across) * 0.030 * curl;
    return vec3(x * (1.0 - curl * 0.35), lift, along - 0.5);
  }
  void coverVertex(out vec3 point, out vec3 facing) {
    coverSpot();
    float grow = coverGrow();
    point = coverRoot; facing = coverUp; vCover = vec3(0.0);
    if (grow <= 0.0) return;
    vec4 dice = coverRandom(coverId * 4.7 + coverSalt), roll = coverRandom(coverId * 9.1 + 2.0 + coverSalt);
    int whose = int(coverKind.x + 0.5);
    float size = mix(0.045, 0.105, dice.x) * (whose == ${LITTER.birch} ? 0.62 : whose == ${LITTER.apple} ? 0.78 : whose == ${LITTER.poplar} ? 0.88 : whose == ${LITTER.broadleaf} ? 1.0 : 1.18) * grow, curl = mix(0.05, 0.75, dice.y * dice.y), fold = mix(0.05, 0.45, roll.x), slim = mix(0.24, 0.36, roll.y);
    // Some lie on their back.
    float over = roll.z < 0.35 ? -1.0 : 1.0, turn = dice.z * 6.2831;
    vec3 at = floorLeaf(position.x, position.y, curl, fold, slim, whose), aside = floorLeaf(position.x + 0.25, position.y, curl, fold, slim, whose) - floorLeaf(position.x - 0.25, position.y, curl, fold, slim, whose);
    vec3 along = floorLeaf(position.x, position.y + 0.06, curl, fold, slim, whose) - floorLeaf(position.x, position.y - 0.06, curl, fold, slim, whose), way = normalize(cross(along, aside + vec3(0.0001, 0.0, 0.0)));
    // Lying on other leaves tips it to one side.
    float tip = (roll.w - 0.5) * 0.9;
    at.y = (over > 0.0 ? at.y : curl * 0.5 - at.y) + at.x * tip + 0.06 + dice.w * 0.16 + coverKind.y * (0.15 + roll.x * 0.9); way = normalize(way + vec3(-tip, 0.0, 0.0));
    point = coverRoot + floorLie(floorTurn(at, turn)) * size;
    facing = floorLie(floorTurn(way, turn));
    vec3 tone = dice.w < 0.34 ? vec3(0.50, 0.33, 0.19) : dice.w < 0.62 ? vec3(0.62, 0.43, 0.23) : dice.w < 0.80 ? vec3(0.42, 0.25, 0.16) : dice.w < 0.95 ? vec3(0.70, 0.53, 0.25) : vec3(0.55, 0.28, 0.17);
    // Two in three have the colour that this kind turns, the others are old and brown like all.
    if (dice.w > 0.34) tone = whose == ${LITTER.oak} ? mix(vec3(0.47, 0.33, 0.20), vec3(0.62, 0.48, 0.29), roll.w)
      : whose == ${LITTER.birch} ? mix(vec3(0.66, 0.50, 0.20), vec3(0.80, 0.68, 0.28), roll.w) : whose == ${LITTER.poplar} ? mix(vec3(0.58, 0.44, 0.20), vec3(0.80, 0.68, 0.27), roll.w)
      : whose == ${LITTER.willow} ? mix(vec3(0.52, 0.44, 0.24), vec3(0.64, 0.61, 0.33), roll.w) : whose == ${LITTER.apple} ? mix(vec3(0.52, 0.37, 0.20), vec3(0.60, 0.53, 0.28), roll.w) : tone;
    tone *= mix(0.78, 1.12, roll.x) * (0.90 + coverLocal * 0.2) * mix(0.82, 1.0, smoothstep(0.0, 0.4, position.y));
    vCover = tone * tone;
    vBlade = vec4(position.x, position.y, 1.0 - smoothstep(3.0, 7.0, coverAway), 0.35);
  }
`;

export const NEEDLES = /* glsl */ `
  ${LIE}
  void coverVertex(out vec3 point, out vec3 facing) {
    coverSpot();
    float grow = coverGrow();
    point = coverRoot; facing = coverUp; vCover = vec3(0.0);
    if (grow <= 0.0) return;
    vec4 dice = coverRandom(coverId * 3.3 + position.z * 7.7 + coverSalt), roll = coverRandom(coverId * 8.3 + position.z * 1.9 + coverSalt);
    float turn = dice.x * 6.2831, reach = mix(0.05, 0.10, dice.y), t = position.y - 0.5, away = 1.0 + smoothstep(2.0, 9.0, coverAway) * 1.6;
    // Two needles hang together at one end.
    vec3 at = vec3(position.x * 0.0011 * away * (1.2 - position.y) + (mod(position.z, 2.0) * 2.0 - 1.0) * position.y * 0.004, 0.006 + dice.z * 0.012 + t * (roll.z - 0.5) * 0.02, t * reach);
    at = floorTurn(at, turn) + vec3(roll.x - 0.5, 0.0, roll.y - 0.5) * 0.17;
    point = coverRoot + floorLie(at) * grow;
    facing = normalize(coverUp + floorLie(floorTurn(vec3(position.x * 0.6, 0.0, 0.0), turn)));
    vec3 tone = mix(vec3(0.44, 0.27, 0.15), vec3(0.66, 0.44, 0.24), dice.w) * (roll.w > 0.92 ? vec3(0.72, 1.12, 0.72) : vec3(1.0));
    vCover = tone * tone;
  }
`;

export const TWIG = /* glsl */ `
  ${LIE}
  // A thin branch that bends a few times, with one side branch.
  vec3 twigLine(float t, vec4 dice, float branch) {
    vec3 main = vec3(sin(t * 5.0 + dice.x * 6.0) * 0.045 + (dice.y - 0.5) * 0.30 * t * t, 0.03 + sin(t * 4.0 + dice.z * 6.0) * 0.018, t - 0.5);
    if (branch < 0.5) return main;
    float start = 0.35 + dice.w * 0.3;
    vec3 foot = vec3(sin(start * 5.0 + dice.x * 6.0) * 0.045 + (dice.y - 0.5) * 0.30 * start * start, 0.03 + sin(start * 4.0 + dice.z * 6.0) * 0.018, start - 0.5);
    return foot + vec3((dice.x > 0.5 ? 0.26 : -0.26) * t, 0.05 * t, 0.24 * t);
  }
  void coverVertex(out vec3 point, out vec3 facing) {
    coverSpot();
    float grow = coverGrow();
    point = coverRoot; facing = coverUp; vCover = vec3(0.0);
    if (grow <= 0.0) return;
    vec4 dice = coverRandom(coverId * 5.9 + coverSalt), roll = coverRandom(coverId * 2.3 + 6.0 + coverSalt);
    float reach = mix(0.14, 0.55, roll.x * roll.x), t = position.y, thick = mix(0.0035, 0.009, roll.y) * (1.0 - t * 0.65) * (position.z > 0.5 ? 0.6 : 1.0), turn = roll.z * 6.2831, round = position.x * 6.2831;
    vec3 line = twigLine(t, dice, position.z) * reach, way = normalize(twigLine(t + 0.05, dice, position.z) - twigLine(t - 0.05, dice, position.z)), side = normalize(cross(way, vec3(0.0, 1.0, 0.0)));
    vec3 out3 = side * cos(round) + cross(side, way) * sin(round);
    point = coverRoot + floorLie(floorTurn(line + out3 * thick, turn)) * grow;
    facing = floorLie(floorTurn(out3, turn));
    vec3 tone = mix(vec3(0.36, 0.28, 0.22), vec3(0.55, 0.48, 0.40), roll.w) * (0.92 + 0.16 * fract(t * 5.0 + position.x * 3.0));
    vCover = tone * tone;
  }
`;

export const CONE = /* glsl */ `
  ${LIE}
  // Scales in rows that are shifted by half a scale, each with a lit lip and a dark gap below it.
  void coverVertex(out vec3 point, out vec3 facing) {
    coverSpot();
    float grow = coverGrow();
    point = coverRoot; facing = coverUp; vCover = vec3(0.0);
    if (grow <= 0.0) return;
    vec4 dice = coverRandom(coverId * 6.7 + coverSalt);
    float t = position.y, row = t * 14.0, scale = abs(fract(position.x * 6.0 + mod(floor(row + 0.5), 2.0) * 0.5) - 0.5) * 2.0;
    float size = mix(0.035, 0.065, dice.x) * grow, round = position.x * 6.2831 + t * 0.9, body = sin(3.1416 * pow(t, 0.72)) * mix(0.36, 0.52, dice.y), open = mod(floor(row + 0.5), 2.0);
    float wide = body * (0.80 + open * 0.26 + scale * 0.16), turn = dice.z * 6.2831, lean = (dice.w - 0.5) * 0.7;
    // It lies on its side.
    vec3 out3 = vec3(cos(round), sin(round), 0.0), at = vec3(out3.xy * wide, t - 0.5) + vec3(0.0, 0.40, 0.0);
    at.y += at.z * lean * 0.4;
    point = coverRoot + floorLie(floorTurn(at, turn)) * size;
    facing = floorLie(floorTurn(normalize(out3 + vec3(0.0, 0.0, open * 0.8 - 0.4)), turn));
    vec3 tone = mix(vec3(0.34, 0.22, 0.14), vec3(0.60, 0.44, 0.29), open * (0.45 + scale * 0.55)) * mix(0.85, 1.1, dice.x);
    vCover = tone * tone;
  }
`;

/** What a cushion of moss and the shoots on it share: its size, its shape and how it grows. */
const CUSHION = /* glsl */ `
  ${LIE}
  float mossBump(vec3 way, vec2 seed) { return groundNoise(way.xz * 2.3 + seed) * 0.55 + groundNoise(way.xz * 5.5 + way.y * 3.0 + seed.yx) * 0.45 - 0.5; }
  // Low and wide, and its rim runs out into the carpet around it.
  vec3 mossShape(vec3 way, vec4 dice, vec2 seed, out float bump) {
    bump = mossBump(way, seed);
    vec3 shape = vec3(1.0, mix(0.26, 0.44, dice.z), mix(0.62, 1.0, dice.w));
    return way * (1.0 + bump * 0.62) * shape - vec3(0.0, 0.10, 0.0);
  }
  float mossSize(vec4 dice, float grow) { return mix(0.030, 0.13, dice.x * dice.x) * grow; }
`;

/** A cushion of moss: a low lump with a soft, uneven top, dark where its shoots stand together. */
export const MOSS = /* glsl */ `
  ${CUSHION}
  void coverVertex(out vec3 point, out vec3 facing) {
    coverSpot();
    float grow = coverGrow();
    point = coverRoot; facing = coverUp; vCover = vec3(0.0);
    if (grow <= 0.0) return;
    vec4 dice = coverRandom(coverId * 4.1 + coverSalt);
    float size = mossSize(dice, grow), turn = dice.y * 6.2831, bump;
    vec2 seed = dice.zw * 30.0;
    vec3 way = normalize(position), body = mossShape(way, dice, seed, bump), slope = vec3(mossBump(way + vec3(0.12, 0.0, 0.0), seed) - bump, 0.0, mossBump(way + vec3(0.0, 0.0, 0.12), seed) - bump);
    point = coverRoot + floorLie(floorTurn(body, turn)) * size;
    facing = normalize(floorLie(floorTurn(normalize(way * vec3(1.0, 2.6, 1.3)) - slope * 2.6, turn)));
    vec3 tone = mix(vec3(0.17, 0.22, 0.07), vec3(0.36, 0.42, 0.15), clamp(0.45 + bump * 1.5 + (coverKind.x - 0.5) * 0.4, 0.0, 1.0)) * mix(0.50, 1.0, smoothstep(-0.1, 0.8, way.y));
    // Under its shoots it is darker than from further off, where they are its colour.
    vCover = tone * tone * mix(0.55, 1.0, smoothstep(2.0, 4.5, coverAway));
    // Where on the cushion this is, in centimetres, for the grain of its shoots.
    vBlade = vec4(body * size * 100.0 + dice.y * 50.0, 0.0);
  }
`;

/** The grain of a cushion's shoots, as light and dark spots a few millimetres wide. */
export const MOSS_GRAIN = /* glsl */ `
  float mossDice(vec3 at) { return fract(sin(dot(at, vec3(12.99, 78.23, 37.72))) * 43758.5); }
  float mossGrain(vec3 at) {
    vec3 cell = floor(at), part = fract(at); part *= part * (3.0 - 2.0 * part);
    vec4 low = vec4(mossDice(cell), mossDice(cell + vec3(1, 0, 0)), mossDice(cell + vec3(0, 1, 0)), mossDice(cell + vec3(1, 1, 0)));
    vec4 high = vec4(mossDice(cell + vec3(0, 0, 1)), mossDice(cell + vec3(1, 0, 1)), mossDice(cell + vec3(0, 1, 1)), mossDice(cell + 1.0));
    vec4 both = mix(low, high, part.z); vec2 flat2 = mix(both.xz, both.yw, part.x);
    return mix(flat2.x, flat2.y, part.y);
  }
`;

/** Its shoots: short green spikes that stand out all over it, with a lighter tip. */
export const SHOOT = /* glsl */ `
  ${CUSHION}
  void coverVertex(out vec3 point, out vec3 facing) {
    coverSpot();
    float grow = coverGrow();
    point = coverRoot; facing = coverUp; vCover = vec3(0.0);
    if (grow <= 0.0) return;
    vec4 dice = coverRandom(coverId * 4.1 + coverSalt), roll = coverRandom(coverId * 9.7 + position.z * 1.7 + coverSalt);
    float size = mossSize(dice, grow), turn = dice.y * 6.2831, bump, t = position.y;
    // Evenly round the upper half, each a little off its place.
    float y = 1.0 - (position.z + roll.x) / ${SHOOTS}.0 * 0.95, round = position.z * 2.39996 + roll.y * 0.6, out2 = sqrt(max(0.0, 1.0 - y * y));
    vec3 way = vec3(cos(round) * out2, y, sin(round) * out2), body = mossShape(way, dice, dice.zw * 30.0, bump);
    vec3 stands = normalize(way * vec3(0.8, 1.0, 0.8) + vec3(roll.z - 0.5, 0.55, roll.w - 0.5) * 0.8), side = normalize(cross(stands, vec3(roll.w - 0.5, 0.3, roll.z - 0.5)));
    // They stay a few millimetres long, however large the cushion is, and there are no gaps on a small one.
    float tall = mix(0.007, 0.015, roll.x) * mix(0.75, 1.0, smoothstep(0.03, 0.10, size)) * (1.0 - smoothstep(0.7, 1.0, coverAway / coverReach)), wide = max(0.0011, size * 0.022);
    vec3 at = body * size + stands * (tall * t - 0.002) + side * position.x * wide * (1.0 - t * 0.85);
    point = coverRoot + floorLie(floorTurn(at, turn));
    facing = normalize(floorLie(floorTurn(normalize(way + stands * 0.6), turn)));
    vec3 tone = mix(vec3(0.17, 0.24, 0.06), mix(vec3(0.40, 0.49, 0.14), vec3(0.56, 0.58, 0.22), roll.z * 0.7 + coverKind.x * 0.3), t) * mix(0.60, 1.0, smoothstep(0.0, 0.7, y));
    vCover = tone * tone;
    vBlade = vec4(1.0, 0.0, 0.0, 0.0);
  }
`;

export const SEEDLING = /* glsl */ `
  ${LIE}
  // A young tree: piece 0 is its stem, and the others are leaves in pairs that get smaller towards the top.
  void coverVertex(out vec3 point, out vec3 facing) {
    coverSpot();
    float grow = coverGrow();
    point = coverRoot; facing = vec3(0.0, 1.0, 0.0); vCover = vec3(0.0);
    if (grow <= 0.0) return;
    vec4 dice = coverRandom(coverId * 3.7 + coverSalt), roll = coverRandom(coverId * 7.9 + position.z * 3.1 + coverSalt);
    float high = mix(0.16, 0.62, dice.x * dice.x) * grow, turn = dice.y * 6.2831, t = position.y;
    vec2 bend = coverSway(high) * 0.8;
    float pressed; bend += coverPush(coverRoot.xz, high, pressed);
    if (position.z < 0.5) {
      vec2 off = vec2(sin(t * 4.0 + dice.z * 6.0), cos(t * 3.0 + dice.w * 6.0)) * 0.03 * high;
      vec2 side = normalize(vec2(coverEye.z - coverRoot.z, coverRoot.x - coverEye.x) + 0.001);
      point = coverRoot + vec3(off.x + side.x * position.x * 0.0035 * (1.3 - t), high * t, off.y + side.y * position.x * 0.0035 * (1.3 - t));
      point.xz += bend * t * t;
      facing = normalize(vec3(side.y, 0.3, -side.x) + vec3(side.x, 0.0, side.y) * position.x);
      vec3 bark = mix(vec3(0.42, 0.30, 0.20), vec3(0.42, 0.52, 0.24), t);
      vCover = bark * bark;
      return;
    }
    float leaf = position.z - 1.0, pair = floor(leaf / 2.0), level = min(1.0, 0.34 + pair * 0.17 + roll.x * 0.05), round = turn + mod(leaf, 2.0) * 3.1416 + pair * 1.75 + (roll.y - 0.5) * 0.5;
    float size = mix(0.085, 0.13, roll.z) * mix(1.05, 0.62, level) * mix(0.6, 1.15, high / 0.62), droop = mix(0.15, 0.85, roll.w) * (1.15 - level * 0.7);
    vec3 out3 = vec3(cos(round), 0.0, sin(round)), side = vec3(-out3.z, 0.0, out3.x);
    float wide = pow(max(0.0, sin(3.1416 * pow(t, 0.75))), 0.8) * 0.34, along = 0.18 + t;
    vec3 way = normalize(out3 + vec3(0.0, 0.45 - droop * t * 1.5, 0.0)), up = normalize(cross(side, way)); if (up.y < 0.0) up = -up;
    point = coverRoot + vec3(0.0, high * level, 0.0) + (out3 * along + vec3(0.0, along * 0.42 - along * along * droop * 0.75, 0.0) + side * position.x * wide + up * abs(position.x) * wide * 0.35) * size;
    point.xz += bend * level * level;
    point.y += sin(windTime * 6.0 + roll.x * 40.0) * windStrength * 0.02 * size * t;
    facing = normalize(up + side * position.x * -0.35 + vec3(0.0, 0.25, 0.0));
    vec3 tone = mix(vec3(0.36, 0.55, 0.20), vec3(0.52, 0.68, 0.27), roll.z * 0.6 + level * 0.4) * coverTint * mix(0.86, 1.05, t);
    vCover = tone * tone;
    vBlade = vec4(position.x, t, 1.0 - smoothstep(4.0, 10.0, coverAway), 0.6);
  }
`;
