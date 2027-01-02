import * as THREE from "three";
import type { Preview, Road } from "../../types";
import { shapeOf } from "../ground/shape";
import { groundHeight } from "../playWorld";
import { WALL_METRES, WALLS } from "../buildings/wallSurfaces";
import { WET_GLSL, type MirrorUniforms } from "../reflections";
import type { SurfaceTextures } from "../surfaceTextures";

/** How far apart the cross-sections of a road are, in metres. */
const STEP = 2;
export const KERB = 0.14;
/** Later roads lie a hair higher, so two roads never fight over a crossing. */
export const LIFT = 0.004;
export const WALK = 1.8;

export interface Section { x: number; y: number; z: number; /** To the right of the way along. */ rx: number; rz: number; along: number }
export interface Lane { road: Road; half: number; /** Kerbs and pavements, or a country road with a soft edge. */ town: boolean; sections: Section[]; /** Where it begins or ends on other roads. */ joins?: Join[] }

/** The stretch from `from` to `to`, in metres along a road, on which it comes out of another. */
interface Join { on: Lane; from: number; to: number }

/** Roads without a pavement: the backend calls them trails, tracks or lanes. */
const COUNTRY = /trail|track|lane|path/i;

/** The way a road runs: points every two metres on a smooth line. */
export function pathOf(road: Road): Lane {
  const curve = new THREE.CatmullRomCurve3(road.points.map(([x, y, z]) => new THREE.Vector3(x, y, z)), false, "centripetal");
  const length = road.points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - road.points[i][0], p[2] - road.points[i][2]), 0);
  const count = Math.max(2, Math.round(length / STEP)), half = road.width_m / 2, sections: Section[] = [];
  let along = 0;
  // By points and not by length: the smoothing keeps each point where the backend put it.
  for (let i = 0; i <= count; i++) {
    const p = curve.getPoint(i / count), way = curve.getTangent(i / count), flat = Math.hypot(way.x, way.z) || 1;
    if (i) along += Math.hypot(p.x - sections[i - 1].x, p.z - sections[i - 1].z);
    sections.push({ x: p.x, y: p.y, z: p.z, rx: -way.z / flat, rz: way.x / flat, along });
  }
  return { road, half, town: !COUNTRY.test(road.label), sections };
}

/** Raise a road above the ground, all the way across. One that was laid into the land rarely needs it. */
function above({ road, half, town, sections: path }: Lane, terrain: Preview["terrain"], laid: boolean): Lane {
  const sections = path.map((s) => ({ ...s })), wide = laid ? 0.75 : 1;
  const lift = sections.map((s) => {
    let highest = 0;
    for (let across = -wide; across <= wide; across += 0.25) highest = Math.max(highest, groundHeight(terrain, s.x + s.rx * half * across, s.z + s.rz * half * across) - s.y);
    return highest;
  });
  if (laid && !lift.some((value) => value > 0.3)) return { road, half, town, sections };
  const over = lift.map((_, i) => Math.max(...lift.slice(Math.max(0, i - 3), i + 4)));
  sections.forEach((s, i) => {
    const near = over.slice(Math.max(0, i - 3), i + 4);
    s.y += 0.06 + near.reduce((sum, value) => sum + value, 0) / near.length;
  });
  return { road, half, town, sections };
}

/** Metres over which a road climbs to meet one it crosses. */
const MEET = 18;

/** Every road's way, brought to one height where two of them cross. */
export function lanesOf(roads: Road[], terrain: Preview["terrain"]): Lane[] {
  const ways = roads.filter((road) => road.points.length > 1), laid = shapeOf(terrain)?.roads?.lanes, known = laid && JSON.stringify(laid.map(({ road }) => road)) === JSON.stringify(ways);
  const lanes = (known ? laid : ways.map(pathOf)).map((lane) => above(lane, terrain, Boolean(known)));
  // Those that were laid into the land already meet at one height.
  if (known) { joinEnds(lanes); return lanes; }
  // Twice, because raising one crossing can lift a road at the next one.
  for (let pass = 0; pass < 2; pass++) lanes.forEach((one, i) => { for (const other of lanes.slice(i + 1)) for (const spot of crossings(one, other)) level(one, other, spot); });
  joinEnds(lanes);
  return lanes;
}

/** Where two roads meet: the closest spot of every stretch on which they overlap. */
export function crossings(one: Lane, other: Lane): { x: number; z: number }[] {
  const found: { x: number; z: number }[] = [];
  let best: { x: number; z: number; away: number } | null = null;
  for (const { x, z } of other.sections) {
    const near = nearest(one, x, z, one.half);
    if (near && near.away < (best?.away ?? Infinity)) best = { x, z, away: near.away };
    if (!near && best) { found.push(best); best = null; }
  }
  return best ? [...found, best] : found;
}

/** Lift both roads to a flat crossing. They only ever rise, so the ground stays under them. */
function level(one: Lane, other: Lane, { x, z }: { x: number; z: number }) {
  const reach = one.half + other.half, both = [...one.sections, ...other.sections].map((s) => ({ s, away: Math.hypot(s.x - x, s.z - z) - reach })).filter(({ away }) => away < MEET);
  const top = Math.max(...both.map(({ s, away }) => away <= 0 ? s.y : -Infinity));
  for (const { s, away } of both) s.y = Math.max(s.y, top + (s.y - top) * THREE.MathUtils.smoothstep(away, 0, MEET));
}

/** Metres beside a road over which another that comes out of it finds its own height. */
const SHARED = 4;

/** A road that begins or ends on another lies as high as that one for as long as they share the ground, and finds its own way after. */
export function joinEnds(lanes: Lane[]) {
  for (const lane of lanes) {
    lane.joins = [];
    for (const sections of [lane.sections, [...lane.sections].reverse()]) {
      const [first] = sections, on = lanes.find((other) => other !== lane && nearest(other, first.x, first.z, other.half));
      if (!on || on.joins?.some((join) => join.on === lane)) continue;
      let gap = 0, last = first.along;
      for (const s of sections) {
        const near = nearest(on, s.x, s.z, lane.half + on.half), past = Math.abs(s.along - last);
        if (near) { gap = near.y - s.y; last = s.along; s.y = near.y; continue; }
        if (past > MEET) break;
        s.y += gap * (1 - THREE.MathUtils.smoothstep(past, 0, MEET));
      }
      lane.joins.push({ on, from: Math.min(first.along, last) - 1, to: Math.max(first.along, last) + 1 });
    }
  }
}

/** How high a road is beside its middle: level across, but where it comes out of another it leans with that one. */
function leaned({ joins }: Lane, x: number, z: number, along: number, y: number): number {
  for (const { on, from, to } of joins ?? []) {
    const near = along >= from && along <= to && nearest(on, x, z, on.half + SHARED);
    if (near) return near.y + (y - near.y) * THREE.MathUtils.smoothstep(near.away, on.half, on.half + SHARED);
  }
  return y;
}

/** The closest point on a road's middle, when it is within `reach` metres. */
function nearest(lane: Lane, x: number, z: number, reach: number) {
  let best: { away: number; y: number; section: number; t: number } | null = null;
  const { sections } = lane;
  for (let i = 1; i < sections.length; i++) {
    const a = sections[i - 1], b = sections[i];
    if (Math.abs(x - a.x) > reach + STEP * 2 || Math.abs(z - a.z) > reach + STEP * 2) continue;
    const dx = b.x - a.x, dz = b.z - a.z, t = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    const away = Math.hypot(a.x + dx * t - x, a.z + dz * t - z);
    if (away < (best?.away ?? reach)) best = { away, y: a.y + (b.y - a.y) * t, section: i, t };
  }
  return best;
}

/** Metres from a spot to the edge of the nearest other road: negative on it. */
export function toOther(lanes: Lane[], own: Lane, x: number, z: number): number {
  let edge = 99;
  for (const lane of lanes) if (lane !== own) edge = Math.min(edge, (nearest(lane, x, z, lane.half + 30)?.away ?? Infinity) - lane.half);
  return edge;
}

/** How much higher the middle of a road is, so rain runs off. Flat where roads meet. */
export const crownOf = (half: number, share: number, clear: number) => (1 - share * share) * 0.05 * Math.min(1, half / 4) * THREE.MathUtils.smoothstep(clear, 0, 8);

/** Asks how high the roads are, quickly enough for every step someone takes. */
export class RoadHeights {
  constructor(private lanes: Lane[]) {}

  /** The top of the road or the pavement at a spot, and the way up there; null beside the roads. */
  at(x: number, z: number): { y: number; up: [number, number, number] } | null {
    const { lanes } = this;
    let best: { y: number; up: [number, number, number] } | null = null, onRoad = false;
    lanes.forEach((lane, order) => {
      const near = nearest(lane, x, z, lane.half + (lane.town ? WALK : 0.35));
      if (!near) return;
      const inside = near.away <= lane.half;
      // Where a pavement crosses another road there is only the road.
      if (onRoad && !inside) return;
      const { sections, half } = lane, a = sections[near.section - 1], b = sections[near.section];
      const along = a.along + (b.along - a.along) * near.t, y = leaned(lane, x, z, along, near.y) + order * LIFT + (inside ? crownOf(half, near.away / half, toOther(lanes, lane, x, z)) : lane.town ? KERB : 0);
      if (best && y <= best.y && inside === onRoad) return;
      const run = Math.hypot(b.x - a.x, b.z - a.z) || 1, slope = (b.y - a.y) / run;
      best = { y, up: [-(b.x - a.x) / run * slope, 1, -(b.z - a.z) / run * slope] };
      onRoad ||= inside;
    });
    return best;
  }
}

class Strip {
  position: number[] = [];
  normal: number[] = [];
  /** Metres across from the middle and along, then metres to the nearest crossing and half the width. */
  way: number[] = [];
  look: number[] = [];
  index: number[] = [];

  corner(p: readonly number[], n: readonly number[], way: readonly number[], look: number): number {
    this.position.push(p[0], p[1], p[2]);
    this.normal.push(n[0], n[1], n[2]);
    this.way.push(way[0], way[1], way[2], way[3]);
    this.look.push(look);
    return this.look.length - 1;
  }

  quad(a: number, b: number, c: number, d: number) { this.index.push(a, b, c, a, c, d); }

  geometry(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.position, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(this.normal, 3));
    geometry.setAttribute("way", new THREE.Float32BufferAttribute(this.way, 4));
    geometry.setAttribute("look", new THREE.Float32BufferAttribute(this.look, 1));
    geometry.setIndex(this.index);
    return geometry;
  }
}

/** What a part of a street is, for the shader. */
export const LOOK = { town: 0, country: 1, kerb: 2, walk: 3, shoulder: 4 } as const;

/** All roads as one mesh: asphalt, kerbs and pavements, with crossings left open. */
export function roadGeometry(lanes: Lane[]): THREE.BufferGeometry {
  const strip = new Strip();
  lanes.forEach((lane, order) => {
    const { sections, half, town } = lane, clear = sections.map((s) => toOther(lanes, lane, s.x, s.z));
    const lift = order * LIFT;
    const spot = (s: Section, across: number, up: number, n: number[], way: number[], look: number) => {
      const x = s.x + s.rx * across, z = s.z + s.rz * across;
      return strip.corner([x, leaned(lane, x, z, s.along, s.y) + up, z], n, way, look);
    };
    const rows = town ? [-1, -0.5, 0, 0.5, 1] : [-1, -0.92, -0.5, 0, 0.5, 0.92, 1];
    let before: number[] | null = null;
    sections.forEach((s, i) => {
      const row = rows.map((t) => spot(s, half * t, lift + crownOf(half, t, clear[i]), [0, 1, 0], [half * t, s.along, clear[i], half], town ? LOOK.town : LOOK.country));
      if (before) for (let k = 1; k < row.length; k++) strip.quad(before[k - 1], before[k], row[k], row[k - 1]);
      before = row;
    });
    for (const side of [-1, 1]) {
      // How far along each stretch between crossings is, found to a few centimetres.
      const free = (s: Section, at: number) => toOther(lanes, lane, s.x + s.rx * side * at, s.z + s.rz * side * at);
      const between = (a: Section, b: Section, t: number): Section => {
        const mix = (key: keyof Section) => a[key] + (b[key] - a[key]) * t;
        return { x: mix("x"), y: mix("y"), z: mix("z"), rx: mix("rx"), rz: mix("rz"), along: mix("along") };
      };
      const profile: [number, number, number, number][] = town
        // Offset from the middle, height over the road's edge, what it is, and how much its normal leans out.
        ? [[half, 0, LOOK.kerb, 0], [half, KERB, LOOK.kerb, 0], [half + 0.16, KERB, LOOK.kerb, 1], [half + 0.16, KERB, LOOK.walk, 1], [half + WALK, KERB + 0.02, LOOK.walk, 1], [half + WALK, KERB + 0.02, LOOK.kerb, 2], [half + WALK + 0.03, -1.6, LOOK.kerb, 2]]
        : [[half - 0.25, 0.03, LOOK.shoulder, 1], [half + 0.35, 0.0, LOOK.shoulder, 1], [half + 1.5, -0.55, LOOK.shoulder, 1]];
      let last: number[] | null = null;
      const row = (s: Section) => {
        const corners = profile.map(([across, up, look, lean]) => {
          const n = lean === 0 ? [-s.rx * side, 0, -s.rz * side] : lean === 2 ? [s.rx * side, 0, s.rz * side] : [0, 1, 0];
          return spot(s, side * across, lift + up, n, [across * side, s.along, 99, half], look);
        });
        if (last) for (let k = 1; k < corners.length; k++) {
          if (town && (k === 3 || k === 5)) continue;
          if (side > 0) strip.quad(last[k - 1], last[k], corners[k], corners[k - 1]);
          else strip.quad(last[k], last[k - 1], corners[k - 1], corners[k]);
        }
        last = corners;
      };
      // Pavements stop where the other road's kerb begins.
      const reach = town ? half + 0.05 : half - 0.2;
      sections.forEach((s, i) => {
        const open = free(s, reach) > 0;
        if (i) {
          const was = free(sections[i - 1], reach) > 0;
          if (open !== was) {
            let low = 0, high = 1;
            for (let k = 0; k < 7; k++) { const mid = (low + high) / 2; if ((free(between(sections[i - 1], s, mid), reach) > 0) === was) low = mid; else high = mid; }
            row(between(sections[i - 1], s, was ? low : high));
            if (was) last = null;
          }
        }
        if (open) row(s); else last = null;
      });
    }
  });
  return strip.geometry();
}

const layer = (name: (typeof WALLS)[number]) => WALLS.indexOf(name);
const metres = (name: (typeof WALLS)[number]) => WALL_METRES[layer(name)].toFixed(2);

/** Asphalt with painted lines, kerb stones, slabs and gravel edges, all in one material. `simple` leaves out stains and wear. */
export function createRoadMaterial(textures: SurfaceTextures, wet: { value: number }, mirror: MirrorUniforms, simple = false): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  if (simple) (material as THREE.Material & { defines?: Record<string, string> }).defines = { STANDARD: "", SIMPLE_ROADS: "" };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.wallColour = { value: textures.colour };
    shader.uniforms.wallShape = { value: textures.shape };
    Object.assign(shader.uniforms, mirror, { wet });
    shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>
      attribute vec4 way;
      attribute float look;
      varying vec4 vWay;
      varying vec3 vRoadAt;
      flat varying float vLook;`).replace("#include <begin_vertex>", `#include <begin_vertex>
      vWay = way; vLook = look; vRoadAt = position;`);
    shader.fragmentShader = "#define OWN_WET\n#define SNOW_WORN roadWorn\n" + shader.fragmentShader.replace("#include <common>", `#include <common>
      precision highp sampler2DArray;
      uniform sampler2DArray wallColour, wallShape;
      uniform float wet;
      ${WET_GLSL}
      varying vec4 vWay;
      varying vec3 vRoadAt;
      flat varying float vLook;
      vec4 roadShaped;
      float roadGloss;
      // How much of the snow here is driven or trodden away.
      float roadWorn = 0.0;
      vec3 roadUp;
      float roadDice(float n) { return fract(sin(n * 91.345 + 11.7) * 43758.5453); }
      // How much of a pixel a painted band covers. Far away a pixel is wider than the band, and gets only its share.
      float band(float d, float halfWide) { d = abs(d); float soft = fwidth(d) * 0.75 + 0.004; return (1.0 - smoothstep(halfWide - soft, halfWide + soft, d)) * min(1.0, halfWide / soft); }`)
      .replace("#include <map_fragment>", `
      int look = int(vLook + 0.5);
      float across = abs(vWay.x), edge = vWay.w - across, crossing = vWay.z;
      vec2 flatAt = vRoadAt.xz;
      vec3 tone;
      roadGloss = 0.0;
      if (look <= 1) {
        // Laid by the world and not by the road, so two roads that meet look like one.
        vec3 at = vec3(flatAt / ${metres("asphalt")}, ${layer("asphalt").toFixed(1)});
        vec4 fine = texture(wallColour, at);
        roadShaped = texture(wallShape, at);
        #ifdef SIMPLE_ROADS
        float broad = 0.85;
        #else
        float broad = texture(wallColour, vec3(flatAt * 0.021, 1.0)).r * 0.6 + texture(wallColour, vec3(flatAt * 0.0063 + 0.4, 1.0)).r * 0.4;
        #endif
        tone = (look == 0 ? vec3(0.088, 0.090, 0.094) : vec3(0.135, 0.130, 0.122)) * fine.rgb * (0.55 + broad * 0.5);
        // Tyres polish two tracks in each lane, and oil darkens the strip between them.
        float straight = smoothstep(0.0, 6.0, crossing), lane = abs(across - vWay.w * 0.5);
        tone *= 1.0 + straight * (0.10 * band(lane - 0.75, 0.32) - 0.12 * band(lane, 0.35) * broad);
        #ifdef SIMPLE_ROADS
        float worn = 0.8;
        #else
        // A road that has been mended: squares of newer asphalt with a sealed rim, strips of tar over old cracks, and covers in the lanes.
        {
          // Rounded, because a width between two corners is never quite the same in two dots.
          float own = floor(vWay.w * 4.0 + 0.5), part = floor(vWay.y / 12.0), dice = roadDice(part + own), along = vWay.y - (part + 0.3 + 0.4 * fract(dice * 7.1)) * 12.0;
          vec2 off = abs(vec2(vWay.x - (fract(dice * 3.3) - 0.5) * vWay.w * 1.1, along)) - vec2(0.45 + 0.75 * fract(dice * 11.7), 0.5 + 1.5 * fract(dice * 19.3));
          float outside = max(off.x, off.y) + (fine.a - 0.3) * 0.02, mended = step(0.62, dice) * straight;
          tone *= 1.0 - mended * (0.24 * (1.0 - smoothstep(-0.01, 0.01, outside)) + 0.34 * band(outside, 0.03));
          float wobble = (texture(wallColour, vec3(vWay.x * 0.13, part * 0.37, 1.0)).r - 0.9) * 2.6 + (texture(wallColour, vec3(vWay.x * 0.61, part * 0.71, 1.0)).r - 0.9) * 0.7;
          float tar = step(dice, 0.42) * straight * band(along + wobble + vWay.x * (dice - 0.2), 0.035) * step(abs(vWay.x), vWay.w * (0.35 + dice));
          tone *= 1.0 - 0.5 * tar;
          roadShaped.b = mix(roadShaped.b, 0.42, tar);
          float block = floor(vWay.y / 34.0), pick = roadDice(block * 1.7 + 3.1 + own), hole = length(vec2(vWay.x - (fract(pick * 5.3) < 0.5 ? -0.5 : 0.5) * vWay.w, vWay.y - (block + 0.2 + 0.6 * pick) * 34.0));
          float seen = 1.0 - smoothstep(0.012, 0.035, max(length(dFdx(vRoadAt.xz)), length(dFdy(vRoadAt.xz)))), gap = band(hole - 0.34, 0.008);
          if (look == 0 && hole < 0.46) {
            float rim = 1.0 - smoothstep(0.40, 0.42, hole), cover = 1.0 - smoothstep(0.335, 0.345, hole);
            vec2 studs = abs(fract(vRoadAt.xz * 9.0) - 0.5);
            tone = mix(tone, mix(vec3(0.15, 0.148, 0.143), vec3(0.085, 0.080, 0.075) * mix(1.25, 0.7 + 0.9 * smoothstep(0.34, 0.28, max(studs.x, studs.y)), seen), cover) * (1.0 - 0.6 * gap), rim * straight);
            roadShaped.b = mix(roadShaped.b, 0.5, cover * straight);
          }
        }
        float slush = texture(wallColour, vec3(flatAt * 0.19, 1.0)).r + texture(wallColour, vec3(flatAt * 0.57 + 0.2, 1.0)).r - 1.9;
        roadWorn = mix(0.45, max(smoothstep(0.52, 0.16, abs(lane - 0.75) + slush * 1.5), 0.18), straight) * (0.86 + slush);
        float worn = smoothstep(0.30, 0.62, fine.a * 0.5 + texture(wallColour, vec3(flatAt * 0.11, 1.0)).r * 0.75 - 0.35);
        #endif
        float paint = 0.0;
        vec3 colour = vec3(0.62, 0.61, 0.57);
        if (look == 0) {
          float far = smoothstep(5.2, 5.6, crossing);
          float middle = band(vWay.x, 0.07) * band(fract(vWay.y / 9.0) * 9.0 - 1.9, 1.6);
          paint = max(middle, band(edge - 0.35, 0.06)) * far;
          paint = max(paint, band(crossing - 4.7, 0.18) * step(0.25, edge));
          paint = max(paint, band(crossing - 2.4, 1.35) * band(fract(vWay.x / 1.1) * 1.1 - 0.55, 0.28) * step(0.3, edge));
        } else paint = band(vWay.x, 0.055) * band(fract(vWay.y / 12.0) * 12.0 - 2.2, 1.5) * smoothstep(3.0, 5.0, crossing) * 0.85;
        tone = mix(tone, colour * (0.75 + 0.25 * fine.r), paint * worn * 0.92);
        // Leaves and dust gather along the gutter.
        float gutter = smoothstep(0.55, 0.05, edge) * straight;
        tone = mix(tone, vec3(0.13, 0.115, 0.095), gutter * 0.55 * broad);
        float puddle = smoothstep(0.50, 0.40, broad) * smoothstep(0.5, 0.2, roadShaped.a) ;
        roadGloss = wet * mix(0.72, 1.0, puddle);
        #ifndef SIMPLE_ROADS
        if (look == 1) {
          float ragged = texture(wallColour, vec3(flatAt * 0.31, 1.0)).r * 2.4 + texture(wallColour, vec3(flatAt * 0.9, 10.0)).r * 0.5 - 2.35;
          tone = mix(tone, vec3(0.20, 0.165, 0.12) * texture(wallColour, vec3(flatAt / ${metres("gravel")}, ${layer("gravel").toFixed(1)})).rgb, smoothstep(0.45, 0.05, edge + ragged * 0.6));
        }
        #endif
      } else if (look == 4) {
        vec3 at = vec3(flatAt / ${metres("gravel")}, ${layer("gravel").toFixed(1)});
        roadShaped = texture(wallShape, at);
        tone = mix(vec3(0.30, 0.255, 0.195), vec3(0.21, 0.165, 0.115), texture(wallColour, vec3(flatAt * 0.13, 1.0)).r) * texture(wallColour, at).rgb;
        roadGloss = wet * 0.25;
      } else {
        bool kerb = look == 2;
        vec2 on = kerb ? vec2(vWay.y, across + vRoadAt.y) : vec2(vWay.y, across);
        vec3 at = kerb ? vec3(on / 2.4, 0.0) : vec3(on / ${metres("slabs")}, ${layer("slabs").toFixed(1)});
        roadShaped = texture(wallShape, at);
        float broad = texture(wallColour, vec3(flatAt * 0.05, 1.0)).r;
        tone = (kerb ? vec3(0.40, 0.395, 0.38) : vec3(0.36, 0.35, 0.335)) * texture(wallColour, at).rgb * (0.45 + broad * 0.6);
        if (kerb) tone *= 1.0 - 0.45 * band(fract(vWay.y) - 0.5, 0.008);
        roadGloss = wet * 0.55;
        // People walk in the middle of a pavement.
        if (!kerb) roadWorn = 0.55 * smoothstep(0.05, 0.5, broad - 0.55 + texture(wallColour, vec3(flatAt * 0.41, 1.0)).r - 0.9);
      }
      diffuseColor.rgb = tone * mix(1.0, roadShaped.a, 0.6) * (1.0 - roadGloss * 0.42);`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(roadShaped.b, 0.07, roadGloss);")
      .replace("#include <normal_fragment_maps>", `{
        // Everything lies flat enough to lay the bumps along the world's east and south.
        vec2 bump = (roadShaped.xy * 2.0 - 1.0) * (1.0 - roadGloss * 0.85);
        roadUp = normalize(vec3(bump.x, 1.0, bump.y) * vec3(0.35, 1.0, 0.35));
        normal = normalize(normal + mat3(viewMatrix) * vec3(bump.x, 0.0, bump.y) * (vLook == 2.0 ? 0.3 : 1.0));
      }`)
      .replace("#include <opaque_fragment>", `
      #if defined(USE_ENVMAP) && !defined(SIMPLE_ROADS)
      if (roadGloss > 0.01) {
        outgoingLight = wetStreet(outgoingLight - reflectedLight.indirectSpecular, getIBLRadiance(geometryViewDir, normal, 0.2), vRoadAt, roadUp, roadGloss);
      }
      #endif
      #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => simple ? "simple-roads" : "roads";
  return material;
}
