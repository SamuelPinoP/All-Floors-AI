import * as THREE from "three";
import { ATTACKS, type Foe } from "../../engine/foes";
import { dyeOf, PLAIN } from "../magic/dye";
import type { Thud } from "../magic/earth";
import { feels } from "./skin";
import { CAPE, CLOAK, EYES, hand, HOOD, mask, NECK, RAGS, RING, sew, shard, SHOULDER, SLEEVE, STANDS } from "./wraithShape";

const mix = THREE.MathUtils.lerp, ease = (from: number, to: number, value: number) => THREE.MathUtils.smoothstep(value, from, to);

/** What the cloth does by itself: it trails behind, ripples, and falls in a heap once nobody wears it. */
const HANGS = `
  attribute vec3 hangs;
  uniform vec4 clothDrift;
  uniform vec3 clothEnd;
  uniform float clothTime;
  varying vec3 vHangs;
  float clothWave(float high, float own) { return sin(high * 4.1 + clothTime * 2.1 + own * 12.566) * 0.6 + sin(high * 8.7 - clothTime * 3.3 + own * 31.416) * 0.4; }
  vec3 clothAt(vec3 at, inout vec3 up) {
    float free = hangs.x * hangs.x, own = hangs.z, wild = 0.030 + 0.030 * clothDrift.w;
    vec2 out2 = normalize(at.xz + vec2(1e-4));
    at.xz -= clothDrift.xy * free;
    at.y += (dot(clothDrift.xy, clothDrift.xy) * 0.16 + clothDrift.z) * free;
    at.xz += out2 * clothWave(at.y, own) * free * wild;
    up.y -= (clothWave(at.y + 0.02, own) - clothWave(at.y - 0.02, own)) / 0.04 * free * wild;
    // All of it falls at once, and what has come down already lies in folds under the rest.
    float heap = clothEnd.y + 0.015 + 0.13 * abs(sin(own * 37.7 + hangs.x * 5.0)) * (1.15 - hangs.x), lies = smoothstep(0.0, 0.55, clothEnd.x - at.y + heap) * step(0.001, clothEnd.x);
    at.y = max(at.y - clothEnd.x, min(at.y, heap));
    at.xz *= 1.0 + 0.40 * lies * (0.6 + 0.4 * sin(own * 25.1));
    up = mix(up, vec3(up.x * 0.5, 1.0, up.z * 0.5), lies * 0.7);
    return at;
  }\n`;

interface Worn { clothDrift: { value: THREE.Vector4 }; clothEnd: { value: THREE.Vector3 }; clothTime: { value: number }; clothGlow: { value: THREE.Color } }

/** Cloth that moves by itself and has a frayed hem. `worn` is shared by everything that one wraith wears. */
function fabric(material: THREE.MeshStandardMaterial, worn: Worn) {
  const before = material.onBeforeCompile.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    Object.assign(shader.uniforms, worn);
    shader.vertexShader = HANGS + shader.vertexShader
      .replace("#include <beginnormal_vertex>", "#include <beginnormal_vertex>\n  vec3 clothUp = objectNormal, clothSpot = clothAt(position, clothUp);\n  objectNormal = normalize(clothUp);\n  vHangs = hangs;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n  transformed = clothSpot;");
    shader.fragmentShader = `varying vec3 vHangs;
      uniform vec3 clothEnd, clothGlow;
      float clothHash(vec2 p) { p = fract(p * vec2(0.1031, 0.1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
      float clothNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(clothHash(i), clothHash(i + vec2(1, 0)), f.x), mix(clothHash(i + vec2(0, 1)), clothHash(i + vec2(1, 1)), f.x), f.y); }\n` + shader.fragmentShader
      .replace("#include <color_fragment>", `#include <color_fragment>
        vec2 clothAt2 = vec2(vHangs.z * 90.0, vHangs.y * 34.0);
        float clothThread = clothNoise(vec2(vHangs.z * 420.0, vHangs.y * 5.0)), clothWorn = clothNoise(clothAt2 * 0.35) * 0.6 + clothNoise(clothAt2) * 0.4;
        // Single threads hang out of the hem, and moths have been at it.
        float clothEdge = vHangs.y - 0.085 * clothThread * clothThread - 0.03 * clothNoise(vec2(vHangs.z * 60.0, 3.0));
        if (clothEdge < 0.0 || (vHangs.y < 0.55 && clothNoise(clothAt2 * vec2(0.55, 0.42) + 17.0) > 0.86 + 0.25 * vHangs.y) || clothNoise(clothAt2 * 0.5 + 5.0) * 0.8 + clothThread * 0.2 < clothEnd.z) discard;
        diffuseColor.rgb *= 0.72 + 0.5 * clothWorn;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.7 + 0.012, smoothstep(0.17, 0.0, clothEdge) * (0.3 + 0.7 * clothThread));
        if (!gl_FrontFacing) diffuseColor.rgb *= 0.22;`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        totalEmissiveRadiance += clothGlow * smoothstep(0.22, 0.0, clothEdge) * (0.15 + 0.85 * clothThread) + clothGlow * 5.0 * smoothstep(0.05, 0.0, clothNoise(clothAt2 * 0.5 + 5.0) * 0.8 + clothThread * 0.2 - clothEnd.z) * step(0.01, clothEnd.z);`);
  };
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => `${key}-cloth`;
  return material;
}

/** The same cloth as the sun sees it. */
function shade(worn: Worn): THREE.MeshDepthMaterial {
  const material = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, worn);
    shader.vertexShader = HANGS + shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n  vec3 clothUp = vec3(0.0, 1.0, 0.0);\n  transformed = clothAt(position, clothUp);\n  vHangs = hangs;");
  };
  material.customProgramCacheKey = () => "foe-cloth-shade";
  return material;
}

/** The shapes are the same for every wraith, and made once. */
let shapes: ReturnType<typeof make> | null = null;
function make() {
  const left = hand(), sleeve = sew(SLEEVE);
  return {
    cloak: [sew(CLOAK), sew(CLOAK, 0.45)], rags: [sew(RAGS), sew(RAGS, 0.5)], cape: [sew(CAPE), sew(CAPE, 0.5)], hood: [sew(HOOD), sew(HOOD, 0.6)], sleeve, left, mask: mask(), shard: shard(),
    eye: new THREE.OctahedronGeometry(1, 2).applyMatrix4(new THREE.Matrix4().makeScale(0.029, 0.0068, 0.005)),
  };
}

/** One piece of iron that fell down. */
interface Dropped { at: THREE.Vector3; speed: THREE.Vector3; turn: THREE.Quaternion; axis: THREE.Vector3; turns: number; still: boolean }

/** One wraith on the screen: a torn cloak with nobody in it, a mask, two hands and a broken ring. Every pose is worked out from what the fight says. */
export class Wraith {
  readonly group = new THREE.Group();
  private body = new THREE.Group();
  private head = new THREE.Group();
  private arms: { L: THREE.Group; R: THREE.Group } = { L: new THREE.Group(), R: new THREE.Group() };
  private ring: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private pairs: [near: THREE.Mesh, far: THREE.Mesh][] = [];
  private looks: ReturnType<typeof feels>[] = [];
  private worn: Worn = { clothDrift: { value: new THREE.Vector4() }, clothEnd: { value: new THREE.Vector3(0, 0, -1) }, clothTime: { value: 0 }, clothGlow: { value: new THREE.Color() } };
  /** Its head and arms go down by themselves, so only the rest falls as cloth does. */
  private held: Worn = { ...this.worn, clothEnd: { value: new THREE.Vector3(0, 0, -1) } };
  private eyes = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true });
  private bones: THREE.MeshStandardMaterial;
  private shades: THREE.MeshDepthMaterial[];
  private glow: THREE.Color;
  private scale: number;
  private time = Math.random() * 20;
  private was = new THREE.Vector3(NaN);
  /** Its speed seen from itself, and how the cloth follows that. */
  private speed = new THREE.Vector2();
  private trails = new THREE.Vector2();
  private trailing = new THREE.Vector2();
  private lean = new THREE.Vector2();
  private leaning = new THREE.Vector2();
  private lit = 1;
  private spin = 0;
  private dropped: Dropped[] | null = null;
  /** Nothing of it is heavy but its iron. */
  thuds: Thud[] = [];

  constructor(readonly foe: Foe) {
    const made = shapes ??= make(), { worn } = this, colours = foe.home.asset?.materials, cloth = new THREE.Color(colours?.body || foe.home.color);
    this.glow = new THREE.Color(colours?.glow || foe.home.accent);
    this.scale = foe.tall / STANDS;
    this.shades = [shade(worn), shade(this.held)];
    const surface = (more: THREE.MeshStandardMaterialParameters) => { const look = feels(new THREE.MeshStandardMaterial({ vertexColors: true, ...more })); this.looks.push(look); return look.material; };
    const [wool, kept] = [worn, this.held].map((each) => fabric(surface({ color: cloth, roughness: 0.96, side: THREE.DoubleSide }), each)), rag = fabric(surface({ color: cloth.clone().lerp(new THREE.Color(0x0c0b0c), 0.55), roughness: 1, side: THREE.DoubleSide }), worn);
    this.bones = surface({ color: 0xb9ad95, roughness: 0.62 });
    const hang = (to: THREE.Object3D, [near, far]: readonly THREE.BufferGeometry[], material: THREE.Material, held = 0) => {
      const pair = [near, far].map((shape) => { const mesh = new THREE.Mesh(shape, material); mesh.castShadow = mesh.receiveShadow = true; mesh.customDepthMaterial = this.shades[held]; mesh.frustumCulled = false; to.add(mesh); return mesh; });
      this.pairs.push(pair as [THREE.Mesh, THREE.Mesh]);
    };
    hang(this.body, made.cloak, wool);
    hang(this.body, made.rags, rag);
    hang(this.body, made.cape, wool);
    hang(this.head, made.hood, kept, 1);
    this.head.position.set(0, NECK, 0.02);
    const face = new THREE.Mesh(made.mask, this.bones);
    face.castShadow = false;
    face.receiveShadow = true;
    this.head.add(face);
    for (const { x, y, turn } of EYES) {
      const eye = new THREE.Mesh(made.eye, this.eyes);
      eye.position.set(x, y + 0.255, 0.176);
      eye.rotation.z = turn;
      this.head.add(eye);
    }
    this.ring = new THREE.InstancedMesh(made.shard, surface({ vertexColors: false, color: 0x4a4d52, roughness: 0.42, metalness: 0.92, emissive: this.glow, emissiveIntensity: 0 }), RING.length);
    this.ring.castShadow = true;
    this.ring.frustumCulled = false;
    this.group.add(this.ring);
    for (const [side, arm] of Object.entries(this.arms)) {
      const sleeve = new THREE.Mesh(made.sleeve, kept), bones = new THREE.Mesh(made.left, this.bones);
      for (const mesh of [sleeve, bones]) { mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; }
      sleeve.customDepthMaterial = this.shades[1];
      arm.add(sleeve, bones);
      arm.position.set(...SHOULDER);
      if (side === "R") { arm.position.x *= -1; arm.scale.x = -1; }
      this.body.add(arm);
    }
    this.body.add(this.head);
    this.group.add(this.body);
    this.group.scale.setScalar(this.scale);
    this.update(0, new THREE.Vector3(), () => foe.y, 0);
  }

  get all(): THREE.Object3D[] { return [this.group]; }

  /** What a shard of ice stays in: its head, or what it wears. */
  nearest(at: THREE.Vector3): THREE.Object3D {
    return at.y > this.foe.y + this.foe.tall * 0.76 ? this.head : this.body;
  }

  /** How much of it is there, for one that a spell calls. */
  grown = 1;

  update(delta: number, eye: THREE.Vector3, ground: (x: number, z: number) => number, coarser: number) {
    this.group.scale.setScalar(this.scale * Math.max(0.001, this.grown));
    const { foe, group, body, worn } = this, far = eye.distanceTo(group.position) > (coarser ? 9 : 22);
    for (const [near, other] of this.pairs) { near.visible = !far; other.visible = far; }
    this.thuds = [];
    const cold = foe.frozen > 0 ? 1 : foe.chill * 0.72;
    for (const look of this.looks) {
      look.frost.value += (cold - look.frost.value) * (1 - Math.exp(-delta * (cold > look.frost.value ? 7 : 1.6)));
      look.soot.value += (foe.charred - look.soot.value) * (1 - Math.exp(-delta * 6));
      look.time.value += delta;
      for (const [part, spell] of [[look.ice, foe.iced], [look.fire, foe.lit]] as const) { const { turn, full, bright } = spell ? dyeOf(spell) : PLAIN; part.value.set(turn, full, bright); }
    }
    this.follow(delta);
    if (foe.beaten) return this.ends(delta, ground);
    this.lit += ((foe.blind || foe.sleeps ? 0.02 : 1) * (1 - 0.8 * (foe.frozen > 0 ? 1 : 0)) - this.lit) * (1 - Math.exp(-delta * 5));
    group.position.set(foe.x, foe.y, foe.z);
    group.rotation.y = foe.turn;
    if (foe.frozen > 0) {
      body.rotation.z = foe.frozen < 0.7 ? Math.sin(this.time * 60 + foe.frozen * 90) * 0.012 * (1 - foe.frozen / 0.7) : 0;
      return this.shine(0);
    }
    this.time += delta * (1 - foe.chill * 0.5);
    this.pose(delta);
    if (foe.stunned > 0) {
      const hard = 0.04 * Math.min(1, foe.stunned * 2);
      for (const [i, part] of [body, this.head, this.arms.L, this.arms.R].entries()) part.rotation.z += Math.sin(this.time * (67 + i * 11) + i) * hard;
    }
    worn.clothTime.value = this.time;
  }

  /** The cloth is slower than whoever wears it. */
  private follow(delta: number) {
    const { foe, was, speed, trails, trailing, lean, leaning } = this;
    leaning.x += foe.shaken.x * 2.4; leaning.y += foe.shaken.z * 2.4;
    foe.shaken.x = foe.shaken.z = 0;
    if (delta > 0 && Number.isFinite(was.x)) {
      const x = (foe.x - was.x) / delta, z = (foe.z - was.z) / delta, sin = Math.sin(foe.turn), cos = Math.cos(foe.turn), fast = Math.hypot(x, z), most = fast > 9 ? 9 / fast : 1;
      speed.lerp(new THREE.Vector2(x * cos - z * sin, x * sin + z * cos).multiplyScalar(most / this.scale), 1 - Math.exp(-delta * 9));
    }
    was.set(foe.x, foe.y, foe.z);
    const steps = Math.max(1, Math.ceil(delta / 0.016)), dt = delta / steps;
    for (let i = 0; i < steps; i++) {
      trailing.addScaledVector(trails.clone().sub(speed.clone().multiplyScalar(0.20)), -46 * dt).multiplyScalar(Math.exp(-dt * 5.5));
      trails.addScaledVector(trailing, dt);
      leaning.addScaledVector(lean, -130 * dt).multiplyScalar(Math.exp(-dt * 8));
      lean.addScaledVector(leaning, dt);
    }
    trails.clampLength(0, 1.1);
    lean.clampLength(0, 0.45);
    // A hit throws the cloth about as well.
    this.worn.clothDrift.value.set(trails.x, trails.y, 0, Math.min(3, speed.length() * 0.5 + leaning.length() * 0.5));
  }

  private pose(delta: number) {
    const { foe, body, head, arms, time, lean, speed } = this, cos = Math.cos(foe.turn), sin = Math.sin(foe.turn), pushed = { ahead: lean.x * sin + lean.y * cos, side: lean.x * cos - lean.y * sin };
    const { how } = foe.attack, { lands, over } = ATTACKS[how], t = foe.doing === "strike" ? foe.since : -1, casts = how === "cast" || how === "throw";
    // It gathers, holds and lets go.
    const up = t < 0 ? 0 : ease(0, lands * 0.8, t) * (1 - ease(lands * 0.92, lands * 1.12, t)), out = t < 0 ? 0 : ease(lands * 0.92, lands * 1.12, t) * (1 - ease(lands * 1.3, over, t)), breath = Math.sin(time * 1.15);
    body.position.y = breath * 0.045 + up * 0.10 - out * 0.05;
    body.rotation.set(THREE.MathUtils.clamp(speed.y * 0.065, -0.25, 0.35) + pushed.ahead * 0.9 - up * 0.14 + out * 0.20, 0, THREE.MathUtils.clamp(-speed.x * 0.05, -0.22, 0.22) - pushed.side * 0.9 + Math.sin(time * 0.7) * 0.02);
    head.rotation.set(-body.rotation.x * 0.7 + Math.sin(time * 0.53) * 0.05 + pushed.ahead * 0.5 - up * 0.12 + out * 0.12, foe.awake ? 0 : Math.sin(time * 0.37) * 0.45, -body.rotation.z * 0.6 + Math.sin(time * 0.41) * 0.07 + pushed.side * 0.4);
    for (const [side, arm] of [[1, arms.L], [-1, arms.R]] as const) {
      const own = Math.sin(time * 0.9 + side * 0.8), rest = foe.awake ? 0.42 : 0.16;
      // A spell takes both hands, a blow sweeps one of them across.
      const lift = casts ? up * 1.75 + out * 1.20 : side < 0 ? up * 2.3 + out * 0.9 : up * 0.5 + out * 0.3, open = casts ? up * 0.55 - out * 0.12 : side < 0 ? up * 0.6 - out * 0.5 : 0.1 * up;
      arm.rotation.set(-(rest + own * 0.06 + lift) + speed.y * 0.05 + Math.abs(pushed.ahead) * -0.7, side * (-0.10 - out * (casts ? 0.25 : 0)), side * (0.14 + 0.04 * own + open + Math.abs(pushed.side) * 0.5));
    }
    this.spin += delta * (0.22 + 5.5 * up + 2.5 * out);
    const wide = 1 + 0.16 * up + 0.35 * out, place = new THREE.Matrix4(), turn = new THREE.Quaternion(), axis = new THREE.Vector3(0, 0, 1), at = new THREE.Vector3(), size = new THREE.Vector3();
    head.updateMatrix(); body.updateMatrix();
    const from = body.matrix.clone().multiply(head.matrix);
    RING.forEach((piece, i) => {
      // While it casts, the whole ring turns. Otherwise each piece only drifts about its place.
      const a = this.spin * (up + out > 0.01 ? 1 : 0.0), x = piece.x * wide, y = (piece.y - 0.27) * wide;
      at.set(x * Math.cos(a) - y * Math.sin(a), 0.27 + x * Math.sin(a) + y * Math.cos(a), piece.z + Math.sin(time * 0.8 + i * 1.7) * 0.014);
      turn.setFromAxisAngle(axis, piece.turn + a + Math.sin(time * 0.6 + i * 2.1) * 0.09);
      this.ring.setMatrixAt(i, place.compose(at, turn, size.setScalar(piece.size)).premultiply(from));
    });
    if (up + out < 0.01) this.spin = 0;
    this.ring.instanceMatrix.needsUpdate = true;
    this.shine(up + out * 0.6);
  }

  /** How bright its eyes, its hem and its ring are. */
  private shine(cast: number) {
    const pulse = 0.85 + 0.15 * Math.sin(this.time * 2.3), { lit } = this;
    this.eyes.color.copy(this.glow).multiplyScalar((1.5 + 3 * cast) * pulse * lit);
    this.worn.clothGlow.value.copy(this.glow).multiplyScalar((0.05 + 0.22 * cast) * pulse * lit);
    this.ring.material.emissiveIntensity = (0.05 + 2.4 * cast) * pulse * lit;
  }

  /** Nobody is in it any more: the iron drops, and the cloth sinks and is eaten away. */
  private ends(delta: number, ground: (x: number, z: number) => number) {
    const { foe, group, body, head, worn, scale } = this, t = foe.since;
    if (!this.dropped) {
      group.updateMatrixWorld(true);
      const place = new THREE.Matrix4(), push = new THREE.Vector3(foe.push.x, 0, foe.push.z).clampLength(0, 2.4);
      this.dropped = RING.map((_, i) => {
        this.ring.getMatrixAt(i, place);
        const at = new THREE.Vector3(), turn = new THREE.Quaternion();
        place.premultiply(group.matrixWorld).decompose(at, turn, new THREE.Vector3());
        return { at, turn, speed: new THREE.Vector3(Math.random() - 0.5, Math.random() * 1.8, Math.random() - 0.5).multiplyScalar(1.6).add(push), axis: new THREE.Vector3().randomDirection(), turns: 3 + Math.random() * 7, still: false };
      });
    }
    const low = (ground(foe.x, foe.z) - foe.y) / scale - body.position.y;
    group.position.set(foe.x, foe.y, foe.z);
    const fell = Math.min(1, (t / 0.85) ** 2), eaten = mix(-0.05, 0.9, ease(2.4, 6.2, t));
    worn.clothEnd.value.set(Math.max(0.002, fell * 2.3), low, eaten);
    this.held.clothEnd.value.z = eaten;
    // What is mostly holes throws no shade.
    if (eaten > 0.42) for (const mesh of this.pairs.flat()) mesh.castShadow = false;
    worn.clothTime.value = this.time += delta * 0.4;
    body.rotation.x *= Math.exp(-delta * 4); body.rotation.z *= Math.exp(-delta * 4);
    // The mask goes down with the hood and comes to lie on it, looking up.
    head.position.y = mix(NECK, low + 0.08, fell);
    head.rotation.set(mix(head.rotation.x, -1.35, fell), head.rotation.y, head.rotation.z);
    // What the cloth leaves behind crumbles in the end.
    const gone = 1 - ease(5.2, 6.4, t) * 0.98;
    for (const arm of Object.values(this.arms)) { arm.position.y = mix(SHOULDER[1], low + 0.16, fell); arm.rotation.x = mix(arm.rotation.x, -1.42, 1 - Math.exp(-delta * 5)); arm.scale.y = arm.scale.z = gone; arm.scale.x = Math.sign(arm.scale.x) * gone; }
    head.scale.setScalar(gone);
    this.lit = Math.exp(-t * 2.2);
    this.shine(0);
    this.worn.clothGlow.value.copy(this.glow).multiplyScalar(0.10 * ease(2.2, 3, t));
    const back = group.matrixWorld.clone().invert(), place = new THREE.Matrix4(), sink = ease(4.6, 6.6, t) * 0.3;
    this.dropped.forEach((piece, i) => {
      if (!piece.still) {
        piece.speed.y -= 9.8 * delta;
        piece.at.addScaledVector(piece.speed, delta);
        piece.turn.premultiply(new THREE.Quaternion().setFromAxisAngle(piece.axis, piece.turns * delta));
        const floor = ground(piece.at.x, piece.at.z) + 0.03 * scale;
        if (piece.at.y < floor) {
          piece.at.y = floor;
          if (piece.speed.y < -2) this.thuds.push({ at: piece.at.clone(), hard: 0.06 });
          piece.speed.set(piece.speed.x * 0.5, piece.speed.y < -1.4 ? piece.speed.y * -0.3 : 0, piece.speed.z * 0.5);
          piece.turns *= 0.4;
          // It comes to rest on its flat side.
          if (piece.speed.length() < 0.3) { piece.still = true; piece.turn.setFromEuler(new THREE.Euler(Math.PI / 2, 0, piece.turns * 9)); }
        }
      }
      place.compose(piece.at.clone().setY(piece.at.y - sink), piece.turn, new THREE.Vector3().setScalar(RING[i].size * scale)).premultiply(back);
      this.ring.setMatrixAt(i, place);
    });
    this.ring.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.group.removeFromParent();
    for (const { material } of this.looks) material.dispose();
    this.ring.dispose();
    this.eyes.dispose();
    for (const each of this.shades) each.dispose();
  }
}
