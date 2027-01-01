import * as THREE from "three";
import { DYED, PLAIN, type Dye } from "./dye";
import { AROUND, type Around } from "./light";

/** One ball of fire: where it is, how far it reaches, where its flames trail to, and how strongly it burns. */
export interface Ball { at: THREE.Vector3; reach: number; back: THREE.Vector3; seed: number; power: number; dye?: Dye }

const VERTEX = `
  attribute vec4 place, back;
  attribute float power;
  attribute vec3 dye;
  flat varying vec3 vDye;
  flat varying vec4 vPlace, vBack;
  flat varying float vPower;
  varying vec3 vAt;
  varying float vAway;
  void main() {
    vPlace = place; vBack = back; vPower = power; vDye = dye;
    // A square that faces the eye, wide enough for the ball and for what trails behind it.
    vec3 middle = place.xyz + back.xyz * 0.5;
    float wide = place.w * 1.75 + length(back.xyz) * 0.5;
    vec4 at = viewMatrix * vec4(middle, 1.0);
    at.xy += position.xy * wide * 2.0;
    vAt = (transpose(mat3(viewMatrix)) * at.xyz) + cameraPosition;
    vAway = -at.z;
    gl_Position = projectionMatrix * at;
  }`;
const FRAGMENT = `
  ${AROUND}
  ${DYED}
  flat varying vec4 vPlace, vBack;
  flat varying vec3 vDye;
  flat varying float vPower;
  varying vec3 vAt;
  varying float vAway;
  float flames(vec3 p) { return noise(p) * 0.52 + noise(p * 2.17 + 3.1) * 0.29 + noise(p * 4.6 + 7.7) * 0.19; }
  void main() {
    float reach = vPlace.w, seed = vBack.w;
    vec3 eye = cameraPosition, way = normalize(vAt - eye), middle = vPlace.xyz + vBack.xyz * 0.5;
    // Only the part of the eye's line that is near the drop: fewer steps would miss its thin end, and it would look like grain.
    float len = length(vBack.xyz), round = reach * 1.65;
    vec3 tail = vBack.xyz / max(len, 0.001), to3 = middle - eye, beside3 = to3 - way * dot(to3, way), slant = tail - way * dot(tail, way);
    float nearest = clamp(-dot(beside3, slant) / max(dot(slant, slant), 1e-4), -0.5 * len, 0.5 * len), beside2 = dot(beside3 + slant * nearest, beside3 + slant * nearest);
    if (beside2 > round * round) discard;
    float half_ = sqrt(round * round - beside2) + 0.5 * len * abs(dot(way, tail)), near = dot(to3, way), from = max(0.05, near - half_), to = near + half_;
    #ifdef PICTURE
      to = min(to, farAt(gl_FragCoord.xy / screen) * length(vAt - eye) / vAway);
    #endif
    if (to <= from) discard;
    // Neighbours start at evenly spread places, which the eye takes for smooth.
    float stride = (to - from) / float(STEPS), t = from + stride * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + seed);
    vec3 shine = vec3(0.0);
    float clear_ = 1.0;
    for (int i = 0; i < STEPS; i++) {
      vec3 p = eye + way * t - vPlace.xyz;
      // Distance to a drop: round in front, and thinner the further back.
      float along = clamp(dot(p, tail) / max(len, 0.001), 0.0, 1.0), here = reach * (1.0 - 0.80 * along);
      float away = length(p - vBack.xyz * along) / here;
      vec3 lick = p / reach * 1.25 - tail * time * 5.5 - vec3(0.0, time * 1.9, 0.0) + seed * 23.0;
      float torn = flames(lick), body = 1.18 - away + (torn - 0.5) * (1.5 + 1.5 * along) - along * 0.28 - smoothstep(0.55, 1.0, along) * 0.75;
      if (body > 0.0) {
        float thick = smoothstep(0.0, 0.42, body), heat = clamp(body * 0.72 + 0.16 + (torn - 0.5) * 0.55 - along * 0.34, 0.05, 0.95);
        float takes = 1.0 - exp(-thick * stride / reach * 3.4);
        shine += clear_ * takes * burning(heat) * 1.15;
        clear_ *= 1.0 - takes * 0.94;
      }
      t += stride;
      if (clear_ < 0.03) break;
    }
    shine = dyed(shine, vDye) * vPower;
    float hides = (1.0 - clear_) * min(1.0, vPower);
    if (hides < 0.003) discard;
    #ifdef PICTURE
      gl_FragColor = vec4(shine, hides * 0.94);
    #else
      float part = clamp(max(hides, max(shine.r, max(shine.g, shine.b))), 0.001, 1.0);
      gl_FragColor = vec4(shine / part, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      gl_FragColor = vec4(gl_FragColor.rgb * part, hides * 0.94);
    #endif
  }`;

/** Balls of fire with depth to them: the eye's line goes through the flames in steps. */
export class Flames extends THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> {
  private place: THREE.InstancedBufferAttribute;
  private back: THREE.InstancedBufferAttribute;
  private power: THREE.InstancedBufferAttribute;
  private dyes: THREE.InstancedBufferAttribute;

  constructor(private most: number, around: Around, pictured: boolean, steps: number) {
    const geometry = new THREE.InstancedBufferGeometry(), make = (size: number) => new THREE.InstancedBufferAttribute(new Float32Array(most * size), size).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    super(geometry, new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { ...around }, defines: { STEPS: steps, ...(pictured ? { PICTURE: "" } : {}) },
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }));
    this.place = make(4); this.back = make(4); this.power = make(1); this.dyes = make(3);
    geometry.setAttribute("dye", this.dyes);
    geometry.setAttribute("place", this.place);
    geometry.setAttribute("back", this.back);
    geometry.setAttribute("power", this.power);
    geometry.instanceCount = 0;
    this.frustumCulled = this.visible = false;
    this.renderOrder = 9;
  }

  show(balls: Ball[], eye: THREE.Vector3) {
    const all = balls.filter(({ power }) => power > 0.01).sort((a, b) => b.at.distanceToSquared(eye) - a.at.distanceToSquared(eye)).slice(-this.most);
    all.forEach(({ at, reach, back, seed, power, dye = PLAIN }, i) => {
      this.place.setXYZW(i, at.x, at.y, at.z, reach);
      this.back.setXYZW(i, back.x, back.y, back.z, seed);
      this.power.setX(i, power);
      this.dyes.setXYZ(i, dye.turn, dye.full, dye.bright);
    });
    this.place.needsUpdate = this.back.needsUpdate = this.power.needsUpdate = this.dyes.needsUpdate = true;
    this.geometry.instanceCount = all.length;
    this.visible = all.length > 0;
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}
