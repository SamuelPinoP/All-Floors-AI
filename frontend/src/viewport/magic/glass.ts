import * as THREE from "three";
import { AROUND, skyDefines, type Around } from "./light";
import { crystal, type Side } from "./crystal";
import { DYED, PLAIN, type Dye } from "./dye";

/** One piece of ice that is drawn. */
export interface Piece {
  at: THREE.Vector3;
  turn: THREE.Quaternion;
  /** How thick and how long, next to the crystal it's cut from. */
  wide: number;
  long: number;
  /** 0 to 1, different for each. */
  seed: number;
  /** 1 is all there, 0 can't be seen. */
  there: number;
  /** Light from inside, and how much white frost covers it. */
  glow: number;
  frost: number;
  /** What its own colour is turned into. */
  dye?: Dye;
}

const VERTEX = `
  attribute vec4 own;
  attribute vec3 dye;
  flat varying mat3 vBack;
  flat varying vec3 vWide;
  flat varying vec4 vOwn;
  flat varying vec3 vDye;
  varying vec3 vLocal, vWorld;
  void main() {
    vec3 x = instanceMatrix[0].xyz, y = instanceMatrix[1].xyz, z = instanceMatrix[2].xyz;
    vWide = max(vec3(length(x), length(y), length(z)), vec3(1e-5));
    vBack = mat3(x / vWide.x, y / vWide.y, z / vWide.z);
    vLocal = position * vWide;
    vOwn = own;
    vDye = dye;
    vec4 at = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vWorld = at.xyz;
    gl_Position = projectionMatrix * viewMatrix * at;
  }`;

/**
 * Real ice, worked out ray by ray: light bends when it goes in, runs through to the far side, bends or
 * bounces there, and loses its red on the way. Inside are cracks, a milky core and bubbles.
 */
const FRAGMENT = `
  ${AROUND}
  uniform sampler2D envMap;
  uniform vec4 sides[SIDES];
  uniform vec3 thin;
  flat varying mat3 vBack;
  flat varying vec3 vWide;
  flat varying vec4 vOwn;
  flat varying vec3 vDye;
  varying vec3 vLocal, vWorld;
  ${DYED}
  #include <common>
  #include <cube_uv_reflection_fragment>
  vec4 side[SIDES];

  /** From a place inside along a way: how far to the far side, and which side that is. */
  float across(vec3 from, vec3 way, out vec3 n) {
    float least = 1e6;
    n = -way;
    for (int i = 0; i < SIDES; i++) {
      float into = dot(side[i].xyz, way);
      if (into < 1e-4) continue;
      float t = (side[i].w - dot(side[i].xyz, from)) / into;
      if (t < least) { least = t; n = side[i].xyz; }
    }
    return max(0.0, least);
  }
  vec3 skyAt(vec3 way, float rough) { return textureCubeUV(envMap, way, rough).rgb * skyPower; }
  /** What lies behind the ice, seen along a way that leaves it at a place in the world. */
  vec3 behind(vec3 from, vec3 way, vec3 eyeWay, float rough) {
    vec3 sky = skyAt(way, 0.12 + rough);
    #ifdef PICTURE
      float ahead = dot(way, eyeWay);
      vec2 here = gl_FragCoord.xy / screen;
      float gone = clamp(farAt(here) - 1.0 / gl_FragCoord.w, 0.4, 9.0);
      vec3 spread = vec3(0.985, 1.0, 1.02);
      vec3 out_ = vec3(0.0);
      float sure = 0.0;
      for (int i = 0; i < 3; i++) {
        vec4 at = projectionMatrixOwn * viewMatrix * vec4(from + normalize(mix(eyeWay, way, spread[i])) * gone, 1.0);
        vec2 uv = at.xy / at.w * 0.5 + 0.5;
        vec2 edge = smoothstep(vec2(0.0), vec2(0.06), uv) * smoothstep(vec2(0.0), vec2(0.06), 1.0 - uv);
        vec3 seen = min(texture2D(picture, clamp(uv, 0.002, 0.998)).rgb, vec3(3.0));
        out_[i] = seen[i];
        sure += edge.x * edge.y / 3.0;
      }
      return mix(sky, out_, smoothstep(0.05, 0.45, ahead) * sure * step(0.0, at0(from + way)));
    #else
      return sky;
    #endif
  }
  float sheet(vec3 from, vec3 way, float far, vec3 n, float off, float k, vec3 light, out vec3 q) {
    float t = (off - dot(n, from)) / dot(n, way);
    q = from + way * t;
    if (t < 0.0 || t > far) return 0.0;
    vec3 u = q / vWide.x;
    float ragged = noise(u * 9.0 + k * 13.0) * 0.6 + noise(u * 23.0 + k) * 0.4;
    float there = smoothstep(0.50, 0.66, ragged + 0.22 * noise(u * 3.0 + k * 5.0) - 0.08);
    float grain = 0.45 + 0.55 * noise(u * 60.0);
    return there * grain * (0.18 + 1.5 * pow(abs(dot(reflect(way, n), light)), 10.0) + 0.5 * pow(1.0 - abs(dot(way, n)), 3.0));
  }
  void main() {
    vec3 stain = vec3(vDye.xy, 1.0);
    float seed = vOwn.x, there = vOwn.y, glow = vOwn.z, frost = vOwn.w;
    #ifdef PICTURE
      if (farAt(gl_FragCoord.xy / screen) < 1.0 / gl_FragCoord.w - 0.02) discard;
    #endif
    for (int i = 0; i < SIDES; i++) { vec3 n = sides[i].xyz / vWide; float l = length(n); side[i] = vec4(n / l, sides[i].w / l); }
    vec3 eyeWay = normalize(vWorld - cameraPosition), way = normalize(eyeWay * vBack), light = normalize(sunWay * vBack);
    // Which side this is, and how near its closest edge.
    vec3 n = vec3(0.0);
    float near = 1e6, next = 1e6;
    for (int i = 0; i < SIDES; i++) {
      float d = side[i].w - dot(side[i].xyz, vLocal);
      if (d < near) { next = near; near = d; n = side[i].xyz; } else next = min(next, d);
    }
    vec3 u = vLocal / vWide.x + seed * 37.0;
    // Broken ice isn't flat: its sides carry soft waves.
    vec3 wave = vec3(noise(u * 7.0), noise(u * 7.0 + 31.0), noise(u * 7.0 + 57.0)) - 0.5, fine = vec3(noise(u * 31.0), noise(u * 31.0 + 11.0), noise(u * 31.0 + 23.0)) - 0.5;
    vec3 bent = normalize(n + wave * 0.16 + fine * 0.05);
    if (dot(bent, way) > -0.03) bent = normalize(bent - way * (dot(bent, way) + 0.03));
    float facing = clamp(-dot(bent, way), 0.0, 1.0), shine = 0.02 + 0.98 * pow(1.0 - facing, 5.0);
    float edge = 1.0 - smoothstep(0.0, 0.0045 * vWide.x + fwidth(next) * 0.7, next);
    // In, through, and out on the far side.
    vec3 in_ = refract(way, bent, 1.0 / 1.31), far;
    float long1 = across(vLocal, in_, far), whole = long1;
    vec3 leaves = vLocal + in_ * long1, farBent = normalize(far + (vec3(noise(leaves / vWide.x * 6.0 + 9.0), noise(leaves / vWide.x * 6.0 + 41.0), noise(leaves / vWide.x * 6.0 + 77.0)) - 0.5) * 0.20);
    vec3 out_ = refract(in_, -farBent, 1.31), again;
    if (dot(out_, out_) < 0.5) {
      // Too flat to get out: it bounces once inside.
      vec3 turned = reflect(in_, -farBent);
      float long2 = across(leaves - far * 1e-4, turned, again);
      whole += long2;
      leaves += turned * long2;
      out_ = refract(turned, -again, 1.31);
      if (dot(out_, out_) < 0.5) out_ = turned;
    }
    vec3 outWorld = normalize(vBack * out_);
    vec3 seen = behind(vWorld + vBack * (leaves - vLocal), outWorld, eyeWay, 0.0) * dyed(exp(-thin * whole), stain);
    // Inside: three cracks that catch the light, a milky core along the middle, and tiny bubbles.
    vec3 q, inside = vec3(0.0), sunIn = sunLight * 0.26 + skyLight * 0.7;
    float cracks = 0.0;
    for (int i = 0; i < 3; i++) {
      float k = seed * 11.0 + float(i) * 2.7;
      vec3 plane = normalize(vec3(sin(k * 3.1), 0.55 * sin(k * 5.3), cos(k * 4.7)));
      cracks += sheet(vLocal, in_, long1, plane, vWide.x * 0.05 * sin(k * 7.9), k, light, q);
    }
    vec2 flat_ = in_.xz; float reach = clamp(-dot(vLocal.xz, flat_) / max(1e-5, dot(flat_, flat_)), 0.0, long1);
    vec3 core = vLocal + in_ * reach;
    float milk = exp(-dot(core.xz, core.xz) / (vWide.x * vWide.x * 0.0011)) * smoothstep(0.25, 0.75, noise(vec3(core.xz / vWide.x * 16.0, core.y / vWide.x * 5.0) + seed * 9.0) + 0.12);
    vec3 bead = (vLocal + in_ * long1 * 0.45) / vWide.x * 46.0;
    float bubbles = smoothstep(0.90, 0.97, noise(bead)) * 0.5;
    inside = sunIn * (cracks * 0.85 + milk * 0.42 + bubbles);
    seen = mix(seen, inside, clamp(cracks * 0.30 + milk * 0.45 + bubbles * 0.4, 0.0, 0.85)) + inside * 0.10;
    // Thick ice is blue by itself, even with nothing behind it.
    float deep = 1.0 - exp(-whole * 5.0);
    seen = mix(seen, dyed(vec3(0.035, 0.20, 0.36), stain) * (sunLight * 0.30 + skyLight * 1.1), deep * 0.42);
    // The surface: the sky in it, the sun on it, and frost where it is cold or worn.
    vec3 bentWorld = normalize(vBack * bent), back = reflect(eyeWay, bentWorld);
    vec3 mirror = skyAt(back, 0.08);
    vec3 halfway = normalize(sunWay - eyeWay);
    float spark = pow(max(0.0, dot(bentWorld, halfway)), 420.0) * 26.0 + pow(max(0.0, dot(bentWorld, halfway)), 60.0) * 0.9;
    float rime = clamp(edge * 0.42 + frost * smoothstep(0.35, 0.75, noise(u * 12.0) * 0.6 + noise(u * 40.0) * 0.4 + frost * 0.35), 0.0, 1.0);
    vec3 white = dyed(vec3(0.80, 0.90, 0.97), stain) * (sunLight * (0.16 + 0.26 * max(0.0, dot(bentWorld, sunWay))) + skyLight * 1.1);
    vec3 colour = mix(seen, mirror, shine) + sunLight * spark * (0.25 + shine);
    colour = mix(colour, white, rime * 0.70);
    for (int i = 0; i < 2; i++) {
      vec3 to = glowAt[i] - vWorld; float d2 = dot(to, to) + 0.05; to /= sqrt(d2);
      colour += glowLight[i] / d2 * (0.05 + 0.10 * abs(dot(bentWorld, to)) + 0.8 * pow(max(0.0, dot(bentWorld, normalize(to - eyeWay))), 40.0));
    }
    // Cold light from its heart, brightest where the ice is thick and along its edges.
    vec3 cold = dyed(vec3(0.16, 0.62, 1.0), vDye);
    colour += cold * glow * (0.05 + 0.9 * milk + 0.35 * cracks + 0.25 * edge + 0.30 * whole / vWide.x);
    #ifdef PICTURE
      colour = mix(texture2D(picture, gl_FragCoord.xy / screen).rgb, colour, there);
      gl_FragColor = vec4(colour, 1.0);
    #else
      gl_FragColor = vec4(colour, there * clamp(0.55 + shine + rime * 0.5 + cracks * 0.3, 0.0, 1.0));
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    #endif
  }`;

const matrix = new THREE.Matrix4(), scale = new THREE.Vector3();

/** Many pieces of ice cut from one crystal, drawn in one go. */
export class Glass extends THREE.InstancedMesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  private own: THREE.InstancedBufferAttribute;
  private dye: THREE.InstancedBufferAttribute;

  constructor(sides: Side[], private most: number, private around: Around, private pictured: boolean) {
    const geometry = crystal(sides), own = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4), dye = new THREE.InstancedBufferAttribute(new Float32Array(most * 3), 3);
    geometry.setAttribute("own", own);
    geometry.setAttribute("dye", dye);
    super(geometry, new THREE.ShaderMaterial({
      vertexShader: VERTEX, defines: { SIDES: sides.length, ...(pictured ? { PICTURE: "" } : {}), ...skyDefines(null) },
      fragmentShader: FRAGMENT.replace("vec4 side[SIDES];", "vec4 side[SIDES];\n#ifdef PICTURE\nuniform mat4 projectionMatrixOwn;\nfloat at0(vec3 p) { return -(viewMatrix * vec4(p, 1.0)).z; }\n#endif"),
      uniforms: { ...around, envMap: around.sky, sides: { value: sides.map((side) => new THREE.Vector4(...side)) }, thin: { value: new THREE.Vector3(9.5, 2.5, 0.75) }, projectionMatrixOwn: { value: new THREE.Matrix4() } },
      transparent: true, depthWrite: pictured,
    }), most);
    this.own = own;
    this.dye = dye;
    this.count = 0;
    this.frustumCulled = false;
    for (const attribute of [this.instanceMatrix, own, dye]) attribute.setUsage(THREE.DynamicDrawUsage);
    this.onBeforeRender = (_renderer, _scene, camera) => { this.material.uniforms.projectionMatrixOwn.value.copy(camera.projectionMatrix); };
  }

  /** Shows these pieces, and no others. */
  show(pieces: readonly Piece[]) {
    const size = skyDefines(this.around.sky.value), { defines } = this.material;
    if (defines.CUBEUV_MAX_MIP !== size.CUBEUV_MAX_MIP) { Object.assign(defines, size); this.material.needsUpdate = true; }
    this.count = Math.min(this.most, pieces.length);
    this.visible = this.count > 0;
    for (let i = 0; i < this.count; i++) {
      const { at, turn, wide, long, seed, there, glow, frost, dye = PLAIN } = pieces[i];
      this.setMatrixAt(i, matrix.compose(at, turn, scale.set(wide, long, wide)));
      this.own.setXYZW(i, seed, there, glow, frost);
      this.dye.setXYZ(i, dye.turn, dye.full, dye.bright);
    }
    this.instanceMatrix.needsUpdate = this.own.needsUpdate = this.dye.needsUpdate = true;
  }

  dispose(): this {
    this.geometry.dispose();
    this.material.dispose();
    super.dispose();
    return this;
  }
}
