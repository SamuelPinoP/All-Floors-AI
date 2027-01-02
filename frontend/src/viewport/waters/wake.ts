import * as THREE from "three";
import type { SkyState } from "../skyModel";
import type { Happened, Trace } from "./traces";

const RINGS = 26, DROPS = 96;

/** Rings and drops of each moment: how wide the ring gets in metres, how long it is seen in seconds, and how many drops fly how fast. */
const LOOKS: Record<Trace, { wide: number; long: number; foam: number; drops: number; speed: number }> = {
  enter: { wide: 1.3, long: 1.4, foam: 0.5, drops: 7, speed: 1.5 },
  fall: { wide: 3.4, long: 2.4, foam: 1, drops: 46, speed: 4.2 },
  step: { wide: 0.8, long: 1.1, foam: 0.3, drops: 4, speed: 1.3 },
  run: { wide: 1.1, long: 1.0, foam: 0.7, drops: 13, speed: 2.5 },
  wade: { wide: 1.4, long: 1.5, foam: 0.35, drops: 3, speed: 1.0 },
  stroke: { wide: 1.1, long: 1.3, foam: 0.75, drops: 6, speed: 1.5 },
  tread: { wide: 1.5, long: 1.8, foam: 0.12, drops: 0, speed: 0 },
  dive: { wide: 1.6, long: 1.6, foam: 0.8, drops: 8, speed: 1.6 },
  surface: { wide: 1.7, long: 1.6, foam: 0.7, drops: 10, speed: 1.6 },
  leave: { wide: 1.2, long: 1.3, foam: 0.4, drops: 8, speed: 1.1 },
};

const SHADE = `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>`;

/** Rings that run over the water from a body in it, with foam and drops. All of it is one drawing each. */
export class Wake {
  readonly group = new THREE.Group();
  private readonly tone = { value: new THREE.Color(1, 1, 1) };
  private readonly rings: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly drops: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly ringLife = new THREE.InstancedBufferAttribute(new Float32Array(RINGS * 3), 3);
  private readonly dropLife = new THREE.InstancedBufferAttribute(new Float32Array(DROPS), 1);
  private readonly spans = new Float32Array(RINGS).fill(1);
  private readonly wide = new Float32Array(RINGS);
  private readonly flying = Array.from({ length: DROPS }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, level: 0, size: 0, left: 0 }));
  private nextRing = 0;
  private nextDrop = 0;
  private live = 0;

  constructor() {
    const material = (vertexShader: string, fragmentShader: string) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, uniforms: { tone: this.tone }, vertexShader, fragmentShader });
    this.rings = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), material(`
      attribute vec3 life;
      varying vec2 vAt; varying vec3 vLife;
      void main() { vAt = position.xz; vLife = life; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0); }`, `
      uniform vec3 tone;
      varying vec2 vAt; varying vec3 vLife;
      float spots(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        vec4 h = fract(sin(vec4(dot(i, vec2(12.9, 78.2)), dot(i + vec2(1, 0), vec2(12.9, 78.2)), dot(i + vec2(0, 1), vec2(12.9, 78.2)), dot(i + 1.0, vec2(12.9, 78.2)))) * 43758.5);
        return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y); }
      void main() {
        float r = length(vAt), age = vLife.x, front = 0.18 + 0.78 * sqrt(age), gone = 1.0 - age;
        if (r > 1.0 || gone <= 0.0) discard;
        // A crest that is never the same all the way round, and a smaller one behind it.
        float bent = (spots(vAt * 3.0 + vLife.z * 9.0) - 0.5) * 0.10, line = r + bent;
        float crest = smoothstep(0.055, 0.0, abs(line - front)) + 0.55 * smoothstep(0.045, 0.0, abs(line - front * 0.62));
        vec2 p = vAt * 15.0 + vLife.z * 31.0;
        float holes = smoothstep(0.35 + age * 0.45, 0.95, spots(p) * 0.6 + spots(p * 2.3) * 0.45);
        float foam = vLife.y * holes * smoothstep(front, front * 0.35, r) * gone;
        float shown = (crest * 0.26 * gone * smoothstep(1.0, 0.86, r) * smoothstep(0.15, 0.75, spots(vAt * 5.0 + vLife.z * 17.0)) + foam * 0.7) * min(1.0, age * 14.0);
        gl_FragColor = vec4(tone, clamp(shown, 0.0, 0.9));${SHADE}
      }`), RINGS);
    this.drops = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), material(`
      attribute float life;
      varying vec2 vAt; varying float vLife;
      void main() { vAt = uv - 0.5; vLife = life; vec4 mid = viewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0); mid.xy += position.xy * length(instanceMatrix[0].xyz); gl_Position = projectionMatrix * mid; }`, `
      uniform vec3 tone;
      varying vec2 vAt; varying float vLife;
      void main() { float r = length(vAt) * 2.0; if (r > 1.0 || vLife <= 0.0) discard; gl_FragColor = vec4(tone, (1.0 - r * r) * min(1.0, vLife * 5.0) * 0.8);${SHADE} }`), DROPS);
    this.rings.geometry.setAttribute("life", this.ringLife);
    this.drops.geometry.setAttribute("life", this.dropLife);
    for (const mesh of [this.rings, this.drops]) { mesh.frustumCulled = false; mesh.renderOrder = 6; mesh.visible = false; this.group.add(mesh); }
    const none = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < RINGS; i++) { this.rings.setMatrixAt(i, none); this.ringLife.setX(i, 1); }
    for (let i = 0; i < DROPS; i++) this.drops.setMatrixAt(i, none);
  }

  /** Something happened at a spot of the water, whose surface is at `level`. The body moves with `vx` and `vz`. */
  add({ what, strength }: Happened, x: number, level: number, z: number, vx = 0, vz = 0) {
    const { wide, long, foam, drops, speed } = LOOKS[what], i = this.nextRing, size = wide * (0.7 + strength * 0.6);
    this.nextRing = (i + 1) % RINGS;
    this.wide[i] = size;
    this.spans[i] = long * (0.8 + strength * 0.4);
    this.ringLife.setXYZ(i, 0, foam * Math.min(1, 0.4 + strength), Math.random());
    // Over the waves that the water draws, which are flat.
    this.rings.setMatrixAt(i, new THREE.Matrix4().makeScale(size, 1, size).setPosition(x, level + 0.012 + i * 0.0006, z));
    this.rings.instanceMatrix.needsUpdate = true;
    for (let k = Math.round(drops * (0.4 + strength * 0.8)); k > 0; k--) {
      const way = Math.random() * Math.PI * 2, out = Math.random() ** 0.5 * speed * 0.45, up = speed * (0.45 + Math.random() * 0.75) * (0.6 + strength * 0.5), drop = this.flying[this.nextDrop];
      this.nextDrop = (this.nextDrop + 1) % DROPS;
      Object.assign(drop, { x: x + Math.cos(way) * size * 0.12, y: level + 0.03, z: z + Math.sin(way) * size * 0.12, vx: Math.cos(way) * out + vx * 0.5, vy: up, vz: Math.sin(way) * out + vz * 0.5, level, size: 0.018 + Math.random() * 0.035, left: 1.4 });
    }
    this.live = Math.max(this.live, this.spans[i], 1.4);
    this.rings.visible = this.drops.visible = true;
  }

  /** Once a frame. Costs nothing while the water is quiet. */
  update(delta: number, state: SkyState | null) {
    if (!this.rings.visible || delta <= 0) return;
    this.live -= delta;
    if (this.live <= 0) { this.rings.visible = this.drops.visible = false; return; }
    if (state) this.tone.value.setRGB(...(state.haze.map((part) => Math.min(1.3, part * 1.05 + 0.02)) as [number, number, number]));
    for (let i = 0; i < RINGS; i++) this.ringLife.setX(i, Math.min(1, this.ringLife.getX(i) + delta / this.spans[i]));
    this.ringLife.needsUpdate = true;
    const place = new THREE.Matrix4();
    this.flying.forEach((drop, i) => {
      if (drop.left > 0) {
        drop.vy -= 9.8 * delta;
        drop.x += drop.vx * delta; drop.y += drop.vy * delta; drop.z += drop.vz * delta;
        drop.left = drop.y < drop.level ? 0 : drop.left - delta;
      }
      this.dropLife.setX(i, Math.max(0, drop.left));
      this.drops.setMatrixAt(i, place.makeScale(drop.size, drop.size, drop.size).setPosition(drop.x, drop.y, drop.z));
    });
    this.dropLife.needsUpdate = this.drops.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.group.removeFromParent();
    for (const mesh of [this.rings, this.drops]) { mesh.geometry.dispose(); mesh.material.dispose(); mesh.dispose(); }
  }
}
