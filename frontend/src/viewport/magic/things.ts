import * as THREE from "three";
import type { Cast, Happening } from "../../engine/fight";
import { Foe } from "../../engine/foes";
import { partsOf, type Bolt, type Spell } from "../../engine/spells";
import { living, objectOf, pointed, reachOf, THING, type Thing } from "../../engine/things";
import { resolveAsset } from "../assets";
import { Creature } from "../creatures/creature";
import { coatsOf, creatureModel } from "../creatures/den";
import { lookOf } from "../creatures/kinds";
import { creatureKey } from "../creatures/recipe";
import { Golem } from "../foes/golem";
import { Wraith } from "../foes/wraith";
import { openModel } from "../models/library";
import type { Earth } from "./earth";
import { Flames, type Ball } from "./flames";
import { tonesOf, type Tones } from "./ghost";
import type { Stage } from "./magic";
import { TRACE } from "./marks";
import type { Models } from "./models";
import { TILE } from "./motes";
import { ghostly, remade, wornBy, type Worn } from "./remade";
import { Topple } from "./topple";

const UP = new THREE.Vector3(0, 1, 0), DOWN = new THREE.Vector3(0, -1, 0);
const DUST = new THREE.Color(0.46, 0.40, 0.33), GOLD = new THREE.Color(3.2, 2.1, 0.75), FROST = new THREE.Color(0.9, 1.7, 2.3), EMBER = new THREE.Color(3.8, 1.15, 0.2), SMOKE = new THREE.Color(0.075, 0.066, 0.062), CHIP = new THREE.Color(0.30, 0.28, 0.26);
/** The light at the edges where it comes and goes, for each of what it can be made of. */
const EDGES = { itself: GOLD, ghost: new THREE.Color(0, 0, 0), ice: FROST, fire: new THREE.Color(4.6, 1.5, 0.25), stone: new THREE.Color(1.5, 0.62, 0.16) };
/** Seconds that it lies where it fell, that it stands out of the ground, and that it takes to go. */
const LIES = 2.4, STANDS = 1.5, GOES = 0.95;
const roll = (low: number, high: number) => low + Math.random() * (high - low);
const around = (radius: number) => new THREE.Vector3().randomDirection().multiplyScalar(radius * Math.cbrt(Math.random()));
const ease = (low: number, high: number, value: number) => THREE.MathUtils.smoothstep(value, low, high);
const spun = new THREE.Quaternion(), goal = new THREE.Quaternion(), spot = new THREE.Vector3(), box = new THREE.Vector3();

/** A body that moves by itself, with the enemy it takes itself for. */
interface Alive { one: Creature | Golem | Wraith; mask: Foe; flies: boolean }
interface Item {
  bolt: Bolt;
  spell: Spell;
  thing: Thing;
  /** Its middle is where this is. */
  root: THREE.Group;
  alive: Alive | null;
  worn: Worn;
  materials: THREE.Material[];
  /** What is drawn twice for a ghost: what the body shows, and its light. */
  twins: [THREE.Object3D, THREE.Object3D][];
  wheels: { part: THREE.Object3D; radius: number }[];
  at: THREE.Vector3;
  turn: THREE.Quaternion;
  axis: THREE.Vector3;
  long: number;
  /** Seconds since it hit, or -1. */
  hit: number;
  /** Seconds since it began to go, or -1. */
  goes: number;
  falls: Topple | null;
  stuck: { bone: THREE.Object3D; at: THREE.Matrix4 } | null;
  way: THREE.Vector3;
  speed: number;
  due: number;
  licks: Ball[];
}

/** Whether the body of something alive can fly. */
const winged = (thing: Thing) => thing.body.prop_kind === "wraith" || (thing.body.prop_kind === "creature" && lookOf(resolveAsset(objectOf(thing))).wings !== "none");

/** How a model looks that a spell sends: it comes out of thin air, falls, flies, breaks out of the ground or runs somebody over, lies there for a moment, and goes again. */
export class Things {
  /** What is as solid as the world: the sun lights it and it throws shadows. */
  readonly group = new THREE.Group();
  private items = new Map<Bolt, Item>();
  /** The bodies that are on their way, so that each is asked for once. */
  private coming = new Set<Bolt>();
  private flames: Flames | null = null;
  private tones: Tones = tonesOf();
  private gone = false;

  constructor(private stage: Stage, private earth: Earth, private models: Models | null) {}

  get busy() { return this.items.size > 0; }

  /** Brings what these spells send, so that it's there when they are cast. */
  async expect(spells: readonly Spell[]): Promise<void> {
    await Promise.all(spells.flatMap(partsOf).flatMap(({ thing }) => (thing ? [this.body(thing).catch(() => {})] : [])));
  }

  private body(thing: Thing): Promise<unknown> {
    const { prop_kind: kind } = thing.body;
    if (!living(thing)) return this.models?.get(thing) ?? Promise.reject(new Error("There is nobody here to draw it."));
    return kind === "creature" ? creatureModel(creatureKey(resolveAsset(objectOf(thing)))) : kind === "golem" ? openModel("props", "stone_golem") : Promise.resolve();
  }

  happen(event: Happening, cast: Cast | null) {
    if (!cast?.spell.thing) return;
    if (event.what === "forms") void this.make(cast, event.bolt);
    else if (event.what === "leaves") this.leave(event.bolt);
    else if (event.what === "lands") this.land(cast, event.bolt);
    else if (event.what === "rams") this.ram(event.bolt, event.foe);
  }

  private async make({ spell }: Cast, bolt: Bolt) {
    if (this.coming.has(bolt) || this.items.has(bolt)) return;
    this.coming.add(bolt);
    const thing = spell.thing!, long = Math.max(...thing.size), worn = wornBy(long, bolt.seed), root = new THREE.Group();
    worn.thingEdge.value.copy(EDGES[thing.shown]);
    const item: Item = {
      bolt, spell, thing, root, alive: null, worn, materials: [], twins: [], wheels: [], at: new THREE.Vector3(...bolt.at), turn: new THREE.Quaternion(), axis: around(1).normalize(), long, hit: -1, goes: -1, falls: null, stuck: null, way: new THREE.Vector3(...bolt.way), speed: 0, due: 0,
      licks: thing.shown === "fire" ? Array.from({ length: 9 }, (_, i) => ({ at: new THREE.Vector3(), reach: 0, back: new THREE.Vector3(), seed: i * 0.13 + Math.random(), power: 0 })) : [],
    };
    try {
      if (living(thing)) await this.quicken(item); else this.dress(item, await this.models!.get(thing));
    } catch { this.coming.delete(bolt); return; }
    this.coming.delete(bolt);
    // It may be over by the time that its model is here.
    if (this.gone || bolt.state === "landed") return this.drop(item);
    this.items.set(bolt, item);
    this.place(item, bolt.state !== "forms");
  }

  /** A copy of a model that was brought, at the size it's sent in. */
  private dress(item: Item, { group }: { group: THREE.Object3D }) {
    const { thing: { size, made = size, shown }, root, worn } = item, copy = group.clone(true), { stage } = this, own = new Map<THREE.Material, THREE.Material>();
    copy.scale.set(size[0] / made[0], size[1] / made[1], size[2] / made[2]);
    copy.position.y = -size[1] / 2;
    root.add(copy);
    const meshes: THREE.Mesh[] = [];
    copy.traverse((part) => { if (part instanceof THREE.Mesh) meshes.push(part); });
    for (const mesh of meshes) {
      mesh.frustumCulled = false;
      if (shown === "ghost") { this.haunt(item, mesh, mesh.parent!); continue; }
      const mine = (source: THREE.Material) => {
        const known = own.get(source);
        if (known) return known;
        const copy = remade(source.clone(), shown, worn);
        // A house stands on the ground in the world, so it has no underside. Thrown, it shows its floors from below.
        if (!copy.transparent && copy.side === THREE.FrontSide) copy.side = THREE.DoubleSide;
        own.set(source, copy);
        return copy;
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(mine) : mine(mesh.material);
      mesh.castShadow = mesh.receiveShadow = true;
    }
    item.materials.push(...own.values());
    copy.traverse((part) => {
      if (!/^Wheel_/.test(part.name)) return;
      const size2 = new THREE.Box3().setFromObject(part, true).getSize(new THREE.Vector3());
      item.wheels.push({ part, radius: Math.max(0.05, size2.y / 2) });
    });
    (shown === "ghost" ? stage.group : this.group).add(root);
  }

  /** Draws a part of it as a ghost does: once for its shape and once for its light. */
  private haunt(item: Item, mesh: THREE.Mesh, to: THREE.Object3D) {
    const source = [mesh.material].flat()[0] as THREE.Material, { around: light, pictured } = this.stage, surfaces = ghostly(source, mesh.geometry, item.worn, light, pictured, this.tones, item.spell.look?.bright ?? 1);
    item.materials.push(...surfaces);
    const twin = mesh.clone(false) as THREE.Mesh;
    if (mesh instanceof THREE.SkinnedMesh) { const other = twin as THREE.SkinnedMesh; other.bind(mesh.skeleton, mesh.bindMatrix); other.bindMode = mesh.bindMode; }
    mesh.material = surfaces[0];
    twin.material = surfaces[1];
    for (const [i, each] of [mesh, twin].entries()) { each.castShadow = each.receiveShadow = false; each.frustumCulled = false; each.renderOrder = -7 + i; }
    to.add(twin);
    item.twins.push([mesh, twin]);
  }

  /** A body of its own for something alive, with the enemy it takes itself for. */
  private async quicken(item: Item) {
    const { thing, worn } = item, home = { ...objectOf(thing), size: [...thing.size] as [number, number, number] }, { prop_kind: kind } = thing.body, flies = winged(thing), mask = new Foe({ moves: flies ? "fly" : "walk" }, home);
    mask.awake = true;
    let one: Creature | Golem | Wraith;
    if (kind === "golem") one = new Golem(await openModel("props", "stone_golem"), mask);
    else if (kind === "wraith") one = new Wraith(mask);
    else { const key = creatureKey(resolveAsset(home)), model = await creatureModel(key); one = new Creature(model, coatsOf(key, model), mask); worn.thingUnit.value = mask.tall / model.body.tall; }
    item.alive = { one, mask, flies };
    const ghost = thing.shown === "ghost" && kind !== "wraith", into = ghost ? this.stage.group : this.group, seen = new Set<THREE.Material>(), meshes: THREE.Mesh[] = [];
    into.add(...one.all);
    for (const part of one.all) part.traverse((each) => { if (each instanceof THREE.Mesh) meshes.push(each); });
    for (const mesh of meshes) {
      // Hair is only there on a skin of its own.
      if (thing.shown !== "itself" && mesh.geometry instanceof THREE.InstancedBufferGeometry) { mesh.layers.disableAll(); continue; }
      if (ghost) { this.haunt(item, mesh, into); continue; }
      for (const material of [mesh.material].flat() as THREE.Material[]) if (!seen.has(material)) { seen.add(material); remade(material, thing.shown, worn); }
    }
  }

  /** Where it is and how it's turned, as the fight has it. */
  private place(item: Item, at_once = false, delta = 0) {
    const { bolt, thing, at, turn, way, long } = item, { goes } = thing, before = at.clone();
    at.set(...bolt.at);
    way.set(...bolt.way);
    if (delta > 0) item.speed = before.distanceTo(at) / delta;
    const yaw = Math.atan2(way.x, way.z), flies = bolt.state === "flies";
    if (pointed(thing)) {
      // Point first. It hangs level beside the caster, and turns a little as it waits.
      goal.setFromUnitVectors(DOWN, goes === "throw" ? way : goes === "rise" ? DOWN.clone().negate() : DOWN);
      if (goes !== "rise") goal.multiply(spun.setFromAxisAngle(UP, this.stage.around.time.value * (flies ? 9 : 0.8) + bolt.seed * 6));
      if (at_once) turn.copy(goal); else turn.slerp(goal, 1 - Math.exp(-delta * 14));
      return;
    }
    if (goes === "drive") {
      const { height } = this.stage, half = thing.size[2] * 0.4, ahead = height(at.x + way.x * half, at.z + way.z * half), back = height(at.x - way.x * half, at.z - way.z * half), jump = item.alive || item.wheels.length ? 0.35 : 1, t = this.stage.around.time.value, fast = Math.min(1, item.speed / 9);
      goal.setFromAxisAngle(UP, yaw).multiply(spun.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.atan2(ahead - back, half * 2) - 0.05 * fast * jump * (1 + Math.sin(t * 13)))).multiply(spun.setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.045 * fast * jump * Math.sin(t * 17 + 1)));
      at.y = Math.max(at.y, (ahead + back) / 2 + thing.size[1] / 2) + Math.abs(Math.sin(t * 15)) * 0.05 * fast * jump;
      if (at_once) turn.copy(goal); else turn.slerp(goal, 1 - Math.exp(-delta * 16));
      return;
    }
    if (at_once || !flies && goes !== "fall" && !item.alive) turn.setFromAxisAngle(UP, yaw + (goes === "throw" && !flies ? Math.sin(this.stage.around.time.value * 0.9 + bolt.seed * 6) * 0.35 : 0));
    if (goes === "fall") {
      if (!flies) turn.setFromAxisAngle(UP, bolt.seed * 6.28).multiply(spun.setFromAxisAngle(item.axis, 0.08 + 0.08 * bolt.seed)); else if (long < 2.2) turn.premultiply(spun.setFromAxisAngle(item.axis, delta * 1.5 / long));
    } else if (goes === "throw" && flies) turn.premultiply(spun.setFromAxisAngle(spot.set(way.z, (bolt.seed - 0.5) * 0.9, -way.x).normalize(), delta * 7.5 / Math.sqrt(Math.max(0.6, long))));
  }

  private leave(bolt: Bolt) {
    const item = this.items.get(bolt);
    if (!item) return;
    const { thing, at, way, long } = item, back = way.clone().negate();
    if (thing.goes === "rise") {
      // The ground opens first.
      const foot = this.ground(bolt.at[0], bolt.at[2]), wide = reachOf(thing);
      this.stage.marks?.leave({ at: foot, reach: 0.5 + wide * 1.35, high: 0.7, spreads: 0.12, stays: 8, goes: 4, trace: TRACE.torn });
      this.earth.thud({ at: foot, hard: Math.min(1, 0.4 + wide * 0.25) });
      this.chips(foot, 0.4 + wide, 34, 5.5);
    } else if (thing.goes === "drive") {
      const foot = this.ground(at.x, at.z);
      for (let i = 0; i < 10; i++) this.puff(foot.clone().addScaledVector(back, thing.size[2] * 0.4).add(around(0.5)), back.clone().multiplyScalar(roll(1, 4)).add(around(0.6)), 0.5, 0.26);
    } else for (let i = 0; i < 6; i++) this.wisp(item, at.clone().add(around(long * 0.3)), back.clone().multiplyScalar(roll(0.5, 2.5)).add(around(0.6)));
  }

  private ground = (x: number, z: number) => new THREE.Vector3(x, this.stage.height(x, z), z);

  private puff(at: THREE.Vector3, speed: THREE.Vector3, size: number, thick = 0.2) {
    this.stage.motes.put({ at, speed, size: roll(0.5, 1) * size, grows: roll(0.8, 1.7) * (0.5 + size * 0.7), life: roll(0.8, 1.9), colour: DUST, thick, drag: 2.6, turns: roll(-0.7, 0.7), fadeIn: 0.1 });
  }

  /** Bits of the ground that jump and fall again. */
  private chips(at: THREE.Vector3, wide: number, many: number, fast: number, colour = CHIP) {
    for (let i = 0; i < many * (0.35 + 0.65 * this.stage.share); i++) {
      const turn = roll(0, 6.28), out = wide * roll(0.5, 1);
      this.stage.motes.put({ at: at.clone().add(new THREE.Vector3(Math.cos(turn) * out, 0.06, Math.sin(turn) * out)), speed: new THREE.Vector3(Math.cos(turn) * fast * roll(0.15, 0.6), fast * roll(0.35, 1), Math.sin(turn) * fast * roll(0.15, 0.6)), size: roll(0.02, 0.085), life: roll(0.6, 1.3), colour, thick: 1, tile: TILE.drop, lift: -9.8, floor: at.y });
    }
  }

  /** What hangs in the air around it: a puff of what it's made of. */
  private wisp({ thing: { shown }, long }: Item, at: THREE.Vector3, speed: THREE.Vector3) {
    const { motes } = this.stage, size = Math.min(1.4, 0.25 + long * 0.14);
    if (shown === "itself") motes.put({ at, speed, size: roll(0.016, 0.042), life: roll(0.5, 1.2), colour: GOLD.clone().multiplyScalar(roll(0.5, 1.3)), shines: 1, tile: TILE.glow, drag: 1.6, lift: 0.5 });
    else if (shown === "ghost") { const { mist } = this.tones; motes.put({ at, speed, size: size * roll(0.5, 1), grows: roll(0.6, 1.3), life: roll(0.7, 1.5), colour: mist, thick: 0.07, shines: 0.3, drag: 1.6, turns: roll(-0.5, 0.5), fadeIn: 0.25 }); }
    else if (shown === "ice") {
      motes.put({ at, speed, size: roll(0.018, 0.05), life: roll(0.6, 1.3), colour: FROST, shines: 0.9, tile: Math.random() < 0.5 ? TILE.flake : TILE.glint, drag: 1.6, lift: -1.2, turns: roll(-3, 3) });
      if (Math.random() < 0.25) motes.put({ at: at.clone(), speed: speed.clone().multiplyScalar(0.4), size: size * 1.2, grows: 1.1, life: roll(0.7, 1.4), colour: new THREE.Color(0.80, 0.90, 0.98), thick: 0.06, drag: 1.8, lift: -0.3, turns: roll(-0.5, 0.5), fadeIn: 0.4 });
    } else if (shown === "fire") {
      motes.put({ at, speed: speed.addScaledVector(UP, 0.8), size: size * roll(0.5, 0.9), grows: 0.4, life: roll(0.35, 0.75), heat: roll(0.75, 1), colour: SMOKE, thick: 0.55, drag: 2.2, lift: 1.5, turns: roll(-2, 2), streak: 0.07, fadeIn: 0.08 });
      if (Math.random() < 0.5) motes.put({ at: at.clone(), speed: around(1).addScaledVector(UP, 1), size: roll(0.014, 0.035), life: roll(0.7, 1.7), colour: EMBER, shines: 1, tile: TILE.glow, drag: 1, lift: 0.7 });
    } else this.puff(at, speed, size, 0.14);
  }

  /** It hits. How hard says its size. */
  private land({ target }: Cast, bolt: Bolt) {
    const item = this.items.get(bolt);
    if (!item || item.hit >= 0) return;
    this.place(item);
    const { thing, at, way, long } = item, { goes, shown, size } = thing, back = way.clone().negate(), heavy = Math.min(1, 0.25 + long * 0.14) * (shown === "ghost" ? 0.55 : 1), { marks, shake, height, bodies, motes } = this.stage, foot = this.ground(at.x, at.z), low = at.y - size[1] * 0.5 - foot.y < 0.5 || goes === "rise";
    item.hit = 0;
    if (goes === "drive") { item.goes = 0; return; }
    shake(heavy * (goes === "rise" ? 0.5 : 0.9), at);
    for (let i = 0; i < 16 * (0.5 + 0.5 * this.stage.share); i++) this.wisp(item, at.clone().add(around(long * 0.3)), around(2.4 + long * 0.5).addScaledVector(back, 1.2));
    if (low && shown !== "ghost") {
      this.earth.thud({ at: foot, hard: heavy });
      if (goes !== "rise") {
        marks?.leave({ at: foot, reach: 0.45 + reachOf(thing) * 1.25, high: 0.7, spreads: 0.1, stays: 8, goes: 4, trace: shown === "ice" ? TRACE.frost : shown === "fire" ? TRACE.soot : TRACE.torn });
        this.chips(foot, 0.25 + reachOf(thing) * 0.9, 30 * heavy + 8, 3 + 2.4 * heavy);
        // Something wide throws up dust all along its sides.
        const ring = reachOf(thing) > 1 ? Math.round((10 + 7 * reachOf(thing)) * (0.4 + 0.6 * this.stage.share)) : 0, spins = new THREE.Vector3();
        for (let i = 0; i < ring; i++) {
          const along = roll(-0.5, 0.5), side = Math.random() < 0.5 ? -0.5 : 0.5, out = Math.random() * (size[0] + size[2]) < size[0] ? spins.set(along * size[0], 0, side * size[2]) : spins.set(side * size[0], 0, along * size[2]);
          out.applyQuaternion(item.turn).setY(0);
          const from = this.ground(at.x + out.x, at.z + out.z).add(new THREE.Vector3(0, 0.15, 0));
          this.puff(from, out.clone().normalize().multiplyScalar(roll(1.5, 5) * heavy).add(new THREE.Vector3(0, roll(0.3, 1.5), 0)), 0.6 + 0.16 * long, 0.34);
        }
      }
    }
    if (shown === "fire") {
      for (let i = 0; i < 12; i++) { const turn = roll(0, 6.28), fast = roll(1.5, 4) * (0.5 + heavy); motes.put({ at: at.clone().add(around(long * 0.25)), speed: new THREE.Vector3(Math.cos(turn) * fast, roll(0.2, 1.4), Math.sin(turn) * fast), size: roll(0.3, 0.6) * (0.5 + heavy), grows: 1, life: roll(0.45, 0.9), heat: 1, colour: SMOKE, thick: 0.6, drag: 2.4, lift: 1.4, turns: roll(-2, 2), fadeIn: 0.05 }); }
      for (let i = 0; i < 26; i++) motes.put({ at: at.clone(), speed: around(5).addScaledVector(UP, 1.5), size: roll(0.016, 0.045), life: roll(0.4, 1.3), colour: EMBER, shines: 1, tile: TILE.glow, drag: 1.4, lift: -5, streak: 0.03, floor: foot.y });
    } else if (shown === "ice") for (let i = 0; i < 34 * (0.4 + 0.6 * this.stage.share); i++) motes.put({ at: at.clone().add(around(long * 0.2)), speed: around(3.6).addScaledVector(back, 2).addScaledVector(UP, 1), size: roll(0.02, 0.07), life: roll(0.5, 1.2), colour: new THREE.Color(0.75, 0.9, 1), thick: 0.9, shines: 0.35, tile: TILE.glint, drag: 0.8, lift: -9, turns: roll(-6, 6), floor: foot.y });
    // A ghost goes through whoever it hits, and comes apart.
    if (shown === "ghost" && !item.alive) { if (goes === "throw") item.goes = 0; return; }
    if (item.alive || goes === "rise") return;
    if (pointed(thing)) {
      const bone = goes === "throw" && target ? bodies.boneAt(target, at) : null;
      if (bone) {
        bone.updateWorldMatrix(true, false);
        item.root.position.copy(at); item.root.quaternion.copy(item.turn); item.root.updateMatrixWorld(true);
        item.stuck = { bone, at: bone.matrixWorld.clone().invert().multiply(item.root.matrixWorld) };
        return;
      }
      // Its point is in the ground.
      if (low || goes === "fall") { at.y = height(at.x, at.z) + size[1] * 0.34; return; }
    }
    const top = item.falls = new Topple(at, item.turn, size, shown === "ice" ? 0.1 : 0.2), side = roll(0, 6.28), little = Math.min(1, 1.6 / long);
    if (goes === "fall") {
      // Off whoever it fell on, or down where it hit.
      const off = low ? 0.35 * little : 2.2;
      top.speed.set(Math.cos(side) * off, low ? -2 : 1.8 * little, Math.sin(side) * off);
      top.spin.set(-Math.sin(side), roll(-0.4, 0.4), Math.cos(side)).multiplyScalar(low ? 0.9 * little : -2.4 * little);
      top.spin.negate();
    } else {
      top.speed.copy(back).multiplyScalar(roll(1.4, 2.6) * (target ? 1 : -1.2)).add(new THREE.Vector3(roll(-0.8, 0.8), roll(1, 2.2) * little, roll(-0.8, 0.8)));
      top.spin.copy(around(3.5)).multiplyScalar(little);
    }
  }

  /** It runs somebody over. */
  private ram(bolt: Bolt, foe: Foe) {
    const item = this.items.get(bolt);
    if (!item) return;
    const at = new THREE.Vector3(foe.x, foe.y + Math.min(foe.tall * 0.5, item.thing.size[1] * 0.5), foe.z), heavy = Math.min(1, 0.35 + item.long * 0.12);
    this.stage.shake(heavy, at);
    if (item.thing.shown !== "ghost") this.earth.thud({ at: this.ground(foe.x, foe.z), hard: heavy * 0.8 });
    for (let i = 0; i < 18; i++) this.wisp(item, at.clone().add(around(0.6)), around(3.5).addScaledVector(item.way, 3));
  }

  update(delta: number, casts: readonly Cast[], eye: THREE.Vector3) {
    const balls: Ball[] = [], { around: light } = this.stage, sky = light.skyLight.value, sun = light.sunLight.value, day = Math.min(1.6, (sky.r + sky.g + sky.b) / 3 + (sun.r + sun.g + sun.b) / 3 * 0.14);
    for (const item of this.items.values()) {
      const { bolt, spell, thing, worn, root } = item, here = casts.some(({ bolts }) => bolts.includes(bolt));
      this.stage.wear(spell);
      // A cast that was broken off takes it along.
      if (item.hit < 0 && !here && item.goes < 0) item.goes = 0;
      if (item.hit >= 0) this.rest(item, delta); else if (item.goes < 0) this.place(item, false, delta);
      if (item.goes >= 0) item.goes += delta;
      if (item.goes > GOES) { this.drop(item); this.items.delete(bolt); continue; }
      const cast = casts.find(({ bolts }) => bolts.includes(bolt)), came = !cast || item.hit >= 0 ? 1 : ease(bolt.born, bolt.born + THING.grows * 0.95, cast.time);
      worn.thingThere.value = Math.min(thing.goes === "rise" && thing.shown !== "ghost" ? 1 : came, item.goes < 0 ? 1 : 1 - ease(0, GOES, item.goes));
      worn.thingTime.value = light.time.value;
      worn.thingDay.value = day;
      if (item.stuck) item.stuck.bone.updateWorldMatrix(true, false);
      if (item.stuck) new THREE.Matrix4().multiplyMatrices(item.stuck.bone.matrixWorld, item.stuck.at).decompose(item.at, item.turn, spot);
      root.position.copy(item.at);
      root.quaternion.copy(item.turn);
      root.updateMatrixWorld(true);
      for (const { part, radius } of item.wheels) if (item.speed > 0.1) part.rotateX(item.speed * delta / radius);
      if (item.alive) this.live(item, item.alive, delta, eye);
      worn.thingFrom.value.copy(root.matrixWorld).invert();
      // Half of it throws no whole shadow.
      const whole = worn.thingThere.value > 0.55;
      for (const part of item.alive ? item.alive.one.all : [root]) part.traverse((each) => { if (each instanceof THREE.Mesh && each.castShadow !== whole && thing.shown !== "ghost" && !(each.geometry instanceof THREE.InstancedBufferGeometry)) each.castShadow = whole; });
      this.air(item, delta, balls);
    }
    if (balls.length && !this.flames) this.stage.group.add(this.flames = new Flames(54, light, this.stage.pictured, Math.round(14 + 6 * this.stage.share)));
    this.flames?.show(balls, eye);
  }

  /** What it does after it hit: it falls over, lies, sinks back, or runs on. */
  private rest(item: Item, delta: number) {
    const { thing, at, way, turn } = item, { height } = this.stage, before = item.hit;
    item.hit += delta;
    if (thing.goes === "drive") {
      item.speed *= Math.exp(-delta * 1.6);
      at.addScaledVector(spot.set(way.x, 0, way.z), item.speed * delta);
      at.y = height(at.x, at.z) + thing.size[1] / 2;
      return;
    }
    if (thing.shown === "ghost" && thing.goes === "throw" || item.alive && thing.goes === "throw") {
      // It goes on through whoever it hit.
      item.speed *= Math.exp(-delta * 2.2);
      at.addScaledVector(spot.set(way.x, 0, way.z), item.speed * delta);
      if (item.alive && !item.alive.flies) at.y = THREE.MathUtils.lerp(at.y, height(at.x, at.z) + thing.size[1] / 2, 1 - Math.exp(-delta * 7));
      if (item.goes < 0 && item.hit > 0.35) item.goes = 0;
      return;
    }
    if (thing.goes === "rise") {
      const sinks = ease(STANDS, STANDS + 0.8, item.hit), [, tall] = thing.size, foot = height(at.x, at.z);
      at.y = foot + tall / 2 * 0.92 - sinks * (tall + 0.3);
      if (before < STANDS && item.hit >= STANDS) { this.earth.thud({ at: this.ground(at.x, at.z), hard: 0.4 }); this.chips(this.ground(at.x, at.z), reachOf(thing), 14, 2.5); }
      if (item.goes < 0 && item.hit > STANDS + 0.75) item.goes = GOES;
      return;
    }
    if (item.falls) {
      const hard = item.falls.step(delta, height);
      if (hard > 2.2 && item.hit > 0.12) this.earth.thud({ at: this.ground(at.x, at.z), hard: Math.min(0.55, hard * 0.05 * Math.min(1.5, item.long)) });
    } else if (item.stuck) turn.normalize();
    if (item.goes < 0 && item.hit > LIES) item.goes = 0;
  }

  /** The body of something alive does what it would do by itself. */
  private live({ thing, bolt, at, way, hit, speed }: Item, { one, mask, flies }: Alive, delta: number, eye: THREE.Vector3) {
    const { goes } = thing, runs = goes === "drive", waits = bolt.state === "forms";
    mask.x = at.x; mask.z = at.z;
    mask.y = at.y - thing.size[1] / 2;
    mask.turn = Math.atan2(way.x, way.z) || mask.turn;
    mask.pace = runs && !waits ? speed : 0;
    // In the air it has no ground under its feet.
    mask.lift = goes === "throw" || goes === "fall" && hit < 0 || runs && flies ? 1 : 0;
    const springs = goes === "throw" && !waits && !flies, strikes = runs ? hit < 0 && !waits && speed > 4 : goes === "rise" ? hit >= 0 : goes === "throw" && !waits;
    mask.attack = { how: springs ? "charge" : "strike" };
    if (strikes && (mask.doing !== "strike")) { mask.doing = "strike"; mask.since = springs ? 0.5 : 0; } else if (!strikes) mask.doing = "rest";
    mask.since += delta;
    if (mask.doing === "strike" && mask.since > 1.1) mask.since = runs ? 0 : 1.1;
    one.update(delta, eye, mask.lift ? () => mask.y : this.stage.height, 0);
  }

  /** What hangs around it and trails behind it, and its light. */
  private air(item: Item, delta: number, balls: Ball[]) {
    const { bolt, thing, at, way, worn, long, speed } = item, { lights, share } = this.stage, there = worn.thingThere.value, flies = bolt.state === "flies" && item.hit < 0, comes = item.hit < 0 && there < 1, leaves = item.goes >= 0;
    const inside = () => at.clone().add(box.set(roll(-0.5, 0.5) * thing.size[0], roll(-0.5, 0.5) * thing.size[1], roll(-0.5, 0.5) * thing.size[2]).applyQuaternion(item.turn));
    if (thing.shown === "ghost") lights.set(0, at, this.tones.pale, 0.5 * there);
    else if (thing.shown === "fire") lights.set(0, at, EMBER, (0.42 + 0.08 * Math.sin(worn.thingTime.value * 17)) * there);
    else if (comes || leaves) lights.set(0, at, EDGES[thing.shown], 0.16 * Math.sin(Math.PI * there));
    item.licks.forEach((lick, i) => {
      // Flames go up from its sides, and lie behind it as it flies.
      const turn = i * 2.399963, up = -0.3 + 0.75 * ((i * 0.618034) % 1), size = Math.min(0.42, long * 0.11) * (0.8 + 0.5 * ((i * 0.37) % 1)), wave = 0.8 + 0.2 * Math.sin(worn.thingTime.value * (4 + i * 0.7) + i * 2);
      lick.at.copy(at).add(box.set(Math.cos(turn) * 0.34 * thing.size[0], up * thing.size[1], Math.sin(turn) * 0.34 * thing.size[2]).applyQuaternion(item.turn));
      lick.reach = size * (0.5 + 0.5 * there);
      lick.back.set(0, size * 3.4 * wave, 0).addScaledVector(way, flies ? -Math.min(1.6, speed * 0.05) : 0);
      lick.power = there * (0.75 + 0.3 * wave);
      lick.dye = this.stage.dye;
      balls.push(lick);
    });
    if (delta <= 0) return;
    const rate = comes || leaves ? 46 : flies ? 38 : thing.shown === "itself" || thing.shown === "stone" ? 0 : 12;
    for (item.due += delta * rate * (0.4 + 0.6 * share) * (thing.shown === "ghost" ? 0.6 : 1) * Math.min(1.6, 0.5 + long * 0.25); item.due > 1; item.due--) {
      const from = inside();
      // While it comes, its light runs together where it will be.
      if (comes && thing.goes !== "rise") { const off = around(long * 0.7 + 0.3); this.wisp(item, from.add(off), off.multiplyScalar(-2.2)); }
      else this.wisp(item, from, leaves ? around(0.5).addScaledVector(UP, 0.9) : way.clone().multiplyScalar(-roll(0, 2)).add(around(0.4)));
    }
    if (thing.goes === "drive" && speed > 2 && thing.shown !== "ghost" && !item.alive?.flies) for (let i = 0; i < 40 * delta * (0.4 + 0.6 * share); i++) {
      const side = Math.random() < 0.5 ? -1 : 1, x = at.x - way.x * thing.size[2] * 0.42 - way.z * side * thing.size[0] * 0.4, z = at.z - way.z * thing.size[2] * 0.42 + way.x * side * thing.size[0] * 0.4;
      this.puff(this.ground(x, z).add(around(0.15)), new THREE.Vector3(-way.x * roll(0.5, 2.5), roll(0.2, 0.9), -way.z * roll(0.5, 2.5)), 0.55, 0.22);
    }
  }

  private drop(item: Item) {
    item.root.removeFromParent();
    for (const [, twin] of item.twins) twin.removeFromParent();
    item.alive?.one.dispose();
    for (const material of item.materials) material.dispose();
  }

  dispose() {
    this.gone = true;
    for (const item of this.items.values()) this.drop(item);
    this.items.clear();
    this.flames?.dispose();
    this.group.removeFromParent();
  }
}
