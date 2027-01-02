import * as THREE from "three";
import { DYED, dyed, PLAIN, type Dye } from "./dye";
import { AROUND, type Around } from "./light";

/** What a mote looks like: one of the drawings in the picture below. */
export const TILE = { smoke: 0, glint: 4, flake: 5, drop: 6, glow: 7 } as const;

/** Something small in the air: a puff of mist, a spark, a flake. */
export interface Mote {
  at: THREE.Vector3;
  speed: THREE.Vector3;
  /** Metres across at first, and how many more each second. */
  size: number;
  grows: number;
  life: number;
  /** Seconds since it came. */
  age: number;
  colour: THREE.Color;
  /** How much it hides, at most. */
  thick: number;
  /** 0 hides what is behind it, 1 only adds light. */
  shines: number;
  tile: number;
  spin: number;
  turns: number;
  /** How quickly the air stops it, and how it's pulled up or down. */
  drag: number;
  lift: number;
  /** How long it's drawn out along its way, in seconds of its speed. */
  streak: number;
  /** How hot it is at first. Hot smoke is a flame, which cools down to smoke while it lives. */
  heat: number;
  /** How quickly it comes, as a share of its life. */
  fadeIn: number;
  /** The ground it doesn't fall through, or null. */
  floor: number | null;
  /** What its light is dyed in. */
  dye: Dye;
}

const VERTEX = `
  attribute vec4 place, colour, kind;
  attribute vec3 way, dye;
  attribute float warm;
  varying float vWarm;
  flat varying vec3 vDye;
  varying vec2 vUv, vBody;
  varying vec4 vColour;
  varying vec4 vKind;
  varying float vAway;
  varying mat2 vTurn;
  void main() {
    vec4 middle = viewMatrix * vec4(place.xyz, 1.0);
    float c = cos(kind.y), s = sin(kind.y);
    vec2 corner = position.xy;
    vBody = corner * 2.0;
    vec3 run = mat3(viewMatrix) * way;
    float far = length(run.xy);
    if (far > 1e-4) {
      // Drawn out along its way over the screen.
      vec2 along = run.xy / far;
      middle.xy += (along * corner.y * (place.w + far) + vec2(along.y, -along.x) * corner.x * place.w);
      vTurn = mat2(1.0);
    } else {
      vTurn = mat2(c, s, -s, c);
      middle.xy += vTurn * corner * place.w;
    }
    vUv = (vec2(mod(kind.x, 4.0), floor(kind.x / 4.0)) + corner * 0.98 + 0.5) / vec2(4.0, 2.0);
    vColour = colour;
    vKind = kind;
    vWarm = warm;
    vDye = dye;
    vAway = -middle.z;
    gl_Position = projectionMatrix * middle;
  }`;

const FRAGMENT = `
  ${AROUND}
  ${DYED}
  uniform sampler2D drawings;
  flat varying vec3 vDye;
  varying vec2 vUv, vBody;
  varying vec4 vColour, vKind;
  varying float vAway, vWarm;
  varying mat2 vTurn;
  void main() {
    vec4 drawn = texture2D(drawings, vUv);
    float soft = vKind.z, thick, reach = 1.0;
    vec3 colour = vColour.rgb;
    if (vKind.x < 3.5) {
      // A puff thins out from its edges, in wisps. Another puff's drawing, turned and larger, pushes the edge in and out, or every puff would be round.
      float finer = texture2D(drawings, (vec2(mod(vKind.x + 2.0, 4.0), 0.0) + vec2(-vBody.y, vBody.x) * 0.27 + 0.5) / vec2(4.0, 2.0)).r, hot = min(1.0, vWarm);
      float body = (drawn.r * 0.78 + finer * 0.24) * smoothstep(1.0, 0.42, length(vBody) + (0.52 - finer) * mix(0.35, 0.85, hot));
      thick = smoothstep(soft, soft + mix(0.55, 0.46, min(1.0, vWarm)), body) * vColour.a;
      vec3 bulge = normalize(vec3(vTurn * ((drawn.gb - 0.5) * 2.4), 0.75)), sun = normalize((viewMatrix * vec4(sunWay, 0.0)).xyz);
      float lit = 0.5 + 0.5 * dot(bulge, sun), through = pow(max(0.0, dot(sun, vec3(0.0, 0.0, -1.0))), 3.0);
      colour *= sunLight * (0.05 + 0.24 * lit + 0.30 * through * (1.0 - thick)) + skyLight * (0.62 + 0.30 * bulge.y);
      if (vWarm > 0.001) {
        // Fire is hottest in its middle. Where it is hot it shines, and it hides more the colder it gets.
        // The side that is torn open shows more of what burns inside.
        float torn = 0.72 + 0.28 * dot(normalize(bulge.xy + 0.001), vec2(0.6, 0.8));
        float heat = vWarm * torn * (0.40 + 0.60 * smoothstep(soft, soft + 0.62, body));
        colour = colour * (1.0 - 0.7 * min(1.0, vWarm)) + dyed(burning(heat), vDye);
        thick = min(1.0, thick * (0.62 + 0.38 * hot) * (1.0 + 0.9 * vWarm * thick));
      }
      reach = 0.45;
    } else thick = drawn.r * vColour.a;
    #ifdef PICTURE
      float gap = farAt(gl_FragCoord.xy / screen) - vAway;
      thick *= clamp(gap / reach, 0.0, 1.0);
    #endif
    // Nothing fills the whole view when it drifts past the eye.
    thick *= smoothstep(0.25, 1.1, vAway);
    if (thick < 0.002) discard;
    #ifdef PICTURE
      gl_FragColor = vec4(colour * thick, thick * (1.0 - vKind.w));
    #else
      // The colour goes to the screen as it is, so it has to be ready before it's thinned out.
      gl_FragColor = vec4(colour, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      gl_FragColor = vec4(gl_FragColor.rgb * thick, thick * (1.0 - vKind.w));
    #endif
  }`;

let drawings: THREE.DataTexture | null = null;

/** Four puffs of mist, a star of light, a snowflake, a drop and a soft glow, all drawn here. */
function draw(): THREE.DataTexture {
  if (drawings) return drawings;
  const side = 128, wide = side * 4, data = new Uint8Array(wide * side * 2 * 4);
  const hash = (x: number, y: number, k: number) => { const v = Math.sin(x * 127.1 + y * 311.7 + k * 74.7) * 43758.5453; return v - Math.floor(v); };
  const smooth = (x: number, y: number, k: number) => {
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    return (hash(ix, iy, k) * (1 - u) + hash(ix + 1, iy, k) * u) * (1 - v) + (hash(ix, iy + 1, k) * (1 - u) + hash(ix + 1, iy + 1, k) * u) * v;
  };
  const cloud = (x: number, y: number, k: number) => {
    let sum = 0, weight = 0.5, scale = 2.6;
    const bx = smooth(x * 2.2 + 9, y * 2.2, k + 5) - 0.5, by = smooth(x * 2.2, y * 2.2 + 9, k + 6) - 0.5;
    for (let i = 0; i < 5; i++) { sum += weight * smooth((x + bx * 0.5) * scale + i * 3.1, (y + by * 0.5) * scale + i * 7.7, k + i); weight *= 0.52; scale *= 2.03; }
    return sum;
  };
  const puffs = Array.from({ length: 4 }, (_, k) => {
    const height = new Float32Array(side * side);
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
      const px = (x + 0.5) / side * 2 - 1, py = (y + 0.5) / side * 2 - 1, far = Math.hypot(px, py);
      height[y * side + x] = Math.max(0, Math.min(1, (cloud(px, py, k * 13 + 2) * 1.55 - 0.18) * Math.max(0, 1 - far ** 1.7) * 1.35));
    }
    return height;
  });
  for (let tile = 0; tile < 8; tile++) for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const i = ((Math.floor(tile / 4) * side + y) * wide + (tile % 4) * side + x) * 4, px = (x + 0.5) / side * 2 - 1, py = (y + 0.5) / side * 2 - 1, far = Math.hypot(px, py);
    let value: number, gx = 0, gy = 0;
    if (tile < 4) {
      const h = puffs[tile], at = (ax: number, ay: number) => h[Math.min(side - 1, Math.max(0, ay)) * side + Math.min(side - 1, Math.max(0, ax))];
      value = at(x, y);
      gx = (at(x - 3, y) - at(x + 3, y)) * 1.5;
      gy = (at(x, y - 3) - at(x, y + 3)) * 1.5;
    } else if (tile === TILE.glint) value = Math.max(0, 1 - far) ** 2 * (Math.exp(-Math.abs(px) * 26) + Math.exp(-Math.abs(py) * 26) + 0.5 * Math.exp(-far * 9));
    else if (tile === TILE.flake) {
      // Six arms with side branches.
      const turn = Math.atan2(py, px) / (Math.PI / 3), arm = Math.abs(turn - Math.round(turn)) * (Math.PI / 3) * far, along = far * 7 % 1;
      value = far < 0.92 ? Math.max(Math.exp(-((arm * 26) ** 2)), Math.exp(-(((arm - (1 - along) * 0.10) * 34) ** 2)) * (far > 0.2 ? 0.7 : 0), Math.exp(-((far * 9) ** 2))) : 0;
    } else if (tile === TILE.drop) value = Math.max(0, 1 - Math.abs(px) * 1.05) ** 2.4 * Math.max(0, 1 - Math.abs(py)) ** 0.8;
    else value = Math.max(0, 1 - far) ** 2.2;
    data[i] = Math.min(255, value * 255);
    data[i + 1] = Math.min(255, Math.max(0, gx * 127 + 128));
    data[i + 2] = Math.min(255, Math.max(0, gy * 127 + 128));
    data[i + 3] = 255;
  }
  drawings = new THREE.DataTexture(data, wide, side * 2);
  drawings.magFilter = THREE.LinearFilter;
  drawings.minFilter = THREE.LinearMipmapLinearFilter;
  drawings.generateMipmaps = true;
  drawings.needsUpdate = true;
  return drawings;
}

const eyeWay = new THREE.Vector3(), glowing = new THREE.Vector3();

/** All motes of all effects, drawn in one go, the furthest first. */
export class Motes extends THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> {
  readonly all: Mote[] = [];
  private place: THREE.InstancedBufferAttribute;
  private colour: THREE.InstancedBufferAttribute;
  private kind: THREE.InstancedBufferAttribute;
  private way: THREE.InstancedBufferAttribute;
  private warm: THREE.InstancedBufferAttribute;
  private dyes: THREE.InstancedBufferAttribute;
  /** What everything that comes now is dyed in. */
  dye: Dye = PLAIN;

  constructor(private most: number, private around: Around, pictured: boolean) {
    const geometry = new THREE.InstancedBufferGeometry(), make = (size: number) => new THREE.InstancedBufferAttribute(new Float32Array(most * size), size).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    super(geometry, new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { ...around, drawings: { value: draw() } }, defines: pictured ? { PICTURE: "" } : {},
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }));
    this.place = make(4); this.colour = make(4); this.kind = make(4); this.way = make(3); this.warm = make(1); this.dyes = make(3);
    for (const [name, attribute] of Object.entries({ place: this.place, colour: this.colour, kind: this.kind, way: this.way, warm: this.warm, dye: this.dyes })) geometry.setAttribute(name, attribute);
    geometry.instanceCount = 0;
    this.frustumCulled = false;
    this.renderOrder = 10;
  }

  /** Puts one in the air. When there are too many, the one that is nearly over makes room. */
  put(mote: Partial<Mote> & Pick<Mote, "at" | "size" | "life">) {
    const full: Mote = {
      speed: new THREE.Vector3(), grows: 0, age: 0, colour: new THREE.Color(1, 1, 1), thick: 1, shines: 0, tile: Math.floor(Math.random() * 4), spin: Math.random() * 6.28, turns: 0,
      drag: 0, lift: 0, streak: 0, heat: 0, fadeIn: 0.12, floor: null, dye: this.dye, ...mote,
    };
    // Mist takes on a little of the colour, but it doesn't shine by itself.
    if (this.dye !== PLAIN) full.colour = dyed(full.colour, full.shines ? this.dye : { ...this.dye, full: Math.min(1.2, this.dye.full), bright: 1 });
    if (this.all.length < this.most) { this.all.push(full); return; }
    let oldest = 0;
    for (let i = 1; i < this.all.length; i++) if (this.all[i].age / this.all[i].life > this.all[oldest].age / this.all[oldest].life) oldest = i;
    this.all[oldest] = full;
  }

  update(delta: number, eye: THREE.Vector3, wind: THREE.Vector3) {
    const { all } = this;
    for (let i = all.length - 1; i >= 0; i--) {
      const mote = all[i];
      if ((mote.age += delta) >= mote.life) { all[i] = all[all.length - 1]; all.pop(); continue; }
      const slow = Math.exp(-delta * mote.drag);
      mote.speed.multiplyScalar(slow);
      mote.speed.y += mote.lift * delta;
      if (mote.tile < 4) mote.speed.addScaledVector(wind, (1 - slow) * 0.5);
      mote.at.addScaledVector(mote.speed, delta);
      if (mote.floor !== null && mote.at.y < mote.floor) { mote.at.y = mote.floor; mote.speed.multiplyScalar(0.3); mote.speed.y = Math.abs(mote.speed.y) * 0.3; }
      mote.size += mote.grows * delta;
      mote.grows *= Math.exp(-delta * 1.1);
      mote.spin += mote.turns * delta;
    }
    all.sort((a, b) => b.at.distanceToSquared(eye) - a.at.distanceToSquared(eye));
    const { place, colour, kind, way, warm, dyes, around: { glowAt, glowLight } } = this;
    all.forEach((mote, i) => {
      const share = mote.age / mote.life, come = Math.min(1, share / Math.max(0.001, mote.fadeIn)), go = 1 - Math.max(0, (share - 0.45) / 0.55) ** 1.6;
      place.setXYZW(i, mote.at.x, mote.at.y, mote.at.z, mote.size);
      let { r, g, b } = mote.colour;
      if (mote.tile < 4) for (let k = 0; k < 2; k++) {
        // Mist near a light of the spell glows with it.
        const near = (1 - Math.min(1, mote.heat)) * 0.4 / (0.6 + glowing.copy(glowAt.value[k]).sub(mote.at).lengthSq());
        r += glowLight.value[k].r * near; g += glowLight.value[k].g * near; b += glowLight.value[k].b * near;
      }
      colour.setXYZW(i, r, g, b, mote.thick * come * go);
      kind.setXYZW(i, mote.tile, mote.spin, 0.05 + share * 0.42, mote.shines);
      warm.setX(i, mote.heat * Math.max(0, 1 - share * 1.35) ** 0.8);
      eyeWay.copy(mote.speed).multiplyScalar(mote.streak);
      way.setXYZ(i, eyeWay.x, eyeWay.y, eyeWay.z);
      dyes.setXYZ(i, mote.dye.turn, mote.dye.full, mote.dye.bright);
    });
    for (const attribute of [place, colour, kind, way, warm, dyes]) attribute.needsUpdate = true;
    this.geometry.instanceCount = all.length;
    this.visible = all.length > 0;
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}
