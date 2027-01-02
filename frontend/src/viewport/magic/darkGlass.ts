import * as THREE from "three";
import { edge, opens, turnOf, type Field, type FieldShape, type Spot } from "../../engine/fields";
import { AROUND, skyDefines, type Around } from "./light";

/** A field of dark glass as it is drawn: how much of it is there, and how far its panes have fallen. */
export interface Standing {
  shape: FieldShape;
  x: number;
  z: number;
  ahead: Spot;
  /** Where the player went, for one that follows them. */
  trail?: Spot[];
  /** How much of it is there, from 0 to 1. */
  come: number;
  /** 0 stands, 1 is gone. */
  fallen: number;
}

/** Metres from one pane to the next, along the line. */
const PANE = 3;
const MOST = 160;
/** One block of glass of a step along the line, in shares of the step's own width, length and height. */
interface Block { across: number; wide: number; along: number; long: number; high: number; turn: number; dark: number; joins: number }
const WHOLE: Block = { across: 0, wide: 1, along: 0, long: 1, high: 1, turn: 0, dark: 1, joins: 0 };
/** Both its ends are closed, its left or right side lies against another block, or it's only darkness without any glass. */
const CLOSED = 3, LEFT = 4, RIGHT = 8, HAZE = 16, DOME = 32;
/** How high the sides of a hall are, next to its middle. */
const SIDES = 0.58;
/** The blocks that stand at one step of a field. `t` is how far along the line that is, from 0 to 1. */
export function blocksAt(form: FieldShape["form"], step: number, t: number): Block[] {
  const roll = (k: number) => { const value = Math.sin(step * 127.1 + k * 311.7) * 43758.5453; return value - Math.floor(value); };
  if (form === "rising") return [{ ...WHOLE, high: 0.28 + 0.72 * t, joins: CLOSED }];
  if (form === "hall") return [
    { ...WHOLE, wide: 0.46, joins: LEFT + RIGHT }, { ...WHOLE, across: -0.365, wide: 0.27, high: SIDES, joins: RIGHT }, { ...WHOLE, across: 0.365, wide: 0.27, high: SIDES, joins: LEFT },
  ];
  // Blades that lean away from each other on both sides of the way, and darkness that hangs between them.
  if (form === "shards") return [
    { ...WHOLE, dark: 0.45, high: 0.8, joins: HAZE },
    ...[-1, 1].map((side, i): Block => ({ across: side * (0.24 + 0.16 * roll(i)), wide: 0.10 + 0.14 * roll(i + 2), along: 0.3 * (roll(i + 4) - 0.5), long: 0.30 + 0.25 * roll(i + 6), high: 0.55 + 0.6 * roll(i + 8), turn: side * (0.15 + 0.7 * roll(i + 10)), dark: 1, joins: CLOSED })),
  ];
  return [WHOLE];
}
/** A piece of a field from above: its middle, which way it runs, how wide and long it is, and how much longer it gets to its outer side, or wider to its far end, for each metre. */
interface Step { x: number; z: number; way: Spot; wide: number; long: number; ends: number; sides: number; first: boolean; last: boolean }
/** The steps that a field is built of, one after the other. A dome is one piece, and isn't among them. */
export function stepsOf(field: Pick<Field, "shape" | "x" | "z" | "ahead" | "trail">): Step[] {
  const { shape, x, z, ahead, trail = [] } = field, { long, wide, outline = "line" } = shape, right = { x: -ahead.z, z: ahead.x };
  if (outline === "ring") {
    // As many flat panes as it takes to look round, each a little longer on its outer side.
    const middle = (long - wide) / 2, count = Math.max(8, Math.min(48, Math.round(middle * Math.PI * 2 / PANE))), half = Math.PI / count;
    return Array.from({ length: count }, (_, i) => {
      const turn = (i + 0.5) / count * Math.PI * 2, out = { x: ahead.x * Math.cos(turn) + right.x * Math.sin(turn), z: ahead.z * Math.cos(turn) + right.z * Math.sin(turn) };
      // Its own right side is the outer one, and the block counts to the left.
      return { x: x + out.x * middle * Math.cos(half), z: z + out.z * middle * Math.cos(half), way: { x: out.z, z: -out.x }, wide, long: 2 * middle * Math.sin(half), ends: -Math.tan(half), sides: 0, first: false, last: false };
    });
  }
  if (outline === "path") {
    // Steps of somebody's feet are short, so a few of them share a pane. The newest one grows with each step.
    const at: Spot[] = trail.slice(0, 1);
    for (const spot of trail.slice(1, -1)) if (Math.hypot(spot.x - at[at.length - 1].x, spot.z - at[at.length - 1].z) >= PANE * 0.72) at.push(spot);
    if (trail.length > 1) at.push(trail[trail.length - 1]);
    return at.slice(1).flatMap((b, i) => {
      const a = at[i], far = Math.hypot(b.x - a.x, b.z - a.z);
      // They lie over each other a little where it turns.
      return far < 1e-3 ? [] : [{ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, way: { x: (b.x - a.x) / far, z: (b.z - a.z) / far }, wide, long: far + 0.02, ends: 0, sides: 0, first: i === 0, last: i === at.length - 2 }];
    });
  }
  const count = Math.max(1, Math.min(MOST, Math.round(long / Math.max(PANE, long / 90)))), each = long / count, way = outline === "wall" ? right : ahead, off = outline === "wall" ? -long / 2 : 0, slope = outline === "cone" ? Math.tan(opens(shape)) : 0;
  return Array.from({ length: count }, (_, i) => {
    const middle = off + (i + 0.5) * each;
    return { x: x + way.x * middle, z: z + way.z * middle, way, wide: outline === "cone" ? Math.max(0.5, 2 * slope * middle) : wide, long: each, ends: 0, sides: slope, first: i === 0, last: i === count - 1 };
  });
}
/** Metres from side to side of the panes that a dome is made of. */
const FACET = 1.7;
/** How much of the darkness is left for a friend who stands in it. */
const FRIENDS = 0.34;

const VERTEX = `
  attribute vec4 place, size, more;
  // How much longer on one side, how much wider towards one end, and how far from its point the round end of a cone is.
  attribute vec3 skew;
  flat varying vec3 vSkew;
  flat varying vec3 vMiddle, vHalf;
  flat varying vec2 vAhead;
  flat varying vec4 vMore;
  varying vec3 vWorld;
  void main() {
    // place: middle on the ground and its height; size: across, up, along, and how dark; more: which pane, first or last, how new.
    vHalf = size.xyz * 0.5;
    vMiddle = place.xyz + vec3(0.0, vHalf.y, 0.0);
    vAhead = vec2(sin(place.w), cos(place.w));
    vMore = vec4(more.xyz, size.w);
    vSkew = skew;
    vec3 own = position * size.xyz;
    // Wider towards one end, or longer on one side: then pieces of a cone and of a ring lie flush.
    own.xz += sign(position.xz) * skew.yx * own.zx;
    vWorld = vMiddle + vec3(own.x * vAhead.y + own.z * vAhead.x, own.y, -own.x * vAhead.x + own.z * vAhead.y);
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
  }`;

/**
 * What light goes through on its way to the eye: the glass takes some of it, and more the longer the way is.
 * Everything that stands inside gets less light too. The glass itself shows the sky and the sun.
 */
const FRAGMENT = `
  ${AROUND}
  uniform sampler2D envMap;
  uniform float eyes, veil;
  flat varying vec3 vMiddle, vHalf;
  flat varying vec2 vAhead;
  flat varying vec3 vSkew;
  flat varying vec4 vMore;
  varying vec3 vWorld;
  #include <common>
  #include <cube_uv_reflection_fragment>
  vec3 toOwn(vec3 v) { return vec3(v.x * vAhead.y - v.z * vAhead.x, v.y, v.x * vAhead.x + v.z * vAhead.y); }
  vec3 toWorld(vec3 v) { return vec3(v.x * vAhead.y + v.z * vAhead.x, v.y, -v.x * vAhead.x + v.z * vAhead.y); }
  /** The outer side a place lies on, or none for the side that joins the next pane. */
  vec3 sideAt(vec3 p) {
    if (vMore.y > 15.5) return vec3(0.0);
    // The far end of a cone is round.
    if (vSkew.z > 0.0) { vec2 out_ = vec2(p.x, p.z + vHalf.x / vSkew.y); if (length(out_) > vSkew.z - 0.02 && vHalf.y - abs(p.y) > 0.01) return vec3(normalize(out_), 0.0).xzy; }
    vec3 near = vec3((vHalf.x + vSkew.y * p.z - abs(p.x)) / sqrt(1.0 + vSkew.y * vSkew.y), vHalf.y - abs(p.y), (vHalf.z + vSkew.x * p.x - abs(p.z)) / sqrt(1.0 + vSkew.x * vSkew.x));
    if (near.y < near.x && near.y < near.z) return vec3(0.0, sign(p.y), 0.0);
    if (near.x < near.z) {
      // The middle of a hall is open to its sides as high as they are, and those are open to it all the way.
      float joins = floor(vMore.y / 4.0);
      bool open = joins > 2.5 ? p.y < vHalf.y * ${(2 * SIDES - 1).toFixed(3)} : joins > 1.5 ? p.x > 0.0 : joins > 0.5 && p.x < 0.0;
      return open ? vec3(0.0) : normalize(vec3(sign(p.x), 0.0, -vSkew.y));
    }
    float side = sign(p.z);
    return (side < 0.0 && mod(vMore.y, 2.0) > 0.5) || (side > 0.0 && mod(vMore.y, 4.0) > 1.5) ? vec3(0.0, 0.0, side) : vec3(0.0);
  }
  /** Cuts the eye's line at a flat side: what lies beyond it isn't glass. */
  void cut(vec3 n, float off, vec3 from, vec3 own, inout float in_, inout float out_) {
    float into = dot(n, own), t = (off - dot(n, from)) / (abs(into) < 1e-6 ? 1e-6 : into);
    if (into < 0.0) in_ = max(in_, t); else out_ = min(out_, t);
  }
  /** The flat pane of a dome that a place lies in: its middle on the ball, and how far the place is from the pane's own edge, in metres. */
  vec4 facet(vec3 ball, float radius) {
    float rows = max(3.0, floor(radius * 1.5708 / ${FACET.toFixed(2)} + 0.5)), up = asin(clamp(ball.y, 0.0, 1.0)) / 1.5708 * rows, row = min(floor(up), rows - 1.0), mid = (row + 0.5) / rows * 1.5708;
    float many = max(4.0, floor(cos(mid) * radius * 6.2832 / ${FACET.toFixed(2)} + 0.5)), round = (atan(ball.z, ball.x) / 6.2832 + 0.5) * many + 0.5 * mod(row, 2.0), at = floor(round);
    float turn = ((at + 0.5 - 0.5 * mod(row, 2.0)) / many - 0.5) * 6.2832;
    float beside = min(fract(round), 1.0 - fract(round)) * cos(mid) * radius * 6.2832 / many, over = min(up - row, row + 1.0 - up) * radius * 1.5708 / rows;
    return vec4(vec3(cos(turn) * cos(mid), sin(mid), sin(turn) * cos(mid)), min(beside, over));
  }
  void main() {
    // Whoever is a friend sees well inside: their eyes get used to it.
    float dark = vMore.w * eyes;
    vec3 way = normalize(vWorld - cameraPosition), own = toOwn(way), from = toOwn(cameraPosition - vMiddle);
    bool dome = vMore.y > 31.5;
    vec3 reach = vec3(vHalf.x, vHalf.y * 2.0, vHalf.z), foot = vec3(0.0, -vHalf.y, 0.0);
    float in_ = -1e6, out_ = 1e6;
    if (dome) {
      // Half of a ball that stands on the ground.
      vec3 o = (from - foot) / reach, d = own / reach;
      float a = dot(d, d), b = dot(o, d), c = dot(o, o) - 1.0, e = b * b - a * c;
      if (e < 0.0) discard;
      in_ = (-b - sqrt(e)) / a; out_ = (-b + sqrt(e)) / a;
      cut(vec3(0.0, -1.0, 0.0), vHalf.y, from, own, in_, out_);
    } else {
      cut(vec3(0.0, 1.0, 0.0), vHalf.y, from, own, in_, out_); cut(vec3(0.0, -1.0, 0.0), vHalf.y, from, own, in_, out_);
      cut(vec3(1.0, 0.0, -vSkew.y), vHalf.x, from, own, in_, out_); cut(vec3(-1.0, 0.0, -vSkew.y), vHalf.x, from, own, in_, out_);
      if (vSkew.z > 0.0) {
        vec2 o = vec2(from.x, from.z + vHalf.x / vSkew.y);
        float a = dot(own.xz, own.xz), b = dot(o, own.xz), c = dot(o, o) - vSkew.z * vSkew.z, e = b * b - a * c;
        if (e < 0.0) discard;
        in_ = max(in_, (-b - sqrt(e)) / a); out_ = min(out_, (-b + sqrt(e)) / a);
      }
      cut(vec3(-vSkew.x, 0.0, 1.0), vHalf.z, from, own, in_, out_); cut(vec3(-vSkew.x, 0.0, -1.0), vHalf.z, from, own, in_, out_);
    }
    float start = max(in_, 0.0), stop = out_;
    bool within_ = false;
    #ifdef PICTURE
      // How far away what was drawn here is, along this very way.
      vec2 at = gl_FragCoord.xy / screen;
      float seen = farAt(at) / dot(way, -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]));
      within_ = seen < out_;
      stop = min(out_, seen);
    #endif
    if (stop <= start) discard;
    float far = stop - start;
    // Smoke hangs in it, so it isn't the same everywhere.
    vec3 middle = cameraPosition + way * (start + far * 0.5), drift = vec3(time * 0.10, time * -0.05, time * 0.07);
    float smoke = noise(middle * 0.45 + drift) * 0.65 + noise(middle * 1.3 - drift * 1.7) * 0.35;
    float thick = (0.012 + 0.16 * dark * dark) * (0.55 + 0.9 * smoke);
    vec3 left = exp(-far * thick * vec3(1.0, 1.06, 0.86));
    // Light has to come through the glass before it can fall on what stands inside.
    if (within_) left *= mix(1.0, 0.07, dark);
    // For an enemy it is a black cloth before the eyes, that only the nearest things come through.
    left *= exp(-veil * max(0.0, far - 0.6));
    vec3 add = (skyLight * 0.10 + sunLight * 0.012) * vec3(0.55, 0.42, 0.95) * (1.0 - left) * (1.0 - 0.75 * dark);
    // The panes: where the eye looks in, and where it looks out again.
    for (int i = 0; i < 2; i++) {
      float t = i == 0 ? in_ : out_;
      if (t <= 0.0 || t > stop + 1e-3 || (i == 1 && within_)) continue;
      vec3 p = from + own * t, n;
      vec4 flat_ = vec4(0.0);
      if (dome) {
        vec3 ball = (p - foot) / reach;
        // Its floor is the ground.
        if (ball.y < 0.01) continue;
        flat_ = facet(normalize(ball), length(reach.xy) * 0.7071);
        n = normalize(flat_.xyz / reach);
      } else n = sideAt(p);
      if (dot(n, n) < 0.5) continue;
      // Each pane leans a little in its own way, so the sky breaks from one to the next.
      bool beside = abs(n.x) > abs(n.z) && n.y == 0.0;
      vec2 grid = beside ? vec2(p.z + vHalf.z, p.y + vHalf.y) : n.y != 0.0 ? vec2(p.x + vHalf.x, p.z + vHalf.z) : vec2(p.x + vHalf.x, p.y + vHalf.y);
      vec2 cell = beside ? vec2(vHalf.z * 2.0, vHalf.y) : n.y != 0.0 ? vec2(vHalf.x, vHalf.z * 2.0) : vHalf.xy * 2.0;
      vec2 pane = dome ? flat_.xz * 31.0 : floor(grid / cell), inside_ = fract(grid / cell) * cell;
      vec3 roll = vec3(hash(vec3(pane, vMore.x)), hash(vec3(pane + 7.0, vMore.x)), hash(vec3(pane + 13.0, vMore.x))) - 0.5;
      vec3 wave = vec3(noise(p * 1.1 + vMore.x), noise(p * 1.1 + vMore.x + 9.0), noise(p * 1.1 + vMore.x + 17.0)) - 0.5;
      vec3 bent = normalize(n * (i == 0 ? 1.0 : -1.0) + roll * 0.055 + wave * 0.030);
      float facing = clamp(-dot(bent, own), 0.0, 1.0), shine = 0.045 + 0.955 * pow(1.0 - facing, 5.0);
      vec3 back = toWorld(reflect(own, bent));
      float hits = max(0.0, dot(back, sunWay));
      vec3 glass = textureCubeUV(envMap, back, 0.04).rgb * skyPower * shine * 0.9 + sunLight * (pow(hits, 900.0) * 14.0 + pow(hits, 60.0) * 0.10) * (0.2 + shine);
      // Thin dark bars between the panes, with light on their edges.
      float edge = dome ? flat_.w : min(min(inside_.x, cell.x - inside_.x), min(inside_.y, cell.y - inside_.y)), soft = fwidth(edge) + 0.004;
      float bar = 1.0 - smoothstep(0.012, 0.012 + soft, edge), lit = (1.0 - smoothstep(0.0, 0.022 + soft, abs(edge - 0.028))) * (1.0 - bar);
      // From far away a bar is thinner than a dot of the picture, and only darkens it a little.
      float fine = clamp(0.045 / soft, 0.12, 1.0);
      bar *= fine; lit *= fine;
      if (i == 0) {
        left *= mix(0.92, 0.42, dark) * (1.0 - 0.9 * bar);
        add = add * (1.0 - 0.9 * bar) + glass * (1.0 - bar) + (skyLight * 0.30 + sunLight * 0.05) * lit * 0.6 + bar * (skyLight * 0.05 + sunLight * 0.006);
      } else {
        // Seen from inside, the world out there is dimmer, and the glass hardly shines.
        left *= mix(0.92, 0.42, dark) * (1.0 - 0.92 * bar);
        // Out there even the sun on the sea is hidden from an enemy.
        left *= exp(-veil * 7.0);
        add += glass * 0.12 * (1.0 - dark) * left + lit * skyLight * 0.05 * left;
      }
      // A new pane still glows.
      add += vec3(0.42, 0.24, 1.0) * vMore.z * (0.10 + 1.6 * lit + 0.8 * bar) * (i == 0 ? 1.0 : 0.5);
    }
    float gone = 1.0 - dot(left, vec3(0.30, 0.55, 0.15));
    gl_FragColor = vec4(add, gone);
    #ifndef PICTURE
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    #endif
  }`;

/** Fields of dark glass, pane by pane, drawn in one go. They follow the ground. */
export class DarkGlass extends THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> {
  private place = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private size = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private more = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private skew = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 3), 3).setUsage(THREE.DynamicDrawUsage);

  constructor(private around: Around, private pictured: boolean) {
    const box = new THREE.BoxGeometry(1, 1, 1), geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute("position", box.getAttribute("position"));
    geometry.setIndex(box.index);
    super(geometry, new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, defines: { ...(pictured ? { PICTURE: "" } : {}), ...skyDefines(null) }, uniforms: { ...around, envMap: around.sky, eyes: { value: 1 }, veil: { value: 0 } },
      // What it lets through stays, and what it adds comes on top. Seen from inside too, so the eye may stand in it.
      side: THREE.BackSide, transparent: true, depthWrite: false, depthTest: !pictured,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    }));
    geometry.setAttribute("place", this.place);
    geometry.setAttribute("size", this.size);
    geometry.setAttribute("more", this.more);
    geometry.setAttribute("skew", this.skew);
    geometry.instanceCount = 0;
    this.frustumCulled = false;
    this.visible = false;
    // Smoke, sparks and frost are drawn after it.
    this.renderOrder = -8;
  }

  /** Shows these fields and no others. `height` is the ground at a place, `eye` where they are seen from, and `delta` how long eyes have had to get used to it. */
  show(fields: readonly Standing[], height: (x: number, z: number) => number, eye: THREE.Vector3, delta: number, whose: "friend" | "enemy" = "friend") {
    const sky = skyDefines(this.around.sky.value), { defines } = this.material;
    if (defines.CUBEUV_MAX_MIP !== sky.CUBEUV_MAX_MIP) { Object.assign(defines, sky); this.material.needsUpdate = true; }
    let k = 0, inside = false;
    for (const field of fields) {
      const { shape, x, z, come, fallen } = field, { outline = "line" } = shape, ground = height(eye.x, eye.z);
      if (edge(field, eye.x, eye.z) < 0 && eye.y < ground + shape.high * (outline === "dome" ? Math.sqrt(Math.max(0, 1 - (Math.hypot(eye.x - x, eye.z - z) / (shape.long / 2)) ** 2)) : 1)) inside = true;
      if (outline === "dome") {
        // It grows out of the ground as a whole, and sinks back into it.
        const s = come - 1, up = (1 + 2.2 * s ** 3 + 1.2 * s * s) * (1 - fallen * fallen), wide = shape.long * (0.72 + 0.28 * Math.min(1, come * 1.6));
        if (up < 0.02 || k >= MOST) continue;
        this.place.setXYZW(k, x, height(x, z) - 0.05, z, Math.atan2(field.ahead.x, field.ahead.z));
        this.size.setXYZW(k, wide, shape.high * up, wide, shape.darkness);
        this.more.setXYZW(k, 1, DOME, (1 - come) * 0.9 + fallen * 0.5, 0);
        this.skew.setXYZ(k++, 0, 0, 0);
        continue;
      }
      const form = outline === "line" || outline === "wall" ? shape.form : undefined, steps = stepsOf(field), most = Math.floor(MOST / blocksAt(form, 0, 0).length), count = steps.length;
      for (const [i, step] of steps.slice(-most).entries()) {
        const { x: mx, z: mz, way, wide: across, long: each, first, last } = step, comes = outline === "path" ? 0 : turnOf(field, mx, mz);
        // It rises when its turn comes, a little too far, and settles. When it falls it sinks, the far end last.
        const risen = Math.min(1, Math.max(0, (come * 1.1 - comes) / 0.1)), s = risen - 1, up = 1 + 2.2 * s ** 3 + 1.2 * s * s;
        const sinks = Math.min(1, Math.max(0, fallen * 1.7 - 0.7 * i / count)), stands = up * (1 - sinks * sinks);
        if (stands < 0.02) continue;
        let low = Infinity, high = -Infinity;
        for (const along of [-0.5, 0, 0.5]) for (const side of [-0.5, 0, 0.5]) {
          const here = height(mx + way.x * along * each - way.z * side * across, mz + way.z * along * each + way.x * side * across);
          low = Math.min(low, here); high = Math.max(high, here);
        }
        // Panes differ a little in height, like stones that were set by hand.
        const roll = Math.sin(i * 12.9898 + 4.1) * 43758.5453, uneven = (roll - Math.floor(roll) - 0.5) * Math.min(0.5, shape.high * 0.08), next = come < 1 && comes + 1.5 / count > come, ends = (first ? 1 : 0) + (last || next ? 2 : 0);
        const fresh = (1 - risen) * 0.9 + (next ? 0.35 : 0) + sinks * 0.5;
        for (const block of blocksAt(form, i, count === 1 ? 1 : i / (count - 1))) {
          if (k >= MOST) break;
          const side = block.across * across, along = block.along * each, bx = mx - way.z * side + way.x * along, bz = mz + way.x * side + way.z * along;
          const tall = (high - low + (shape.high + uneven) * block.high) * stands + 0.1, wide = block.wide * across, long = block.long * each;
          this.place.setXYZW(k, bx, low - 0.1, bz, Math.atan2(way.x, way.z) + block.turn);
          this.size.setXYZW(k, wide, tall, long, shape.darkness * block.dark);
          this.more.setXYZW(k, i + 1, block.joins % 4 === CLOSED ? block.joins : block.joins + ends, block.joins === HAZE ? 0 : fresh, 0);
          // The far end of a cone is round.
          this.skew.setXYZ(k++, step.ends, step.sides, outline === "cone" && last ? shape.long : 0);
        }
        if (k >= MOST) break;
      }
    }
    this.place.needsUpdate = this.size.needsUpdate = this.more.needsUpdate = this.skew.needsUpdate = true;
    this.geometry.instanceCount = k;
    this.visible = k > 0;
    const { eyes, veil } = this.material.uniforms, wide = inside && whose === "friend" ? FRIENDS : 1;
    eyes.value += (wide - eyes.value) * (1 - Math.exp(-delta * 4));
    veil.value = inside && whose === "enemy" ? 0.15 + 1.5 * Math.max(...fields.map(({ shape }) => shape.darkness)) : 0;
    if (!this.pictured) {
      // Without a picture to look at, the world hides it as it hides anything. From inside, its far side is what counts.
      this.material.side = inside ? THREE.BackSide : THREE.FrontSide;
      this.material.depthTest = !inside;
    }
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}
