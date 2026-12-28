import * as THREE from "three";
import { dyed, PLAIN, type Dye } from "./dye";
import { AROUND, type Around } from "./light";

/** Points that are kept of each way, and seconds until one has faded. */
const POINTS = 18, LASTS = 0.34;

interface Way { points: { at: THREE.Vector3; age: number }[]; wide: number; lasts: number; colour: THREE.Color; seed: number; over: boolean }

const VERTEX = `
  attribute vec4 look;
  attribute vec4 tint;
  varying vec4 vLook, vTint;
  varying vec3 vAt;
  varying float vAway;
  void main() {
    vLook = look; vTint = tint; vAt = position;
    vec4 at = viewMatrix * vec4(position, 1.0);
    vAway = -at.z;
    gl_Position = projectionMatrix * at;
  }`;
const FRAGMENT = `
  ${AROUND}
  varying vec4 vLook, vTint;
  varying vec3 vAt;
  varying float vAway;
  void main() {
    float beside = abs(vLook.x), old = vLook.y;
    // A bright thread in the middle, and cold air that tears apart around it.
    float wisps = noise(vec3(vAt * 5.0) + vLook.z * 17.0 - vec3(0.0, time * 1.5, 0.0)) * 0.6 + noise(vAt * 13.0 + vLook.z * 5.0) * 0.4;
    float air = pow(1.0 - beside, 1.4) * smoothstep(old * 0.8, old * 0.8 + 0.45, wisps) * (1.0 - old);
    float thread = exp(-beside * beside * 90.0) * pow(1.0 - old, 3.0);
    float thick = air * 0.40 * vLook.w;
    #ifdef PICTURE
      float gap = clamp((farAt(gl_FragCoord.xy / screen) - vAway) / 0.15, 0.0, 1.0);
      thick *= gap; thread *= gap;
    #endif
    vec3 colour = vTint.rgb * (skyLight * 0.7 + sunLight * 0.22) * thick * 1.5 + vTint.rgb * thread * vTint.a * vLook.w + vTint.rgb * air * vTint.a * 0.10 * vLook.w;
    #ifdef PICTURE
      gl_FragColor = vec4(colour, thick);
    #else
      float part = clamp(max(thick, max(colour.r, max(colour.g, colour.b))), 0.001, 1.0);
      gl_FragColor = vec4(colour / part, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      gl_FragColor = vec4(gl_FragColor.rgb * part, thick);
    #endif
  }`;

const along = new THREE.Vector3(), side = new THREE.Vector3(), corner = new THREE.Vector3();

/** What something fast leaves in the air: a ribbon that always faces the viewer. */
export class Trails extends THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  private ways = new Map<object, Way>();
  /** What the spell that flies now is dyed in, and how much it leaves in the air. */
  dye: Dye = PLAIN;
  share = 1;

  constructor(private most: number, around: Around, pictured: boolean) {
    const geometry = new THREE.BufferGeometry(), corners = most * POINTS * 2, index: number[] = [];
    for (let k = 0; k < most; k++) for (let i = 0; i + 1 < POINTS; i++) { const a = (k * POINTS + i) * 2; index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    for (const [name, size] of [["position", 3], ["look", 4], ["tint", 4]] as const) geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(corners * size), size).setUsage(THREE.DynamicDrawUsage));
    geometry.setIndex(index);
    super(geometry, new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { ...around }, defines: pictured ? { PICTURE: "" } : {}, side: THREE.DoubleSide,
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }));
    this.frustumCulled = false;
    this.renderOrder = 8;
  }

  /** `who` went to a place. */
  follow(who: object, at: THREE.Vector3, wide: number, colour: THREE.Color) {
    let way = this.ways.get(who);
    if (!way) {
      if (this.ways.size >= this.most || this.share <= 0) return;
      this.ways.set(who, way = { points: [], wide: wide * (0.4 + 0.6 * this.share), lasts: LASTS * this.share, colour: dyed(colour, this.dye), seed: Math.random(), over: false });
    }
    const last = way.points[0];
    // Close steps make one point, so a slow start doesn't use them all up.
    if (last && way.points[1] && last.at.distanceTo(way.points[1].at) < 0.35) { last.at.copy(at); last.age = 0; return; }
    way.points.unshift({ at: at.clone(), age: 0 });
    if (way.points.length > POINTS) way.points.pop();
  }

  end(who: object) { const way = this.ways.get(who); if (way) way.over = true; }

  update(delta: number, eye: THREE.Vector3) {
    const { position, look, tint } = this.geometry.attributes;
    let n = 0;
    for (const [who, way] of this.ways) {
      for (const point of way.points) point.age += delta;
      while (way.points.length && way.points[way.points.length - 1].age > way.lasts) way.points.pop();
      if (way.over && way.points.length < 2) { this.ways.delete(who); continue; }
      const { points } = way;
      for (let i = 0; i < POINTS; i++) {
        const point = points[Math.min(i, points.length - 1)], a = points[Math.max(0, Math.min(i, points.length - 1) - 1)], b = points[Math.min(points.length - 1, i + 1)];
        if (!point) { for (let k = 0; k < 2; k++) position.setXYZ(n * POINTS * 2 + i * 2 + k, 0, -1000, 0); continue; }
        along.copy(a.at).sub(b.at);
        side.copy(eye).sub(point.at).cross(along).normalize();
        const old = Math.min(1, point.age / way.lasts), wide = way.wide * (0.35 + old * 1.3);
        for (let k = 0; k < 2; k++) {
          const at = n * POINTS * 2 + i * 2 + k, sign = k ? 1 : -1;
          corner.copy(point.at).addScaledVector(side, sign * wide);
          position.setXYZ(at, corner.x, corner.y, corner.z);
          look.setXYZW(at, sign, i >= points.length ? 1 : old, way.seed, Math.min(1, i / 1.5 + 0.2));
          tint.setXYZW(at, way.colour.r, way.colour.g, way.colour.b, 2.2);
        }
      }
      n++;
    }
    for (const attribute of [position, look, tint]) attribute.needsUpdate = true;
    this.geometry.setDrawRange(0, n * (POINTS - 1) * 6);
    this.visible = n > 0;
  }

  get busy() { return this.ways.size > 0; }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}
