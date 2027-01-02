import * as THREE from "three";
import type { Preview } from "../../types";
import type { QualityLevel } from "../quality";
import type { Blossom } from "../meadow/blossoms";
import type { SkyState } from "../skyModel";
import { GROUND_NOISE } from "../terrainSurface";
import { WIND_GLSL, type Wind } from "../wind";
import { awake, Butterflies, Flock, gustAt, Leaves, treesOf, type Nature } from "./flight";
import { birdShape, butterflyShape, leafShape } from "./shapes";

/** How many of each there are at most. */
const MOST: Record<QualityLevel, { leaves: number; seeds: number; butterflies: number; flocks: number[] }> = {
  low: { leaves: 24, seeds: 0, butterflies: 5, flocks: [5] },
  medium: { leaves: 60, seeds: 500, butterflies: 10, flocks: [7, 4] },
  high: { leaves: 110, seeds: 1100, butterflies: 16, flocks: [9, 6, 4] },
  ultra: { leaves: 160, seeds: 1800, butterflies: 22, flocks: [11, 7, 5] },
};
/** Metres around the viewer in which seeds and dust float, and how high above the camera's target the small ones are still drawn. */
const SEED_BOX = [19, 8, 19] as const, NEAR_ENOUGH = 70;
/** From summer green to the brown of last year. */
const LEAF_TONES = ["#5d7a2c", "#7d8a2e", "#a9952f", "#b57a2a", "#8a5a2c"].map((tone) => new THREE.Color(tone));
/** A white, a brimstone, a tortoiseshell and a blue. */
const WINGS = ["#f1efe2", "#eadb4a", "#d8601a", "#4f78d6"].map((tone) => new THREE.Color(tone));

const SEEDS = (layers: number) => /* glsl */ `
  precision highp sampler2DShadow;
  uniform vec3 eye, look, sunWay, sunLight, skyLight;
  uniform vec2 blow;
  uniform float clock, amount, pixel;
  ${Array.from({ length: layers }, (_, i) => `uniform sampler2DShadow shadow${i}; uniform mat4 shadowPlace${i};`).join("\n")}
  varying vec3 vTone;
  varying vec2 vAt;
  varying float vFluff;
  vec4 dice(float id) {
    vec4 p = fract(vec4(id) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
    p += dot(p, p.wzxy + 33.33);
    return fract((p.xxyz + p.yzzw) * p.zywx);
  }
  float sunlit(vec3 p) {
    vec4 c;
    ${Array.from({ length: layers }, (_, i) => `
    c = shadowPlace${i} * vec4(p, 1.0);
    c.xyz /= c.w;
    if (max(abs(c.x - 0.5), abs(c.y - 0.5)) < 0.485 && c.z < 1.0) return texture(shadow${i}, vec3(c.xy, c.z - 0.0004));`).join("")}
    return 1.0;
  }
  void main() {
    vec4 d = dice(float(gl_InstanceID) + 1.0), e = dice(float(gl_InstanceID) * 1.31 + 7.0);
    vec3 box = vec3(${SEED_BOX.map((value) => value.toFixed(1)).join(", ")}), centre = eye + look * 6.0 + vec3(0.0, 1.2, 0.0);
    // One in ten is the seed of a dandelion under its parachute. The rest is dust and pollen.
    vFluff = step(0.90, e.w);
    // Warm air lifts them and lets them go again, and every one has its own way through it.
    float rise = sin(clock * mix(0.10, 0.23, e.x) + d.w * 40.0) * 0.16 - vFluff * 0.03;
    vec3 at = d.xyz * box + vec3(blow.x, 0.0, blow.y) * clock * mix(0.10, 0.22, e.y);
    at += vec3(sin(clock * mix(0.25, 0.6, e.y) + d.w * 40.0), rise * 6.0, cos(clock * mix(0.2, 0.55, e.z) + d.y * 40.0)) * 0.5;
    at = mod(at - centre + box * 0.5, box) + centre - box * 0.5;
    float away = distance(at, eye), edge = 1.0 - smoothstep(box.x * 0.34, box.x * 0.5, distance(at.xz, centre.xz));
    float shown = step(d.w, amount) * smoothstep(0.35, 1.2, away) * edge;
    // They are seen because the sun shines through them: brightest when somebody looks towards it.
    float towards = max(0.0, dot(normalize(at - eye), sunWay)), glow = 0.22 + 4.5 * pow(towards, 4.0);
    // Dust turns, and flashes when it does.
    glow *= mix(0.45 + 0.55 * sin(clock * mix(0.8, 2.4, e.z) + d.x * 30.0), 1.0, vFluff);
    float size = mix(mix(0.0030, 0.0075, e.x * e.x), 0.022, vFluff), least = away * pixel * 1.5, drawn = max(size, least);
    // What is smaller than a pixel is drawn as large as one, and fainter.
    vTone = (sunLight * (shown > 0.0 ? sunlit(at) : 0.0) * glow + skyLight * 0.05 * vFluff) * shown * min(1.0, pow(size / drawn, 0.7)) * mix(0.55, 0.34, vFluff);
    vec4 seen = viewMatrix * vec4(at, 1.0);
    float tip = sin(clock * 0.7 + d.w * 20.0) * 0.5;
    vec2 corner = (uv - 0.5) * 2.0;
    seen.xy += mat2(cos(tip), sin(tip), -sin(tip), cos(tip)) * corner * drawn;
    vAt = corner;
    gl_Position = max(vTone.r, vTone.g) > 0.0006 ? projectionMatrix * seen : vec4(2.0, 2.0, 2.0, 1.0);
  }`;
const SEEDS_INK = /* glsl */ `
  varying vec3 vTone;
  varying vec2 vAt;
  varying float vFluff;
  void main() {
    float r = length(vAt), body = smoothstep(1.0, 0.1, r);
    if (vFluff > 0.5) {
      // Fine hairs that spread from the top of a stalk, and the seed that hangs from it.
      vec2 p = vAt - vec2(0.0, 0.15);
      float turn = atan(p.x, p.y), far = length(p);
      float hairs = pow(abs(cos(turn * 7.0)), 10.0) * smoothstep(0.85, 0.5, far) * smoothstep(1.9, 1.3, abs(turn)) * smoothstep(0.02, 0.2, far);
      float stalk = smoothstep(0.05, 0.0, abs(p.x)) * step(p.y, 0.0) * step(-0.85, p.y), seed = smoothstep(0.12, 0.05, length((p + vec2(0.0, 0.86)) * vec2(1.6, 0.7)));
      body = max(hairs, max(stalk * 0.8, seed));
    }
    gl_FragColor = vec4(vTone * body, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/** Wings turn about the body they are joined to. `bend` gives a corner's new place from its `part`. */
function winged(material: THREE.MeshStandardMaterial, attributes: string, bend: string, ink: string, name: string, uniforms: Record<string, THREE.IUniform> = {}): THREE.MeshStandardMaterial {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `attribute vec2 part;\n${attributes}\nvarying vec2 vPart;\nvarying vec3 vOwn;\n${shader.vertexShader}`
      .replace("#include <beginnormal_vertex>", `#include <beginnormal_vertex>
        vec3 bent = position, bentNormal = objectNormal;
        ${bend}
        objectNormal = bentNormal;
        vPart = part;
        vOwn = position;`)
      .replace("#include <begin_vertex>", "vec3 transformed = bent;");
    shader.fragmentShader = `varying vec2 vPart;\nvarying vec3 vOwn;\n${shader.fragmentShader}`.replace("#include <color_fragment>", `#include <color_fragment>\n${ink}`);
  };
  material.customProgramCacheKey = () => name;
  return material;
}

/** The pattern of a butterfly, by its colour: a dark rim with pale spots, and what its kind has besides. */
const PATTERN = `
  if (abs(vPart.x) > 0.5) {
    float rim = vPart.y, out_ = length(vOwn.xz), veins = smoothstep(0.92, 1.0, abs(cos(atan(vOwn.z + 0.1, abs(vOwn.x) + 0.02) * 9.0))) * 0.25 * smoothstep(0.3, 0.7, rim);
    vec3 dark = vec3(0.035, 0.028, 0.025);
    float white = step(0.75, diffuseColor.b), yellow = step(0.5, diffuseColor.g) * (1.0 - white), blue = step(diffuseColor.r, diffuseColor.b) * (1.0 - white), fox = 1.0 - max(white, max(yellow, blue));
    float border = fox * smoothstep(0.80, 0.86, rim) + blue * smoothstep(0.88, 0.94, rim) + white * smoothstep(0.62, 0.74, out_) * step(0.5, vOwn.z) + yellow * 0.0;
    // Blotches along the front edge of a tortoiseshell, and its row of blue moons.
    float blot = fox * step(0.0, vOwn.z) * smoothstep(0.35, 0.55, sin(abs(vOwn.x) * 17.0)) * smoothstep(0.12, 0.3, vOwn.z - abs(vOwn.x) * 0.42);
    float moons = fox * smoothstep(0.86, 0.9, rim) * smoothstep(0.3, 0.7, sin(atan(vOwn.z, abs(vOwn.x)) * 26.0)) * step(rim, 0.965);
    float spot = (yellow + white) * smoothstep(0.085, 0.05, distance(vec2(abs(vOwn.x), vOwn.z), vec2(0.52, 0.34)));
    diffuseColor.rgb *= 1.0 - veins;
    diffuseColor.rgb = mix(diffuseColor.rgb, dark, clamp(max(border, blot), 0.0, 1.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20, 0.36, 0.72), moons);
    diffuseColor.rgb = mix(diffuseColor.rgb, yellow > 0.5 ? vec3(0.80, 0.33, 0.05) : dark, spot);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9), blue * smoothstep(0.965, 0.985, rim));
    // Dusted with its own dark scales near the body.
    diffuseColor.rgb *= mix(0.62, 1.0, smoothstep(0.02, 0.35, out_));
  }`;

/** Light shines through what is thin. */
const thin = (material: THREE.MeshStandardMaterial, much: number) => {
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.fragmentShader = `#define LEAF_THROUGH ${much.toFixed(2)}\n${shader.fragmentShader}`;
  };
  return material;
};

/** What a moment of the world looks like to small life. */
export interface Moment {
  camera: THREE.PerspectiveCamera;
  /** Whoever is played, or null while a world is edited. */
  you: THREE.Vector3 | null;
  /** What the camera looks at. */
  focus: THREE.Vector3;
  wind: Wind;
  /** The flowers near here. */
  flowers: readonly Blossom[];
  state: SkyState;
  snow: number;
  /** How much snow lies. */
  white: number;
  /** Whether the viewer stands in a room. */
  indoors: boolean;
  /** Rows of pixels in the picture. */
  rows: number;
}

/**
 * Small life in the air: leaves that come loose in a gust, seeds and dust in a low sun, butterflies and birds.
 * `flight.ts` says where each is. All of it is drawn in five calls, and nothing is there in rain or at night.
 */
export class Life {
  readonly group = new THREE.Group();
  private nature: Nature | null = null;
  private dry = false;
  private clock = Math.random() * 400;
  private leaves: Leaves;
  private butterflies: Butterflies;
  private flocks: Flock[];
  private drawn: { leaves: THREE.InstancedMesh; butterflies: THREE.InstancedMesh; birds: THREE.InstancedMesh };
  private wings: THREE.InstancedBufferAttribute;
  private perches: THREE.InstancedBufferAttribute;
  private strokes: THREE.InstancedBufferAttribute;
  private seeds: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> | null = null;
  private place = new THREE.Matrix4();
  private turned = new THREE.Quaternion();
  private angles = new THREE.Euler(0, 0, 0, "YXZ");
  private spot = new THREE.Vector3();
  private scale = new THREE.Vector3();

  constructor(level: QualityLevel, private suns: THREE.DirectionalLight[], wind: Wind) {
    // Little of it moves for people who ask their system for less motion.
    const calm = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches, most = calm ? { ...MOST.low, leaves: 8 } : MOST[level];
    this.leaves = new Leaves(most.leaves);
    this.butterflies = new Butterflies(most.butterflies);
    this.flocks = most.flocks.map((count) => new Flock(count));
    const birds = most.flocks.reduce((sum, count) => sum + count, 0);
    const make = (shape: THREE.BufferGeometry, material: THREE.Material, count: number, name: string) => {
      const mesh = new THREE.InstancedMesh(shape, material, count);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      Object.assign(mesh, { name, frustumCulled: false, count: 0, receiveShadow: true, raycast: () => {} });
      this.group.add(mesh);
      return mesh;
    };
    const leaf = thin(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.72 }), 0.7);
    leaf.customProgramCacheKey = () => "loose leaf";
    const butterfly = thin(winged(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.8 }), `attribute float raised;
      // The foot of the flower it sits on, and how far that swings.
      attribute vec3 perch;
      uniform float windTime, windStrength;
      uniform vec2 windDirection;
      ${GROUND_NOISE}
      ${WIND_GLSL}`, `
        if (abs(part.x) > 0.5) {
          // The back wing follows a little later.
          float lift = mix(-0.32, 1.5, raised) * (position.z < 0.0 ? 0.93 : 1.0), out_ = abs(position.x);
          bent = vec3(part.x * out_ * cos(lift), position.y + out_ * sin(lift), position.z);
          bentNormal = vec3(-part.x * sin(lift), cos(lift), 0.0);
        }
        // It swings with the flower it sits on (coverSway in plants.ts).
        vec2 sway = windDirection * windStrength * perch.z * (0.10 + windGust(perch.xy, windTime, windDirection));
        bent += transpose(mat3(instanceMatrix)) * vec3(sway.x, -dot(sway, sway), sway.y) / dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz);`, PATTERN, "butterfly", { windTime: wind.time, windStrength: wind.strength, windDirection: wind.direction }), 0.55);
    const bird = winged(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.58 }), "attribute vec3 stroke;", `
        if (abs(part.x) > 0.0) {
          // An arm that swings, and a hand that follows it. Folded, both lie along the body.
          float s = abs(part.x), side = sign(part.x), arm = (sin(stroke.x) * 0.62 + 0.14) * stroke.y + 0.10, hand = arm + sin(stroke.x - 0.95) * 0.75 * stroke.y - 0.06;
          float inner = min(s, 0.4) * 0.325, outer = max(s - 0.4, 0.0) * 0.325;
          vec3 open = vec3(side * (0.025 + cos(arm) * inner + cos(hand) * outer), 0.022 + sin(arm) * inner + sin(hand) * outer, position.z + max(0.0, -cos(stroke.x)) * stroke.y * outer * 0.25);
          vec3 shut = vec3(side * (0.045 - s * 0.022 - part.y * 0.006), 0.030 - part.y * 0.030 - s * 0.012, 0.055 - s * 0.215);
          bent = mix(open, shut, stroke.z);
          float face = mix(arm, hand, step(0.4, s));
          bentNormal = normalize(mix(vec3(-side * sin(face), cos(face), 0.0), vec3(side, 0.35, 0.0), stroke.z));
        }`, "", "bird");
    this.drawn = { leaves: make(leafShape(), leaf, most.leaves, "loose leaves"), butterflies: make(butterflyShape(), butterfly, most.butterflies, "butterflies"), birds: make(birdShape(), bird, birds, "birds") };
    this.wings = new THREE.InstancedBufferAttribute(new Float32Array(most.butterflies), 1).setUsage(THREE.DynamicDrawUsage);
    this.strokes = new THREE.InstancedBufferAttribute(new Float32Array(birds * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.perches = new THREE.InstancedBufferAttribute(new Float32Array(most.butterflies * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.drawn.butterflies.geometry.setAttribute("raised", this.wings);
    this.drawn.butterflies.geometry.setAttribute("perch", this.perches);
    this.drawn.birds.geometry.setAttribute("stroke", this.strokes);
    this.leaves.all.forEach(({ tone }, i) => { const at = tone ** 1.5 * (LEAF_TONES.length - 1.001); this.drawn.leaves.setColorAt(i, LEAF_TONES[Math.floor(at)].clone().lerp(LEAF_TONES[Math.floor(at) + 1], at % 1)); });
    this.butterflies.all.forEach(({ kind }, i) => this.drawn.butterflies.setColorAt(i, WINGS[kind]));
    if (most.seeds) this.seeds = this.sow(most.seeds);
    this.group.name = "life";
  }

  private sow(count: number) {
    const card = new THREE.PlaneGeometry(1, 1), geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute("position", card.attributes.position);
    geometry.setAttribute("uv", card.attributes.uv);
    geometry.setIndex(card.index);
    geometry.instanceCount = count;
    const uniforms: Record<string, THREE.IUniform> = {
      eye: { value: new THREE.Vector3() }, look: { value: new THREE.Vector3() }, sunWay: { value: new THREE.Vector3(0, 1, 0) }, sunLight: { value: new THREE.Color() }, skyLight: { value: new THREE.Color() },
      blow: { value: new THREE.Vector2() }, clock: { value: 0 }, amount: { value: 0 }, pixel: { value: 0.001 },
    };
    this.suns.forEach((_, i) => { uniforms[`shadow${i}`] = { value: null }; uniforms[`shadowPlace${i}`] = { value: new THREE.Matrix4() }; });
    const seeds = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms, vertexShader: SEEDS(this.suns.length), fragmentShader: SEEDS_INK, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    Object.assign(seeds, { name: "seeds", frustumCulled: false, renderOrder: 1190, visible: false, raycast: () => {} });
    this.group.add(seeds);
    return seeds;
  }

  /** A new world, or other trees in it. */
  settle(preview: Preview, nature: Omit<Nature, "trees">) {
    this.nature = { ...nature, trees: treesOf(preview, nature.ground) };
    this.dry = ["canyon", "plateau"].includes(preview.terrain.preset);
  }

  /** Nobody lives here any more. */
  leave() { this.nature = null; this.group.visible = false; }

  update(delta: number, { camera, you, focus, wind, flowers, state, snow, white, indoors, rows }: Moment) {
    const { nature } = this;
    this.group.visible = nature !== null;
    if (!nature) return;
    this.clock += delta;
    const much = awake({ sun: Math.asin(THREE.MathUtils.clamp(state.sunDirection[1], -1, 1)) * 180 / Math.PI, rain: state.rain, snow, cloud: state.cloud, white, wind: wind.strength.value }, this.dry);
    // What is as small as a leaf isn't seen from far above.
    const eye = camera.position, close = eye.y - nature.ground(eye.x, eye.z) < NEAR_ENOUGH, around = you ?? (close ? eye : focus), way = { x: wind.direction.value.x, z: wind.direction.value.y };
    // Three steps at most for a slow picture, so nothing jumps through the ground.
    const steps = Math.min(3, Math.max(1, Math.ceil(delta / 0.05))), each = Math.min(delta, 0.15) / steps;
    let birds = 0;
    for (let i = 0; i < steps; i++) {
      const gust = gustAt(this.clock + i * each, wind.strength.value);
      if (close) {
        this.leaves.step(each, nature, around, much.leaves, gust, way);
        this.butterflies.step(each, nature, around, you, much.butterflies, wind.strength.value, flowers);
      }
      birds = 0;
      for (const [k, flock] of this.flocks.entries()) if (flock.step(each, nature, around, you, k < Math.ceil(much.birds * this.flocks.length))) for (const bird of flock.birds) this.show(birds++, bird);
    }
    const { leaves, butterflies, birds: flying } = this.drawn;
    for (const mesh of [leaves, butterflies]) mesh.visible = close;
    flying.count = birds;
    flying.instanceMatrix.needsUpdate = this.strokes.needsUpdate = birds > 0;
    if (close) {
      let count = 0;
      for (const leaf of this.leaves.all) {
        const size = leaf.size * Leaves.shown(leaf);
        // The colours belong to the leaves, so one that isn't there is drawn too small to see.
        this.set(leaves, count++, leaf, size, leaf.turn, leaf.lean, leaf.roll);
      }
      leaves.count = count;
      leaves.instanceMatrix.needsUpdate = true;
      this.butterflies.all.forEach((one, i) => {
        this.set(butterflies, i, Number.isFinite(one.x) ? one : { x: 0, y: -1e4, z: 0 }, 0.036 * one.size * one.shown, one.turn, one.state === "rests" ? -0.15 : 0.12, 0);
        this.wings.setX(i, one.wings);
        const { foot, swing = 0 } = one.goal;
        this.perches.setXYZ(i, foot?.[0] ?? 0, foot?.[1] ?? 0, swing * one.held);
      });
      butterflies.count = this.butterflies.all.length;
      butterflies.instanceMatrix.needsUpdate = this.wings.needsUpdate = this.perches.needsUpdate = true;
    }
    this.light(delta, camera, wind, state, close && !indoors ? much.seeds : 0, rows);
  }

  private show(i: number, bird: Flock["birds"][number]) {
    this.set(this.drawn.birds, i, bird, bird.size, bird.turn, -bird.climb - bird.folded * 0.35, bird.bank);
    this.strokes.setXYZ(i, bird.beat, bird.stroke, bird.folded);
  }

  private set(mesh: THREE.InstancedMesh, i: number, { x, y, z }: { x: number; y: number; z: number }, size: number, turn: number, lean: number, roll: number) {
    this.turned.setFromEuler(this.angles.set(lean, turn, roll));
    mesh.setMatrixAt(i, this.place.compose(this.spot.set(x, y, z), this.turned, this.scale.setScalar(Math.max(size, 0.00001))));
  }

  private light(delta: number, camera: THREE.PerspectiveCamera, wind: Wind, state: SkyState, amount: number, rows: number) {
    const { seeds } = this;
    if (!seeds) return;
    seeds.visible = amount > 0.02;
    if (!seeds.visible) return;
    const { uniforms } = seeds.material;
    uniforms.clock.value = (uniforms.clock.value + delta) % 3600;
    uniforms.amount.value = amount;
    uniforms.eye.value.copy(camera.position);
    camera.getWorldDirection(uniforms.look.value).setY(0);
    if (uniforms.look.value.lengthSq() > 1e-6) uniforms.look.value.normalize();
    uniforms.pixel.value = 1 / (camera.projectionMatrix.elements[5] * rows);
    uniforms.blow.value.copy(wind.direction.value).multiplyScalar(0.5 + wind.strength.value * 3);
    uniforms.sunWay.value.set(...state.lightDirection).normalize();
    uniforms.sunLight.value.setRGB(...state.light).multiplyScalar(state.lightIntensity * (1 - state.night));
    uniforms.skyLight.value.setRGB(...state.haze);
    this.suns.forEach(({ shadow }, i) => { uniforms[`shadow${i}`].value = shadow.map?.depthTexture ?? null; uniforms[`shadowPlace${i}`].value.copy(shadow.matrix); });
  }

  dispose() {
    this.group.removeFromParent();
    for (const mesh of Object.values(this.drawn)) { mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose(); mesh.dispose(); }
    this.seeds?.geometry.dispose();
    this.seeds?.material.dispose();
  }
}
