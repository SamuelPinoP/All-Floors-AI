import * as THREE from "three";
import { DYED, PLAIN, type Dye } from "./dye";
import { AROUND, type Around } from "./light";

/** One line of lightning: its points, how wide it is, and when in the life of its strike it ends. */
export interface Arc { points: THREE.Vector3[]; wide: number; /** How bright, where 1 is the main stroke. */ power: number; /** 0 flashes again and again, 1 crackles once. */ quick: number; /** How far along the strike it starts, from 0 to 1. */ from: number; to: number }

const VERTEX = `
  attribute vec3 along, dye;
  varying vec3 vDye;
  attribute vec4 look, when;
  uniform float time;
  varying vec4 vLook;
  varying float vAway, vBright, vWarmth;
  void main() {
    vLook = look;
    vDye = dye;
    float age = time - when.x, quick = when.z, bright;
    // It feels its way down first, then the stroke runs up the same way several times.
    if (quick > 0.5) bright = age < 0.0 ? 0.0 : (0.55 + 0.45 * sin(age * 190.0 + look.w * 40.0)) * exp(-age * 15.0);
    else {
      bright = age < 0.0 ? 0.0 : exp(-age * 17.0) + 0.75 * step(0.085, age) * exp(-(age - 0.085) * 20.0) + 0.6 * step(0.17, age) * exp(-(age - 0.17) * 10.0);
      if (look.y > age / 0.022) bright = 0.0;
    }
    vBright = bright * when.y;
    vWarmth = clamp(age * 2.2, 0.0, 1.0);
    vec4 at = viewMatrix * vec4(position, 1.0);
    vec3 run = mat3(viewMatrix) * along, side = normalize(cross(run, at.xyz));
    // Far away it is still a line and not dust.
    float wide = max(look.z, 0.0011 * -at.z) * 9.0;
    at.xyz += side * look.x * wide * (bright > 0.004 ? 1.0 : 0.0);
    vAway = -at.z;
    gl_Position = projectionMatrix * at;
  }`;
const FRAGMENT = `
  ${AROUND}
  ${DYED}
  varying vec3 vDye;
  varying vec4 vLook;
  varying float vAway, vBright, vWarmth;
  void main() {
    if (vBright < 0.004) discard;
    float beside = abs(vLook.x), body = exp(-beside * beside * 170.0), halo = pow(1.0 - beside, 2.6);
    vec3 colour = mix(vec3(9.0, 10.5, 15.0), vec3(5.0, 3.6, 7.5), vWarmth) * body + vec3(0.42, 0.52, 1.75) * halo * 0.62;
    colour = dyed(colour, vDye) * vBright;
    #ifdef PICTURE
      colour *= smoothstep(-0.25, 0.05, farAt(gl_FragCoord.xy / screen) - vAway);
      gl_FragColor = vec4(colour, 0.0);
    #else
      float part = clamp(max(colour.r, max(colour.g, colour.b)), 0.001, 1.0);
      gl_FragColor = vec4(colour / part, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      gl_FragColor = vec4(gl_FragColor.rgb * part, 0.0);
    #endif
  }`;

/** Seconds until nothing of a strike is left. */
const LASTS = 0.62;

/** Every line of lightning there is, in one mesh. A line is written down once, and the shader lets it flash. */
export class Arcs extends THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  private next = 0;
  private until = -1;

  constructor(private most: number, private around: Around, pictured: boolean) {
    const geometry = new THREE.BufferGeometry(), index = new Uint32Array(most * 6);
    for (const [name, size] of [["position", 3], ["along", 3], ["dye", 3], ["look", 4], ["when", 4]] as const) geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(most * 4 * size), size).setUsage(THREE.DynamicDrawUsage));
    for (let i = 0; i < most; i++) index.set([0, 1, 2, 1, 3, 2].map((k) => i * 4 + k), i * 6);
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    super(geometry, new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { ...around }, defines: pictured ? { PICTURE: "" } : {}, side: THREE.DoubleSide,
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }));
    this.geometry.attributes.when.array.fill(-1000);
    this.frustumCulled = this.visible = false;
    this.renderOrder = 12;
  }

  /** Lines that strike together, `later` seconds from now. */
  strike(arcs: readonly Arc[], later = 0, colour: Dye = PLAIN) {
    const { position, along, dye, look, when } = this.geometry.attributes, start = this.around.time.value + later, run = new THREE.Vector3();
    for (const { points, wide, power, quick, from, to } of arcs) {
      const seed = Math.random(), last = points.length - 1;
      const way = points.map((_, i) => run.copy(points[Math.min(last, i + 1)]).sub(points[Math.max(0, i - 1)]).normalize().clone());
      for (let i = 0; i < last; i++) {
        const slot = this.next;
        this.next = (this.next + 1) % this.most;
        for (let k = 0; k < 4; k++) {
          const at = slot * 4 + k, end = i + (k >> 1), share = end / last;
          position.setXYZ(at, points[end].x, points[end].y, points[end].z);
          along.setXYZ(at, way[end].x, way[end].y, way[end].z);
          dye.setXYZ(at, colour.turn, colour.full, colour.bright);
          // Branches get thinner towards their ends.
          look.setXYZW(at, k & 1 ? 1 : -1, from + (to - from) * share, wide * (1 - 0.75 * share * (power < 1 ? 1 : 0)), seed);
          when.setXYZW(at, start, power * (power < 1 ? 1 - 0.7 * share : 1), quick, 0);
        }
      }
    }
    for (const attribute of [position, along, dye, look, when]) attribute.needsUpdate = true;
    this.until = Math.max(this.until, start + LASTS);
  }

  get busy() { return this.around.time.value < this.until; }

  update() { this.visible = this.busy; }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}

/** A crooked line between two places, bent less and less the finer it gets. `rough` is how far it strays, next to its length. */
export function crooked(from: THREE.Vector3, to: THREE.Vector3, rough: number, times: number, roll: () => number = Math.random): THREE.Vector3[] {
  let points = [from.clone(), to.clone()];
  const way = to.clone().sub(from), long = way.length(), one = new THREE.Vector3(way.y, way.z, way.x).cross(way).normalize(), two = way.clone().cross(one).normalize();
  let stray = long * rough;
  for (let n = 0; n < times; n++) {
    const finer = [points[0]];
    for (let i = 1; i < points.length; i++) finer.push(points[i - 1].clone().lerp(points[i], 0.5 + (roll() - 0.5) * 0.24).addScaledVector(one, (roll() - 0.5) * stray).addScaledVector(two, (roll() - 0.5) * stray), points[i]);
    points = finer;
    stray *= 0.54;
  }
  return points;
}

/** A strike with its branches, from the first place to the second. */
export function fork(from: THREE.Vector3, to: THREE.Vector3, wide: number, branches: number, times = 6, roll: () => number = Math.random): Arc[] {
  const main = crooked(from, to, 0.16, times, roll), way = to.clone().sub(from), long = way.length(), arcs: Arc[] = [{ points: main, wide, power: 1, quick: 0, from: 0, to: 1 }];
  const branch = (points: THREE.Vector3[], at: number, share: number, reach: number, thick: number, power: number, deep: number) => {
    const start = points[at], out = way.clone().normalize().multiplyScalar(0.75).add(new THREE.Vector3(roll() - 0.5, (roll() - 0.5) * 0.5, roll() - 0.5).normalize().multiplyScalar(0.85)).normalize();
    const line = crooked(start, start.clone().addScaledVector(out, reach), 0.24, deep ? 4 : 3, roll);
    arcs.push({ points: line, wide: thick, power, quick: 0, from: Math.min(0.9, share), to: Math.min(1, share + 0.35) });
    if (deep) for (let k = 0; k < 2; k++) branch(line, Math.floor((0.25 + roll() * 0.55) * line.length), share + 0.15, reach * (0.3 + roll() * 0.3), thick * 0.55, power * 0.6, deep - 1);
  };
  for (let i = 0; i < branches; i++) {
    const share = 0.06 + 0.80 * (i + roll()) / branches, at = Math.min(main.length - 2, Math.floor(share * main.length));
    branch(main, at, share, long * (0.12 + roll() * 0.24) * (1.1 - share * 0.6), wide * 0.5, 0.42 + roll() * 0.25, 1);
  }
  return arcs;
}
