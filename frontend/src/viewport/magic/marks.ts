import * as THREE from "three";
import { DYED, PLAIN, type Dye } from "./dye";
import { AROUND, type Around } from "./light";

/** Frost that melts, soot with embers in it, the forks that lightning burns into the ground, or earth that something was torn out of. */
export const TRACE = { frost: 0, soot: 1, forks: 2, torn: 3 } as const;

/** Something left on the ground and on whatever stands low there. */
export interface Mark {
  at: THREE.Vector3;
  /** Metres it will reach from its middle, and how high it climbs. */
  reach: number;
  high: number;
  age: number;
  /** Seconds until it has spread, until it begins to go, and until it's gone. */
  spreads: number;
  stays: number;
  goes: number;
  seed: number;
  trace: number;
  /** What its spell is dyed in. */
  dye: Dye;
}

const VERTEX = `
  attribute vec4 place, look;
  attribute vec2 kind;
  attribute vec3 dye;
  flat varying vec3 vDye;
  flat varying vec4 vPlace, vLook;
  flat varying vec2 vKind;
  void main() {
    vPlace = place; vLook = look; vKind = kind; vDye = dye;
    gl_Position = projectionMatrix * viewMatrix * vec4(position * vec3(place.w * 2.06, look.w * 2.0, place.w * 2.06) + place.xyz, 1.0);
  }`;
const FRAGMENT = `
  ${AROUND}
  ${DYED}
  uniform mat4 cameraWorld;
  flat varying vec3 vDye;
  flat varying vec4 vPlace, vLook;
  flat varying vec2 vKind;
  vec3 worldAt(vec2 uv) { vec4 p = unproject * vec4(vec3(uv, texture2D(depth, uv).x) * 2.0 - 1.0, 1.0); return (cameraWorld * vec4(p.xyz / p.w, 1.0)).xyz; }
  vec2 spots(vec2 p) {
    // Distance to the nearest and the next of scattered points.
    vec2 i = floor(p), f = p - i, best = vec2(9.0);
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(x, y), o = vec2(hash(vec3(i + g, 1.7)), hash(vec3(i + g, 7.3)));
      float d = length(g + o - f);
      best = d < best.x ? vec2(d, best.x) : vec2(best.x, min(best.y, d));
    }
    return best;
  }
  void main() {
    vec2 uv = gl_FragCoord.xy / screen;
    vec3 at = worldAt(uv), off = at - vPlace.xyz;
    float far = length(off.xz) / vPlace.w, up = off.y / vLook.w;
    if (far > 1.02 || abs(up) > 1.0) discard;
    vec2 pixel = 1.0 / screen;
    vec3 n = normalize(cross(dFdx(at), dFdy(at)));
    float grown = vLook.x, going = vLook.y, seed = vLook.z;
    // Ice feels its way outwards in branches: long along the way out, thin across.
    float turn = atan(off.z, off.x), run = far * 3.2;
    vec2 swirl = vec2(noise(vec3(off.xz * 1.7, seed)) - 0.5, noise(vec3(off.xz * 1.7, seed + 9.0)) - 0.5);
    vec2 q = off.xz + swirl * 0.5;
    vec3 under = texture2D(picture, uv).rgb;
    if (vKind.x > 2.5) {
      // Bare earth in clods, dark in the middle, with cracks that run outwards from it.
      vec2 clods = spots(q * 4.2 + seed * 17.0), cells = spots(q * 1.9 + swirl * 1.6 + seed * 23.0);
      float rough = noise(vec3(q * 3.0, seed)) * 0.6 + noise(vec3(q * 13.0, seed)) * 0.4, reach = far / max(0.05, grown) + (rough - 0.5) * 0.55;
      float bare = smoothstep(0.66, 0.46, reach), crack = (1.0 - smoothstep(0.0, 0.05 + 0.05 * rough, cells.y - cells.x)) * smoothstep(1.0, 0.6, reach);
      float thick = max(bare, crack * 0.85) * smoothstep(1.0, 0.55, abs(up)) * smoothstep(going * 1.4 - 0.4, going * 1.4, rough);
      if (thick < 0.004) discard;
      float light = dot(under, vec3(0.30, 0.50, 0.20)), round = smoothstep(0.55, 0.05, clods.x);
      // Never brighter than earth is, on snow either.
      vec3 soil = vec3(0.92, 0.72, 0.55) * min(light * 1.5, 0.16 * dot(sunLight + skyLight, vec3(0.3333))) * (0.42 + 0.72 * round) * (0.75 + 0.5 * rough) * mix(0.5, 1.0, smoothstep(0.05, 0.45, reach));
      gl_FragColor = vec4(mix(soil, under * 0.18, crack * (1.0 - bare)), min(0.95, thick));
      return;
    }
    if (vKind.x > 0.5) {
      // Burnt ground. What glows in it goes out from the edge inwards.
      float cracks, cover, hot = vKind.y, rough = noise(vec3(q * 5.0, seed)) * 0.6 + noise(vec3(q * 17.0, seed)) * 0.4;
      if (vKind.x < 1.5) {
        vec2 cells = spots(q * 2.6 + swirl * 1.4 + seed * 17.0), finer = spots(q * 8.0 + swirl * 3.0 + seed * 5.0);
        cracks = max(1.0 - smoothstep(0.0, 0.10, cells.y - cells.x), 0.75 * (1.0 - smoothstep(0.0, 0.13, finer.y - finer.x))) * smoothstep(0.38, 0.62, rough + 0.12 * hot);
        cover = smoothstep(1.0, 0.25, far / max(0.05, grown) + (rough - 0.5) * 0.9);
      } else {
        // Forks: lines that run outwards, and part again and again.
        float line = 0.0, wide = 0.085;
        vec2 p = q + 0.35 * swirl;
        for (int i = 0; i < 4; i++) {
          float parts = 5.0 * exp2(float(i)), bent = turn + (noise(vec3(p * (1.3 + float(i) * 1.7), seed * 7.0 + float(i))) - 0.5) * (1.5 + 0.4 * float(i)) + seed * 6.28;
          float beside = abs(fract(bent * parts / 6.2831853) - 0.5) / parts * 6.2831853 * max(far, 0.03) * vPlace.w;
          float from = float(i) * 0.17, to = 1.0 - 0.13 * float(3 - i) - 0.35 * noise(vec3(floor(bent * parts / 6.2831853), seed * 31.0, float(i)));
          line = max(line, (1.0 - smoothstep(wide * 0.25, wide, beside)) * step(from, far + 0.001) * smoothstep(to, to - 0.12, far));
          wide *= 0.62;
        }
        cracks = line * step(far, grown);
        cover = max(cracks * 0.95, smoothstep(0.30, 0.02, far + (rough - 0.5) * 0.22) * 0.9);
      }
      cover *= smoothstep(1.0, 0.5, abs(up)) * (1.0 - going);
      float ember = cracks * clamp(hot * 1.5 - far * (vKind.x < 1.5 ? 0.9 : 0.4) + (rough - 0.5) * 0.5, 0.0, 1.0) * (0.75 + 0.25 * noise(vec3(q * 3.0, time * 2.6)));
      vec3 light = burning(ember * 0.72) * 1.2 + (vKind.x > 1.5 ? vec3(0.9, 1.5, 3.6) * pow(ember, 1.5) * smoothstep(0.55, 1.0, hot) * 2.2 : vec3(0.0));
      light = dyed(light, vDye);
      vec3 soot = under * mix(0.16, 0.42, rough);
      float thick = clamp(cover * (0.72 + 0.28 * rough), 0.0, 0.93);
      if (thick < 0.004) discard;
      gl_FragColor = vec4(soot + light * cover / max(0.05, thick), thick);
      return;
    }
    vec2 big = spots(q * 2.6 + seed * 31.0), small = spots(q * 8.5 + swirl * 2.0 + seed * 13.0), fine = spots(q * 27.0);
    float needles = abs(fract(turn * 9.0 + noise(vec3(q * 3.0, seed)) * 3.0 + noise(vec3(q * 11.0, seed)) * 0.7) - 0.5) * 2.0;
    float veins = (1.0 - smoothstep(0.0, 0.10, big.y - big.x)) * 0.9 + (1.0 - smoothstep(0.0, 0.12, small.y - small.x)) * 0.65 + (1.0 - smoothstep(0.0, 0.2, fine.y - fine.x)) * 0.35 + smoothstep(0.75, 1.0, needles) * 0.4 * smoothstep(0.1, 0.5, far);
    float ragged = 0.56 + 0.40 * noise(vec3(cos(turn) * 2.4, sin(turn) * 2.4, seed * 9.0)) + 0.16 * (needles - 0.5) + 0.12 * noise(vec3(q * 6.0, seed));
    float front = grown * min(ragged, 1.0), cover = 1.0 - smoothstep(front - 0.16, front, far);
    float thick = cover * (0.52 + 0.48 * clamp(veins, 0.0, 1.0)) * (0.55 + 0.45 * smoothstep(1.0, 0.1, far));
    // It melts from its edges and in patches.
    thick *= smoothstep(going * 1.5 - 0.35, going * 1.5, 0.25 + 0.75 * noise(vec3(q * 2.2, seed + 3.0)) + 0.35 * (1.0 - far));
    thick *= smoothstep(1.0, 0.55, abs(up));
    if (thick < 0.004) discard;
    float light = dot(under, vec3(0.30, 0.50, 0.20));
    // How bright white ice would be in the light that falls here.
    // On sand and snow, which are bright already, it stays below them and shows by its blue.
    vec3 bright = min(vec3(0.62, 0.82, 1.0) * light * 4.2 + skyLight * 0.18, sunLight * 0.20 * vec3(0.70, 0.90, 1.12) + skyLight * vec3(0.75, 0.88, 1.0));
    vec3 eye = normalize(cameraPosition - at);
    vec3 cell = floor(at * 95.0);
    float glint = step(0.985, hash(cell)) * pow(max(0.0, dot(normalize(vec3(hash(cell + 3.0), 1.4, hash(cell + 5.0)) - vec3(0.5, 0.0, 0.5)), normalize(sunWay + eye))), 60.0) * smoothstep(14.0, 4.0, length(cameraPosition - at));
    float rim = smoothstep(front - 0.13, front - 0.02, far) * cover * (1.0 - smoothstep(0.75, 1.0, grown)) ;
    vec3 stain = vec3(vDye.x, min(1.6, vDye.y), 1.0);
    vec3 colour = dyed(mix(bright * (0.72 + 0.42 * clamp(veins, 0.0, 1.0)), vec3(0.30, 0.62, 0.95) * light * 3.0 + skyLight * 0.15, 0.22), stain) + sunLight * glint * 1.6 + dyed(vec3(0.18, 0.60, 1.0), vDye) * rim * 1.1;
    for (int i = 0; i < 2; i++) { vec3 to = glowAt[i] - at; colour += glowLight[i] * 0.22 / (dot(to, to) + 0.35); }
    gl_FragColor = vec4(colour, min(0.94, thick * 1.05));
  }`;

const MOST = 40;

/** Frost and burns on the ground. They are laid over the finished picture, so they lie on stones, grass and feet alike. */
export class Marks extends THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> {
  private all: Mark[] = [];
  /** What everything that comes now is dyed in. */
  dye: Dye = PLAIN;
  private place = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private look = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private kind = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 2), 2).setUsage(THREE.DynamicDrawUsage);
  private dyes = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 3), 3).setUsage(THREE.DynamicDrawUsage);

  constructor(around: Around) {
    const box = new THREE.BoxGeometry(1, 1, 1), geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute("position", box.getAttribute("position"));
    geometry.setIndex(box.index);
    super(geometry, new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { ...around, cameraWorld: { value: new THREE.Matrix4() } },
      // Seen from inside too, so the eye may stand in it.
      side: THREE.BackSide, transparent: true, depthWrite: false, depthTest: false,
    }));
    geometry.setAttribute("place", this.place);
    geometry.setAttribute("look", this.look);
    geometry.setAttribute("kind", this.kind);
    geometry.setAttribute("dye", this.dyes);
    geometry.instanceCount = 0;
    this.frustumCulled = false;
    this.renderOrder = -5;
    this.onBeforeRender = (_renderer, _scene, camera) => { this.material.uniforms.cameraWorld.value.copy(camera.matrixWorld); };
  }

  leave(mark: Omit<Mark, "age" | "seed" | "trace" | "dye"> & { trace?: number }) {
    if (this.all.length >= MOST) this.all.shift();
    this.all.push({ trace: TRACE.frost, dye: this.dye, ...mark, age: 0, seed: Math.random() });
  }

  update(delta: number) {
    this.all = this.all.filter((mark) => (mark.age += delta) < mark.spreads + mark.stays + mark.goes);
    this.all.forEach(({ at, reach, high, age, spreads, stays, goes, seed, trace, dye }, i) => {
      const grown = 1 - (1 - Math.min(1, age / spreads)) ** 2.6, going = Math.max(0, (age - spreads - stays) / goes);
      this.place.setXYZW(i, at.x, at.y, at.z, reach);
      this.look.setXYZW(i, grown, going, seed, high);
      this.dyes.setXYZ(i, dye.turn, dye.full, dye.bright);
      this.kind.setXY(i, trace, Math.exp(-Math.max(0, age - 0.25) * (trace === TRACE.forks ? 1.5 : 0.55)));
    });
    this.place.needsUpdate = this.look.needsUpdate = this.kind.needsUpdate = this.dyes.needsUpdate = true;
    this.geometry.instanceCount = this.all.length;
    this.visible = this.all.length > 0;
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}
