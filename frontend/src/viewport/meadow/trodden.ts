import * as THREE from "three";

/** Somebody or something that stands or moves on the ground, and how wide it presses, in metres from its middle. */
export interface Tread { key: unknown; x: number; y: number; z: number; wide: number }

/** Metres around the viewer that the ground remembers, and how many points that is each way. */
const ACROSS = 48, SIDE = 384, CELL = ACROSS / SIDE;
/** How many at once, seconds between two looks, and seconds until pressed grass stands up again. */
const MOST = 24, BEAT = 1 / 20, STANDS_UP = 60;

/** What plants ask: `troddenAt(place)` is which way they were pushed, how flat they lie, and how lately somebody brushed past. */
export const TRODDEN_GLSL = /* glsl */ `
  uniform sampler2D trodden;
  uniform vec3 troddenMap;
  vec4 troddenAt(vec2 at) {
    vec2 uv = (at - troddenMap.xy) * troddenMap.z;
    if (troddenMap.z <= 0.0 || min(uv.x, uv.y) < 0.01 || max(uv.x, uv.y) > 0.99) return vec4(0.0);
    return textureLod(trodden, uv, 0.0);
  }
`;

const FRAGMENT = /* glsl */ `
  precision highp float;
  layout(location = 0) out vec4 now;
  uniform sampler2D before;
  uniform ivec2 shift;
  uniform vec2 corner, fades;
  uniform vec4 ways[${MOST}];
  uniform float wides[${MOST}];
  uniform int count;
  void main() {
    ivec2 spot = ivec2(gl_FragCoord.xy), from = spot + shift;
    now = min(from.x, from.y) < 0 || max(from.x, from.y) >= ${SIDE} ? vec4(0.0) : texelFetch(before, from, 0);
    now.z = max(0.0, now.z - fades.x);
    now.w *= fades.y;
    vec2 at = corner + gl_FragCoord.xy * ${CELL};
    for (int i = 0; i < count; i++) {
      // From where it was a moment ago to where it is now, so that nothing that runs leaves gaps.
      vec2 a = ways[i].xy, along = ways[i].zw - a;
      float long2 = dot(along, along);
      vec2 off = at - a - along * clamp(dot(at - a, along) / max(long2, 0.00001), 0.0, 1.0);
      float gap = length(off), press = 1.0 - smoothstep(wides[i] * 0.55, wides[i], gap);
      if (press <= 0.0) continue;
      // Plants fall the way it goes, and aside at its edges.
      vec2 way = off / max(gap, 0.02) * smoothstep(0.0, wides[i], gap) + along / max(sqrt(long2), 0.00001) * step(0.0001, long2) * 0.8;
      now.xy = mix(now.xy, way / max(1.0, length(way)), press);
      now.z = max(now.z, press);
      now.w = max(now.w, press);
    }
  }
`;

/**
 * Remembers where the grass was trodden down: a picture of the ground around the viewer, drawn on the graphics card, in
 * which every step stays for about a minute. Grass, flowers and ferns read it where they stand, and bushes read how lately.
 */
export class Trodden {
  /** For every material that reads it. */
  readonly uniforms: { trodden: THREE.IUniform<THREE.Texture | null>; troddenMap: THREE.IUniform<THREE.Vector3> } = { trodden: { value: null }, troddenMap: { value: new THREE.Vector3() } };
  private targets: THREE.WebGLRenderTarget[] = [];
  private scene = new THREE.Scene();
  private camera = new THREE.Camera();
  private material: THREE.ShaderMaterial | null = null;
  /** The cell of the world at the picture's corner. */
  private corner = { x: NaN, z: NaN };
  private last = new Map<unknown, { x: number; z: number }>();
  private waited = 0;
  /** Seconds since anybody pressed anything. */
  private idle = Infinity;

  /** `on` is false where the picture quality leaves it out: then plants stand up at once. */
  constructor(private on: boolean) {}

  /** What each does to the ground since the last look: from where, to where. Those in the air and those far away do nothing. */
  steps(treads: Iterable<Tread>, eye: { x: number; z: number }, ground: (x: number, z: number) => number): { ax: number; az: number; x: number; z: number; wide: number }[] {
    const seen = new Map<unknown, { x: number; z: number }>(), found: { ax: number; az: number; x: number; z: number; wide: number; away: number }[] = [];
    for (const { key, x, y, z, wide } of treads) {
      const away = Math.hypot(x - eye.x, z - eye.z);
      if (away > ACROSS / 2 || Math.abs(y - ground(x, z)) > 0.6) continue;
      const before = this.last.get(key);
      seen.set(key, { x, z });
      // Whoever was put somewhere else didn't walk there.
      const near = before && Math.hypot(before.x - x, before.z - z) < 3 ? before : { x, z };
      found.push({ ax: near.x, az: near.z, x, z, wide, away });
    }
    this.last = seen;
    return found.sort((a, b) => a.away - b.away).slice(0, MOST);
  }

  /** `eye` is whoever looks, or plays. */
  update(renderer: THREE.WebGLRenderer, delta: number, treads: Iterable<Tread>, eye: { x: number; z: number }, ground: (x: number, z: number) => number) {
    if (!this.on) return;
    this.waited += delta;
    if (this.waited < BEAT) return;
    const passed = Math.min(this.waited, 1);
    this.waited = 0;
    const steps = this.steps(treads, eye, ground);
    this.idle = steps.length ? 0 : this.idle + passed;
    if (this.idle > STANDS_UP) { this.uniforms.troddenMap.value.z = 0; this.corner.x = NaN; return; }
    this.draw(renderer, steps, passed, eye);
  }

  private draw(renderer: THREE.WebGLRenderer, steps: ReturnType<Trodden["steps"]>, passed: number, eye: { x: number; z: number }) {
    const material = this.material ??= this.begin(), { uniforms } = material, [from, to] = this.targets, first = Number.isNaN(this.corner.x);
    const home = { x: Math.round(eye.x / CELL) - SIDE / 2, z: Math.round(eye.z / CELL) - SIDE / 2 };
    // The picture follows in steps of some metres. In between its points stay where they are in the world.
    const walked = first || Math.max(Math.abs(home.x - this.corner.x), Math.abs(home.z - this.corner.z)) * CELL > 5, next = walked ? home : this.corner;
    (uniforms.shift.value as THREE.Vector2).set(first ? SIDE * 2 : next.x - this.corner.x, first ? 0 : next.z - this.corner.z);
    this.corner = next;
    (uniforms.corner.value as THREE.Vector2).set(next.x * CELL, next.z * CELL);
    (uniforms.fades.value as THREE.Vector2).set(passed / STANDS_UP, Math.exp(-passed * 2.4));
    steps.forEach(({ ax, az, x, z, wide }, i) => { (uniforms.ways.value as THREE.Vector4[])[i].set(ax, az, x, z); (uniforms.wides.value as Float32Array)[i] = wide; });
    uniforms.count.value = steps.length;
    uniforms.before.value = from.texture;
    const before = renderer.getRenderTarget(), clears = renderer.autoClear;
    renderer.setRenderTarget(to);
    renderer.autoClear = false;
    renderer.render(this.scene, this.camera);
    renderer.autoClear = clears;
    renderer.setRenderTarget(before);
    this.targets.reverse();
    this.uniforms.trodden.value = to.texture;
    this.uniforms.troddenMap.value.set(next.x * CELL, next.z * CELL, 1 / ACROSS);
  }

  private begin(): THREE.ShaderMaterial {
    this.targets = [0, 1].map(() => new THREE.WebGLRenderTarget(SIDE, SIDE, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false }));
    const material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, vertexShader: "void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }", fragmentShader: FRAGMENT,
      uniforms: {
        before: { value: null }, shift: { value: new THREE.Vector2() }, corner: { value: new THREE.Vector2() }, fades: { value: new THREE.Vector2() },
        ways: { value: Array.from({ length: MOST }, () => new THREE.Vector4()) }, wides: { value: new Float32Array(MOST) }, count: { value: 0 },
      },
    });
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    sheet.frustumCulled = false;
    this.scene.add(sheet);
    return material;
  }

  /** Another world, or Play is over: all of it stands again. */
  clear() {
    this.idle = Infinity;
    this.corner.x = NaN;
    this.last.clear();
    this.uniforms.troddenMap.value.z = 0;
  }

  dispose() {
    for (const target of this.targets) target.dispose();
    this.targets = [];
    this.material?.dispose();
    this.material = null;
    this.scene.clear();
  }
}
