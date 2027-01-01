import * as THREE from "three";
import type { FieldShape } from "../../engine/fields";
import { AROUND, skyDefines, type Around } from "./light";

/** A field of dark glass as it is drawn: how much of it is there, and how far its panes have fallen. */
export interface Standing {
  shape: FieldShape;
  x: number;
  z: number;
  ahead: { x: number; z: number };
  /** Metres that are there. */
  reached: number;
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
const CLOSED = 3, LEFT = 4, RIGHT = 8, HAZE = 16;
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
/** How much of the darkness is left for a friend who stands in it. */
const FRIENDS = 0.34;

const VERTEX = `
  attribute vec4 place, size, more;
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
    vec3 own = position * size.xyz;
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
  flat varying vec4 vMore;
  varying vec3 vWorld;
  #include <common>
  #include <cube_uv_reflection_fragment>
  vec3 toOwn(vec3 v) { return vec3(v.x * vAhead.y - v.z * vAhead.x, v.y, v.x * vAhead.x + v.z * vAhead.y); }
  vec3 toWorld(vec3 v) { return vec3(v.x * vAhead.y + v.z * vAhead.x, v.y, -v.x * vAhead.x + v.z * vAhead.y); }
  /** The outer side a place lies on, or none for the side that joins the next pane. */
  vec3 sideAt(vec3 p) {
    if (vMore.y > 15.5) return vec3(0.0);
    vec3 near = vHalf - abs(p);
    if (near.y < near.x && near.y < near.z) return vec3(0.0, sign(p.y), 0.0);
    if (near.x < near.z) {
      // The middle of a hall is open to its sides as high as they are, and those are open to it all the way.
      float joins = floor(vMore.y / 4.0);
      bool open = joins > 2.5 ? p.y < vHalf.y * ${(2 * SIDES - 1).toFixed(3)} : joins > 1.5 ? p.x > 0.0 : joins > 0.5 && p.x < 0.0;
      return open ? vec3(0.0) : vec3(sign(p.x), 0.0, 0.0);
    }
    float side = sign(p.z);
    return (side < 0.0 && mod(vMore.y, 2.0) > 0.5) || (side > 0.0 && mod(vMore.y, 4.0) > 1.5) ? vec3(0.0, 0.0, side) : vec3(0.0);
  }
  void main() {
    // Whoever is a friend sees well inside: their eyes get used to it.
    float dark = vMore.w * eyes;
    vec3 way = normalize(vWorld - cameraPosition), own = toOwn(way), from = toOwn(cameraPosition - vMiddle);
    vec3 inv = 1.0 / (own + vec3(equal(own, vec3(0.0))) * 1e-6), a = (-vHalf - from) * inv, b = (vHalf - from) * inv, low = min(a, b), high = max(a, b);
    float in_ = max(max(low.x, low.y), low.z), out_ = min(min(high.x, high.y), high.z), start = max(in_, 0.0), stop = out_;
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
      vec3 p = from + own * t, n = sideAt(p);
      if (dot(n, n) < 0.5) continue;
      // Each pane leans a little in its own way, so the sky breaks from one to the next.
      vec2 grid = n.x != 0.0 ? vec2(p.z + vHalf.z, p.y + vHalf.y) : n.y != 0.0 ? vec2(p.x + vHalf.x, p.z + vHalf.z) : vec2(p.x + vHalf.x, p.y + vHalf.y);
      vec2 cell = n.x != 0.0 ? vec2(vHalf.z * 2.0, vHalf.y) : n.y != 0.0 ? vec2(vHalf.x, vHalf.z * 2.0) : vHalf.xy * 2.0;
      vec2 pane = floor(grid / cell), inside_ = fract(grid / cell) * cell;
      vec3 roll = vec3(hash(vec3(pane, vMore.x)), hash(vec3(pane + 7.0, vMore.x)), hash(vec3(pane + 13.0, vMore.x))) - 0.5;
      vec3 wave = vec3(noise(p * 1.1 + vMore.x), noise(p * 1.1 + vMore.x + 9.0), noise(p * 1.1 + vMore.x + 17.0)) - 0.5;
      vec3 bent = normalize(n * (i == 0 ? 1.0 : -1.0) + roll * 0.055 + wave * 0.030);
      float facing = clamp(-dot(bent, own), 0.0, 1.0), shine = 0.045 + 0.955 * pow(1.0 - facing, 5.0);
      vec3 back = toWorld(reflect(own, bent));
      float hits = max(0.0, dot(back, sunWay));
      vec3 glass = textureCubeUV(envMap, back, 0.04).rgb * skyPower * shine * 0.9 + sunLight * (pow(hits, 900.0) * 14.0 + pow(hits, 60.0) * 0.10) * (0.2 + shine);
      // Thin dark bars between the panes, with light on their edges.
      float edge = min(min(inside_.x, cell.x - inside_.x), min(inside_.y, cell.y - inside_.y)), soft = fwidth(edge) + 0.004;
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
    for (const { shape, x, z, ahead, reached, fallen } of fields) {
      const most = Math.floor(MOST / blocksAt(shape.form, 0, 0).length), count = Math.max(1, Math.min(most, Math.round(shape.long / Math.max(PANE, shape.long / 90)))), each = shape.long / count, turn = Math.atan2(ahead.x, ahead.z);
      for (let i = 0; i < count; i++) {
        const middle = (i + 0.5) * each, mx = x + ahead.x * middle, mz = z + ahead.z * middle;
        // It rises when the line gets there, a little too far, and settles. When it falls it sinks, the far end last.
        const risen = Math.min(1, Math.max(0, (reached - i * each) / Math.max(each * 2.4, shape.long * 0.10))), s = risen - 1, up = 1 + 2.2 * s ** 3 + 1.2 * s * s;
        const sinks = Math.min(1, Math.max(0, fallen * 1.7 - 0.7 * i / count)), stands = up * (1 - sinks * sinks);
        if (stands < 0.02) continue;
        let low = Infinity, high = -Infinity;
        for (const along of [-0.5, 0, 0.5]) for (const across of [-0.5, 0, 0.5]) {
          const ground = height(mx + ahead.x * along * each - ahead.z * across * shape.wide, mz + ahead.z * along * each + ahead.x * across * shape.wide);
          low = Math.min(low, ground); high = Math.max(high, ground);
        }
        // Panes differ a little in height, like stones that were set by hand.
        const roll = Math.sin(i * 12.9898 + 4.1) * 43758.5453, uneven = (roll - Math.floor(roll) - 0.5) * Math.min(0.5, shape.high * 0.08), ends = (i === 0 ? 1 : 0) + (i === count - 1 || reached < (i + 1) * each ? 2 : 0);
        const fresh = (1 - risen) * 0.9 + 0.35 * Math.max(0, 1 - Math.abs(reached - (i + 1) * each) / (shape.long * 0.12 + 1)) * (reached < shape.long - 0.01 ? 1 : 0) + sinks * 0.5;
        for (const block of blocksAt(shape.form, i, count === 1 ? 1 : i / (count - 1))) {
          if (k >= MOST) break;
          const side = block.across * shape.wide, along = block.along * each, bx = mx - ahead.z * side + ahead.x * along, bz = mz + ahead.x * side + ahead.z * along;
          const tall = (high - low + (shape.high + uneven) * block.high) * stands + 0.1, wide = block.wide * shape.wide, long = block.long * each;
          this.place.setXYZW(k, bx, low - 0.1, bz, turn + block.turn);
          this.size.setXYZW(k, wide, tall, long, shape.darkness * block.dark);
          this.more.setXYZW(k, i + 1, block.joins % 4 === CLOSED ? block.joins : block.joins + ends, block.joins === HAZE ? 0 : fresh, 0);
          const ex = eye.x - bx, ez = eye.z - bz;
          if (Math.abs(ex * ahead.x + ez * ahead.z) < long / 2 && Math.abs(-ex * ahead.z + ez * ahead.x) < wide / 2 && eye.y < low + tall) inside = true;
          k++;
        }
        if (k >= MOST) break;
      }
    }
    this.place.needsUpdate = this.size.needsUpdate = this.more.needsUpdate = true;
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
