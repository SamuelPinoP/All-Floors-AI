import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { chance, movesOf, TIMING, torn, type Bolt } from "../../engine/spells";
import type { Cast, Happening } from "../../engine/fight";
import { STONE_NOISE } from "../foes/skin";
import type { Earth } from "./earth";
import type { Stage } from "./magic";
import { TRACE } from "./marks";
import { TILE } from "./motes";

const ROCK = new THREE.Color(0.225, 0.22, 0.21), SOIL = new THREE.Color(0.066, 0.050, 0.037), DUST = new THREE.Color(0.46, 0.40, 0.33), GRIT = new THREE.Color(0.15, 0.115, 0.085), UP = new THREE.Vector3(0, 1, 0);
const roll = (low: number, high: number) => low + Math.random() * (high - low);
const around = (radius: number) => new THREE.Vector3().randomDirection().multiplyScalar(radius * Math.cbrt(Math.random()));
const ease = (low: number, high: number, value: number) => THREE.MathUtils.smoothstep(value, low, high);
const spun = new THREE.Quaternion();

/** Smooth noise from 0 to 1. */
function noise(x: number, y: number, z: number, seed: number): number {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)], soft = (t: number) => t * t * (3 - 2 * t), [u, v, w] = [soft(x - i), soft(y - j), soft(z - k)];
  const corner = (a: number, b: number, c: number) => chance(i + a + (j + b) * 57, (k + c) * 31 + seed), line = (b: number, c: number) => corner(0, b, c) * (1 - u) + corner(1, b, c) * u;
  return (line(0, 0) * (1 - v) + line(1, 0) * v) * (1 - w) + (line(0, 1) * (1 - v) + line(1, 1) * v) * w;
}

/**
 * A piece of rock about one metre across: a ball with flat faces struck off it, the way rock breaks, with small pieces
 * missing along its edges. `worn` says how close a place is to an edge, from 0 to 1.
 */
export function boulder(seed: number, detail: number, faces = 15): THREE.BufferGeometry {
  const cuts = Array.from({ length: faces }, (_, i) => {
    const y = 1 - 2 * (i + 0.5) / faces, turn = i * 2.399963 + chance(i, seed) * 1.1, flat = Math.sqrt(1 - y * y);
    return { way: new THREE.Vector3(Math.cos(turn) * flat, y + (chance(i + 40, seed) - 0.5) * 0.6, Math.sin(turn) * flat).normalize(), far: 0.34 + 0.17 * chance(i + 80, seed) };
  });
  const ball = new THREE.IcosahedronGeometry(1, detail);
  ball.deleteAttribute("normal");
  ball.deleteAttribute("uv");
  const shape = mergeVertices(ball, 1e-3), at = shape.getAttribute("position"), worn = new Float32Array(at.count), way = new THREE.Vector3();
  for (let i = 0; i < at.count; i++) {
    way.fromBufferAttribute(at, i).normalize();
    let near = 9, next = 9, sum = 0;
    for (const cut of cuts) {
      const facing = cut.way.dot(way);
      if (facing < 0.05) continue;
      const far = cut.far / facing;
      sum += Math.exp(-30 * far);
      if (far < near) { next = near; near = far; } else if (far < next) next = far;
    }
    const edge = 1 - ease(0, 0.085, next - near), { x, y, z } = way, rough = noise(x * 4 + 9, y * 4 + 9, z * 4 + 9, seed) - 0.5, fine = noise(x * 11 + 20, y * 11 + 20, z * 11 + 20, seed + 5) - 0.5;
    const radius = Math.min(0.66, -Math.log(sum) / 30) * (1 + 0.05 * rough + 0.022 * fine) - edge * 0.045 * Math.max(0, rough + fine * 0.6) * 2;
    at.setXYZ(i, x * radius * 1.14, y * radius * 0.94, z * radius);
    worn[i] = edge;
  }
  shape.setAttribute("worn", new THREE.BufferAttribute(worn, 1));
  shape.computeVertexNormals();
  return shape;
}

/** What rock looks like close by: grains, layers, cracks, pale edges where it broke, and the earth that clings to it. */
function surface(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.93, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = `attribute vec2 rock;
      attribute float worn;
      varying vec3 vRock, vRockUp;
      varying vec2 vRockIs;
      varying mat3 vRockTurn;\n${shader.vertexShader}`.replace("#include <begin_vertex>", `#include <begin_vertex>
        // In metres, so a large rock has no larger grains than a small one.
        float rockBig = length(instanceMatrix[0].xyz);
        vRock = position * rockBig + rock.x * 37.0;
        vRockUp = normalize(normal);
        vRockIs = vec2(worn, rock.y);
        vRockTurn = normalMatrix * mat3(instanceMatrix) / rockBig;`);
    shader.fragmentShader = `varying vec3 vRock, vRockUp;
      varying vec2 vRockIs;
      varying mat3 vRockTurn;
      ${STONE_NOISE}
      float rockHigh(vec3 p) { return stoneNoise(p * 7.0) * 0.50 + stoneNoise(p * 19.0 + 7.0) * 0.30 + stoneNoise(p * 47.0 + 3.0) * 0.20; }
      float rockEarth = 0.0;\n${shader.fragmentShader}`
      .replace("#include <color_fragment>", `#include <color_fragment>
        // Turned, or the squares that the noise is made of would show.
        vec3 rockAt = mat3(0.36, 0.48, -0.80, -0.80, 0.60, 0.0, 0.48, 0.64, 0.60) * vRock;
        float rockBroad = stoneNoise(rockAt * 2.6), rockMid = stoneNoise(rockAt * 8.0 + 5.0), rockFine = stoneNoise(rockAt * 34.0), rockGrain = stoneNoise(rockAt * 120.0);
        float rockLayer = stoneNoise(vec3(rockAt.y * 7.0 + rockBroad * 4.0, rockAt.xz * 2.4));
        float rockCrack = 1.0 - smoothstep(0.0, 0.035, abs(stoneNoise(rockAt * 4.2 + 0.5 * rockMid + 40.0) - 0.5));
        diffuseColor.rgb *= (0.62 + 0.42 * rockBroad + 0.26 * (rockMid - 0.5) + 0.22 * (rockLayer - 0.5)) * (0.86 + 0.28 * rockFine) * (0.88 + 0.24 * rockGrain);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.08, 1.0, 0.91), smoothstep(0.5, 0.85, rockLayer) * 0.6);
        diffuseColor.rgb *= 1.0 + 0.42 * vRockIs.x * smoothstep(0.3, 0.7, rockMid);
        diffuseColor.rgb *= 1.0 - 0.62 * rockCrack * smoothstep(0.35, 0.6, rockBroad);
        // More of it under the rock and in its hollows.
        rockEarth = smoothstep(0.34, 0.78, vRockIs.y * 1.15 - 0.62 + 0.30 * rockMid + 0.20 * rockBroad + 0.34 * rockFine + 0.16 * rockGrain - 0.34 * vRockUp.y - 0.25 * vRockIs.x) * 0.92;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${SOIL.r}, ${SOIL.g}, ${SOIL.b}) * (0.55 + 0.7 * rockFine + 0.35 * rockGrain), rockEarth);`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor - 0.12 * rockGrain, 1.0, rockEarth);")
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        vec3 rockOut = normalize(vRockUp);
        float rockHere = rockHigh(rockAt), rockStep = 0.006;
        vec3 rockGrade = vec3(rockHigh(rockAt + vec3(rockStep, 0, 0)), rockHigh(rockAt + vec3(0, rockStep, 0)), rockHigh(rockAt + vec3(0, 0, rockStep))) - rockHere;
        rockGrade = (rockGrade * mat3(0.36, 0.48, -0.80, -0.80, 0.60, 0.0, 0.48, 0.64, 0.60)) / rockStep * mix(0.045, 0.085, rockEarth);
        // Further away than it can be seen, it would only flicker.
        rockGrade *= smoothstep(26.0, 6.0, length(vViewPosition));
        normal = normalize(vRockTurn * normalize(rockOut - (rockGrade - dot(rockGrade, rockOut) * rockOut)));`);
  };
  material.customProgramCacheKey = () => "spell-stone";
  return material;
}

/** One rock, or one piece of it. */
interface Piece { at: THREE.Vector3; turn: THREE.Quaternion; /** Metres across, and how much higher than wide. */ size: number; tall: number; seed: number; /** How much of it is earth, from 0 to 1. */ earth: number; colour: THREE.Color }
interface Loose { piece: Piece; speed: THREE.Vector3; axis: THREE.Vector3; turns: number; age: number; life: number; lies: boolean }

/** Many pieces of one shape, in one draw call. */
class Pieces extends THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> {
  private is: THREE.InstancedBufferAttribute;

  constructor(shape: THREE.BufferGeometry, material: THREE.MeshStandardMaterial, private most: number) {
    super(shape, material, most);
    this.is = new THREE.InstancedBufferAttribute(new Float32Array(most * 2), 2).setUsage(THREE.DynamicDrawUsage);
    shape.setAttribute("rock", this.is);
    this.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(most * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage);
    this.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.castShadow = this.receiveShadow = true;
    this.frustumCulled = false;
    this.show([]);
  }

  show(pieces: readonly Piece[]) {
    const shown = pieces.slice(-this.most), place = new THREE.Matrix4(), size = new THREE.Vector3();
    shown.forEach((piece, i) => {
      this.setMatrixAt(i, place.compose(piece.at, piece.turn, size.set(piece.size, piece.size * piece.tall, piece.size)));
      this.setColorAt(i, piece.colour);
      this.is.setXY(i, piece.seed, piece.earth);
    });
    this.count = shown.length;
    this.visible = shown.length > 0;
    if (shown.length) this.instanceMatrix.needsUpdate = this.instanceColor!.needsUpdate = this.is.needsUpdate = true;
  }
}

const ROCKS = 3, CHIPS = 2;
/** Where in its rise a rock comes free, as `torn` in `engine/spells.ts` has it. */
const FREE = 0.34;

/** What somebody colored the rocks in, as rock can have it. */
function tint(colour: string | null | undefined): THREE.Color {
  if (!colour) return ROCK.clone();
  const wanted = new THREE.Color(colour);
  return wanted.multiplyScalar(0.46).lerp(ROCK, 0.22);
}

/** How stone looks: rocks that tear out of the ground, hang in the air while earth falls from them, fly, and break into pieces that stay where they fall. */
export class Stone {
  /** Rock is part of the world itself: the sun lights it and it throws shadows. */
  readonly group = new THREE.Group();
  private rocks: Pieces[];
  private chips: Pieces[];
  private material = surface();
  private flying = new Map<Bolt, { piece: Piece; axis: THREE.Vector3; loose: boolean; falls: boolean; spike: boolean; crumbs: number; trail: number }>();
  private loose: Loose[][] = Array.from({ length: CHIPS }, () => []);

  constructor(private stage: Stage, private earth: Earth) {
    const { share } = stage, fine = share > 0.3;
    this.rocks = Array.from({ length: ROCKS }, (_, k) => new Pieces(boulder(k * 7 + 3, fine ? 11 : 5), this.material, 44));
    this.chips = Array.from({ length: CHIPS }, (_, k) => new Pieces(boulder(k * 5 + 31, fine ? 4 : 2, 10), this.material, Math.round(70 + 190 * share)));
    this.group.add(...this.rocks, ...this.chips);
  }

  get busy() { return this.flying.size > 0; }

  happen(event: Happening) {
    if (event.what === "forms") this.form(event.cast, event.bolt);
    else if (event.what === "leaves") this.leave(event.bolt);
    else if (event.what === "lands") this.land(event.cast, event.bolt);
    else if (event.what === "end") this.earth.thud({ at: this.ground(event.cast.goal[0], event.cast.goal[2]), hard: 0.35 });
  }

  private ground = (x: number, z: number) => new THREE.Vector3(x, this.stage.height(x, z), z);

  private form({ spell }: Cast, bolt: Bolt) {
    // Many share the room that a few large ones would take.
    const size = (0.56 + 0.36 * bolt.seed) * Math.min(1.7, Math.max(0.5, (6 / spell.count) ** 0.32)) * (spell.look?.size ?? 1), falls = spell.way === "fall", spike = movesOf(spell) === "rise";
    const piece: Piece = {
      at: new THREE.Vector3(...bolt.at), turn: new THREE.Quaternion().setFromAxisAngle(around(1).normalize(), bolt.seed * 6.28), size, tall: 1, seed: bolt.seed, earth: falls ? 0.1 : 0.66, colour: tint(spell.look?.color),
    };
    if (spike) { piece.tall = 2.3; piece.turn.setFromAxisAngle(new THREE.Vector3(roll(-1, 1), 0, roll(-1, 1)).normalize(), 0.16).multiply(spun.setFromAxisAngle(UP, bolt.seed * 6.28)); }
    this.flying.set(bolt, { piece, axis: around(1).normalize(), loose: false, falls, spike, crumbs: 0, trail: 0 });
    if (falls) return this.puff(piece.at, 5, size, 0.6);
    // The ground cracks before anything comes out of it.
    const at = this.ground(bolt.at[0], bolt.at[2]);
    this.stage.marks?.leave({ at, reach: 0.45 + size * 0.95, high: 0.7, spreads: 0.3, stays: 9, goes: 4, trace: TRACE.torn });
    this.puff(at, 3, size * 0.7, 0.5);
    this.grit(at, 8, 1.6);
  }

  /** Dust that hangs in the air for a moment. */
  private puff(at: THREE.Vector3, many: number, size: number, fast: number, thick = 0.2) {
    for (let i = 0; i < Math.ceil(many * (0.4 + 0.6 * this.stage.share)); i++) {
      this.stage.motes.put({ at: at.clone().add(around(size * 0.35)), speed: around(fast).add(new THREE.Vector3(0, fast * 0.35, 0)), size: roll(0.25, 0.5) * (0.5 + size), grows: roll(0.7, 1.5) * (0.5 + size * 0.5), life: roll(0.8, 1.9), colour: DUST, thick, drag: 2.6, turns: roll(-0.7, 0.7), fadeIn: 0.1 });
    }
  }

  private grit(at: THREE.Vector3, many: number, fast: number, way = UP) {
    const floor = this.stage.height(at.x, at.z);
    for (let i = 0; i < many * (0.35 + 0.65 * this.stage.share); i++) {
      this.stage.motes.put({ at: at.clone().add(around(0.18)), speed: around(fast * 0.7).addScaledVector(way, fast * roll(0.4, 1)), size: roll(0.018, 0.06), life: roll(0.5, 1.1), colour: GRIT, thick: 1, tile: TILE.drop, lift: -9.8, floor });
    }
  }

  /** Something falls off, bounces and stays. */
  private drop(from: Piece, at: THREE.Vector3, size: number, speed: THREE.Vector3, earth: number) {
    const k = Math.random() < 0.5 ? 0 : 1, all = this.loose[k];
    all.push({ piece: { ...from, at, size, tall: roll(0.7, 1), seed: Math.random(), earth, turn: new THREE.Quaternion().random() }, speed, axis: around(1).normalize(), turns: roll(4, 13), age: 0, life: roll(9, 14), lies: false });
    if (all.length > 70 + 190 * this.stage.share) all.shift();
  }

  /** It comes free: earth flies up with it. */
  private tear(piece: Piece, foot: THREE.Vector3) {
    const { share } = this.stage, { size } = piece;
    this.earth.thud({ at: foot, hard: Math.min(0.5, 0.14 + size * 0.2) });
    this.grit(foot, 26 * size, 3.4);
    for (let i = 0; i < Math.round((4 + 5 * size) * (0.4 + 0.6 * share)); i++) {
      const turn = roll(0, 6.28), out = size * roll(0.25, 0.5);
      this.drop(piece, foot.clone().add(new THREE.Vector3(Math.cos(turn) * out, 0.05, Math.sin(turn) * out)), size * roll(0.07, 0.2), new THREE.Vector3(Math.cos(turn) * roll(0.4, 1.5), roll(1.2, 3.1), Math.sin(turn) * roll(0.4, 1.5)), 1);
    }
  }

  private leave(bolt: Bolt) {
    const item = this.flying.get(bolt);
    if (!item) return;
    this.puff(item.piece.at, 4, item.piece.size, 0.9, 0.16);
    this.grit(item.piece.at, 8, 1.2, new THREE.Vector3(...bolt.way).negate());
  }

  /** It breaks where it hits. */
  private land(cast: Cast, bolt: Bolt) {
    const item = this.flying.get(bolt);
    this.flying.delete(bolt);
    if (!item) return;
    const { piece } = item, { size } = piece, { share, marks } = this.stage, at = new THREE.Vector3(...bolt.at), back = new THREE.Vector3(...bolt.way).negate(), few = Math.min(1, (14 / cast.spell.count) ** 0.5);
    if (item.spike) at.y += size * 0.5;
    const many = Math.max(4, Math.round((9 + 6 * bolt.seed) * (0.45 + 0.55 * share) * few));
    for (let i = 0; i < many; i++) {
      // Two or three large pieces, and ever more small ones.
      const big = size * (i < 2 ? roll(0.42, 0.58) : 0.13 + 0.27 * Math.random() ** 1.8), speed = back.clone().multiplyScalar(roll(0.3, 3.2)).add(around(2.6)).add(new THREE.Vector3(0, roll(0.6, 3), 0));
      this.drop(piece, at.clone().addScaledVector(back, size * 0.3).add(around(size * 0.3)), big, i < 2 ? speed.multiplyScalar(0.6) : speed, 0.25);
    }
    this.puff(at, 11 * few, size * 1.3, 2.4, 0.3);
    this.grit(at, 26 * few, 4.2, back);
    this.stage.shake(Math.min(0.5, 0.24 * size), at);
    if (cast.target) return;
    const floor = this.ground(at.x, at.z);
    marks?.leave({ at: floor, reach: 0.5 + size * 0.9, high: 0.7, spreads: 0.1, stays: 9, goes: 4, trace: TRACE.torn });
    this.earth.thud({ at: floor, hard: Math.min(0.7, 0.2 + size * 0.3) });
  }

  update(delta: number, casts: readonly Cast[]) {
    const shown: Piece[][] = this.rocks.map(() => []), { height, motes } = this.stage;
    for (const cast of casts) for (const bolt of cast.bolts) {
      const item = this.flying.get(bolt);
      if (!item) continue;
      const { piece } = item, flies = bolt.state === "flies", { grows } = TIMING.stone, share = (cast.time - bolt.born) / Math.max(0.01, Math.min(grows, bolt.leaves - bolt.born)), whole = piece.size;
      piece.at.set(...bolt.at);
      // Large ones lie deeper.
      if (!item.falls && !flies) piece.at.y -= (1 - torn(share)) * Math.max(0, whole * 0.55 - 0.3);
      if (!item.falls && !item.loose && share > FREE) { item.loose = true; this.tear(piece, this.ground(piece.at.x, piece.at.z)); }
      if (!item.spike && (flies || share > FREE || item.falls)) piece.turn.premultiply(spun.setFromAxisAngle(item.axis, delta * (flies ? 7.5 : 0.35 + 2.2 * Math.exp(-Math.max(0, share - FREE) * 4)) / Math.sqrt(Math.max(0.5, whole))));
      const grown = item.falls ? ease(0, 0.6, share) : 1;
      shown[bolt.index % ROCKS].push(grown < 1 ? { ...piece, size: whole * Math.max(0.01, grown) } : piece);
      if (flies) {
        if ((item.trail += delta * (cast.spell.look?.trail ?? 1)) > 0.03) {
          item.trail = 0;
          motes.put({ at: piece.at.clone().add(around(whole * 0.25)), speed: new THREE.Vector3(...bolt.way).multiplyScalar(roll(1, 4)).add(around(0.5)), size: 0.24 * (0.5 + whole), grows: 0.9, life: roll(0.4, 0.9), colour: DUST, thick: 0.15, drag: 2.4, turns: roll(-1, 1), fadeIn: 0.15 });
        }
      } else if (share > FREE && (item.crumbs += delta) > 0.035 + 0.05 * Math.max(0, share)) {
        // Earth keeps falling from it, less and less.
        item.crumbs = roll(0, 0.02);
        const from = piece.at.clone().add(new THREE.Vector3(roll(-0.35, 0.35) * whole, -whole * 0.3, roll(-0.35, 0.35) * whole));
        motes.put({ at: from, speed: new THREE.Vector3(roll(-0.2, 0.2), roll(-0.6, 0), roll(-0.2, 0.2)), size: roll(0.014, 0.05), life: 0.9, colour: GRIT, thick: 1, tile: TILE.drop, lift: -9.8, floor: height(from.x, from.z) });
        if (Math.random() < 0.3) motes.put({ at: from, speed: new THREE.Vector3(roll(-0.1, 0.1), roll(-0.7, -0.3), roll(-0.1, 0.1)), size: 0.16 + 0.15 * whole, grows: 0.4, life: roll(0.6, 1.2), colour: DUST, thick: 0.13, drag: 1, turns: roll(-0.6, 0.6), fadeIn: 0.25 });
      }
    }
    // A cast that was broken off takes its rocks along.
    for (const bolt of this.flying.keys()) if (!casts.some(({ bolts }) => bolts.includes(bolt))) this.flying.delete(bolt);
    this.rocks.forEach((rocks, i) => rocks.show(shown[i]));
    this.loose.forEach((all, k) => {
      for (let i = all.length - 1; i >= 0; i--) if ((all[i].age += delta) > all[i].life) all.splice(i, 1); else this.fall(all[i], delta);
      this.chips[k].show(all.map(({ piece }) => piece));
    });
  }

  /** One piece bounces, rolls and lies. In the end it sinks into the ground. */
  private fall(item: Loose, delta: number) {
    const { piece, speed } = item, half = piece.size * 0.3, floor = this.stage.height(piece.at.x, piece.at.z) + half;
    if (item.lies) {
      const sinks = ease(item.life - 1.4, item.life, item.age);
      piece.at.y = floor - sinks * piece.size;
      return;
    }
    speed.y -= 9.8 * delta;
    piece.at.addScaledVector(speed, delta);
    piece.turn.premultiply(spun.setFromAxisAngle(item.axis, item.turns * delta));
    if (piece.at.y > floor) return;
    piece.at.y = floor;
    if (speed.y < -1.6 && piece.size > 0.2) this.puff(piece.at, 2, piece.size * 0.6, 0.5, 0.12);
    speed.set(speed.x * 0.58, Math.abs(speed.y) * 0.26, speed.z * 0.58);
    item.turns *= 0.5;
    if (speed.lengthSq() < 0.12) item.lies = true;
  }

  dispose() {
    for (const pieces of [...this.rocks, ...this.chips]) { pieces.geometry.dispose(); pieces.dispose(); }
    this.material.dispose();
    this.group.removeFromParent();
  }
}
