import * as THREE from "three";
import type { SceneObject } from "../../types";
import { HIT, type Ally } from "../../engine/allies";
import { LIES } from "../../engine/fight";
import { ATTACKS, Foe } from "../../engine/foes";
import { walksAbout } from "../../lib/people";
import { Person, type Doing, type Motion } from "../character/person";
import type { Pose } from "../poses";
import type { Detail } from "./build";
import type { Ground, Spot } from "./ground";
import { dice } from "./recipe";
import { Stroller, type Body, type Route } from "./stroll";
import type { Outfit, Tailor } from "./tailor";

/** Metres of ground height at a place, roads and pavements included. */
export type Surface = (x: number, z: number) => number;

/** People notice the player this close, and wave once when they come. */
const NOTICE = 5;
/** Further than this, nobody can see a shadow or a breath. */
const FAR = 90;

export const orderOf = (object: SceneObject, detail: Detail) => ({ look: object.person!, height: object.size[1], face: faceOf(object), detail });
/** What the dice of somebody's face are thrown by. */
export const faceOf = ({ id, person }: Pick<SceneObject, "id" | "person">) => (person?.face ? String(person.face) : id);
export const free = ({ worn }: Outfit) => { for (const { geometry } of worn) geometry.dispose(); };

type Model = "near" | "far";

interface Member {
  object: SceneObject;
  /** Who they should look like now. A model made for another look is on its way out. */
  look: string;
  place: THREE.Group;
  /** An unseen box to pick the person by, because a body of thousands of triangles is slow to hit. */
  target: THREE.Mesh;
  person: Person | null;
  models: Partial<Record<Model, { look: string; outfit: Outfit }>>;
  /** The look their skeleton was made for, and what they have on. */
  build: string;
  worn: Outfit | null;
  /** Something out of fashion that they wear until the new one is ready. */
  old: Outfit | null;
  busy: boolean;
  close: boolean;
  idle: number;
  /** Metres from the ground to the bench they sit on, or to nothing. */
  seat: number;
  /** Whoever they talk with, and a name for that talk. */
  talk: { others: Member[]; name: string } | null;
  /** When they last greeted the player. */
  greeted: number;
  /** Their walk, while Play lasts. */
  stroll: Stroller | null;
  /** On the way to a new place that they were given during Play. */
  errand: boolean;
}

/** How somebody looks, without what they do or could tell. */
function looksOf({ person, size }: SceneObject): string {
  return JSON.stringify([{ ...person, doing: null, route: null, route_ends: null, persona: null, described: null }, size[1]]);
}

/** The people who live in a world. */
export class Crowd {
  readonly group = new THREE.Group();
  private members = new Map<string, Member>();
  private box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  private surface: Surface = () => 0;
  private making = 0;
  private waiting: Array<() => void> = [];
  private fresh = false;
  private clock = 0;
  private benches: SceneObject[] = [];
  /** Where people can walk, while Play lasts. Worked out only once somebody walks. */
  private world: (() => Ground) | null = null;
  private paths: Ground | null = null;
  /** Those who fight at the player's side while a world is played. The fight says where they are and what they do. */
  private allies: ReadonlyMap<string, Ally | Foe> = new Map();
  /** Whoever the player talks to, and whether they are saying something. */
  private talking: { id: string; speaks: boolean } | null = null;
  /** Set when somebody comes, goes or moves, so that talks and seats are looked up again. */
  private moved = true;

  /** People closer than `near` metres get `detail` and their pictures. The others are plain and simple. */
  constructor(private tailor: Tailor, private detail: "near" | "middle", private near: number) {}

  get targets(): THREE.Object3D[] {
    return [...this.members.values()].map((member) => member.target);
  }

  has(id: string): boolean {
    return this.members.has(id);
  }

  /** Shows the people among these objects. Those who were here before stay as they are. */
  show(objects: SceneObject[], surface: Surface) {
    this.surface = surface;
    this.benches = objects.filter((object) => object.asset?.archetype === "bench");
    this.moved = true;
    const here = new Set<string>();
    for (const object of objects) {
      if (object.kind !== "person" || !object.person) continue;
      here.add(object.id);
      this.put(object);
    }
    for (const id of [...this.members.keys()]) if (!here.has(id)) this.remove(id);
  }

  /** Shows somebody with another look or place that isn't saved yet. False when it isn't a person. */
  preview(object: SceneObject): boolean {
    if (!this.members.has(object.id)) return false;
    this.put(object);
    return true;
  }

  move(pose: Pose): boolean {
    const member = this.members.get(pose.id);
    if (!member) return false;
    this.stand(member, { ...member.object, ...pose });
    return true;
  }

  private put(object: SceneObject) {
    let member = this.members.get(object.id);
    if (!member) {
      const place = new THREE.Group(), target = new THREE.Mesh(this.box);
      target.visible = false;
      target.userData.objectId = object.id;
      place.add(target);
      member = { object, look: "", place, target, person: null, build: "", models: {}, worn: null, old: null, busy: false, close: false, idle: 0, seat: 0, talk: null, greeted: -Infinity, stroll: null, errand: false };
      this.members.set(object.id, member);
      this.group.add(place);
    }
    member.look = looksOf(object);
    this.stand(member, object);
    this.dress(member);
  }

  private stand(member: Member, object: SceneObject) {
    const before = member.object;
    member.object = object;
    this.moved = true;
    const [x, y, z] = object.position, [width, height, depth] = object.size;
    if (this.world && member.person) {
      // Nobody jumps to another place while somebody watches: they stay where they are, or walk there.
      const { x: nowX, z: nowZ } = member.place.position;
      if (Math.hypot(x - before.position[0], z - before.position[2]) > 0.01 || object.rotation_y !== before.rotation_y || JSON.stringify(object.person) !== JSON.stringify(before.person)) {
        member.errand = Math.hypot(x - nowX, z - nowZ) > 1;
        this.setOff(member);
      }
      return;
    }
    member.place.position.set(x, Math.max(y, this.surface(x, z)), z);
    member.place.rotation.y = object.rotation_y;
    member.target.scale.set(Math.max(0.5, width), height, Math.max(0.5, depth));
  }

  /** Puts the best model there is on somebody, and orders the one that is missing. */
  private dress(member: Member) {
    const { models, look, object } = member, first: Model = member.close ? "near" : "far", second: Model = first === "near" ? "far" : "near";
    const fits = [first, second].map((model) => models[model]).find((model) => model?.look === look);
    if (fits && fits.outfit !== member.worn) {
      if (!member.person || member.build !== look) {
        member.person?.dispose();
        member.person = new Person(fits.outfit);
        member.build = look;
        // Bodies face the other way than objects do.
        member.person.group.rotation.y = Math.PI;
        member.place.add(member.person.group);
      }
      member.person.wear(fits.outfit.worn);
      if (this.moved) this.settle();
      member.person.animate(0.05, this.motion(member, null), () => 0);
      member.worn = fits.outfit;
      if (member.old) free(member.old);
      member.old = null;
      this.fresh = true;
      // Someone who walked away doesn't need the fine model any more.
      for (const model of ["near", "far"] as const) {
        const old = models[model];
        if (!old || old.outfit === member.worn || (model === "far" && old.look === look)) continue;
        free(old.outfit);
        delete models[model];
      }
    }
    // Whoever has nothing on yet gets the simple model first, because it is ready sooner.
    const wanted: Model = member.person ? first : "far";
    if (models[wanted]?.look === look || member.busy) return;
    member.busy = true;
    this.making++;
    const done = () => { if (!--this.making) for (const ready of this.waiting.splice(0)) ready(); };
    this.tailor.dress(orderOf(object, wanted === "near" ? this.detail : "far")).then((outfit) => {
      member.busy = false;
      if (this.members.get(object.id) !== member) free(outfit);
      else {
        const old = models[wanted]?.outfit;
        models[wanted] = { look, outfit };
        this.dress(member);
        // What they still have on goes as soon as they change.
        if (old && old !== member.worn) free(old);
        else if (old) member.old = old;
      }
      done();
    }, (problem) => {
      // The files are missing, so nobody can be made. The rest of the world still works.
      console.warn("People could not be made.", problem);
      done();
    });
  }

  private remove(id: string) {
    const member = this.members.get(id);
    if (!member) return;
    member.person?.dispose();
    for (const { outfit } of Object.values(member.models)) free(outfit);
    if (member.old) free(member.old);
    member.place.removeFromParent();
    this.members.delete(id);
  }

  /** Lets people walk about in a world, or with null sends everyone back to where they belong. */
  play(ground: (() => Ground) | null) {
    this.world = ground;
    this.paths = null;
    this.talking = null;
    for (const member of this.members.values()) {
      member.errand = false;
      this.setOff(member);
      if (!ground) this.stand(member, member.object);
    }
  }

  /** Hands over whoever fights, at the player's side or against them, or with null nobody. */
  side(allies: readonly (Ally | Foe)[] | null) {
    for (const id of this.allies.keys()) { const member = this.members.get(id); if (member) member.place.visible = true; }
    this.allies = new Map((allies ?? []).map((ally) => [ally.home.id, ally]));
  }

  /** Gives somebody the walk that goes with what they do, or with where they have to be. */
  private setOff(member: Member) {
    const { object, place, errand } = member, person = object.person!, home: Spot = [object.position[0], object.position[2]], now: Spot = [place.position.x, place.position.z];
    const pace = (person.age === "elder" ? 0.95 : person.age === "child" ? 1.35 : 1.25) + dice(`${object.id}/pace`)() * 0.2;
    const route: Route | null = errand ? { points: [now, home], ends: "stop" } : person.doing === "walk" ? { points: [home, ...(person.route ?? [])], ends: person.route_ends ?? "back" } : null;
    member.stroll = this.world && (errand || walksAbout(object)) ? new Stroller(...now, place.rotation.y, pace, route, dice(`${object.id}/stroll`)) : null;
  }

  /** Somebody stops and turns to the player to talk, until this is called with null. */
  talk(id: string | null) {
    this.talking = id === null ? null : { id, speaks: false };
  }

  /** Whether whoever the player talks to is saying something. */
  speak(on: boolean) {
    if (this.talking) this.talking.speaks = on;
  }

  /** The same objects, with everybody at the place they have walked to. */
  now(objects: SceneObject[]): SceneObject[] {
    if (!this.world) return objects;
    return objects.map((object) => {
      const at = object.kind === "person" && this.members.get(object.id)?.place.position;
      return at ? { ...object, position: [at.x, at.y, at.z] } : object;
    });
  }

  /** Where everybody stands now. */
  *bodies() { for (const { place: { position } } of this.members.values()) yield position; }

  /** Whether somebody can step from one place to the next without walking into anyone. Stepping away from them always works. */
  passes(x: number, z: number, toX: number, toZ: number): boolean {
    for (const { place: { position } } of this.members.values()) {
      const away = Math.hypot(position.x - toX, position.z - toZ);
      if (away < 0.6 && away < Math.hypot(position.x - x, position.z - z)) return false;
    }
    return true;
  }

  /** Finds a bench for everyone who sits, and company for everyone who talks. */
  private settle() {
    this.moved = false;
    const all = [...this.members.values()], talkers = all.filter(({ object }) => object.person?.doing === "talk");
    for (const member of all) {
      const { position: [x, , z], person } = member.object;
      const bench = person?.doing === "sit" && this.benches.find(({ position, size }) => Math.hypot(position[0] - x, position[2] - z) < size[0] / 2 + 0.2);
      member.seat = bench ? Math.min(0.46, bench.size[1] * 0.5) : 0.03;
      const others = talkers.includes(member) ? talkers.filter((other) => other !== member && other.place.position.distanceTo(member.place.position) < 2.4) : [];
      member.talk = others.length ? { others, name: [member, ...others].map(({ object }) => object.id).sort()[0] } : null;
    }
  }

  /** What somebody does right now: who they look at, and whose turn it is to speak. */
  private motion(member: Member, player: THREE.Vector3 | null): Motion {
    const { object, place, talk, seat, stroll } = member, eyes = place.position.y + object.size[1] * 0.93, ally = this.allies.get(object.id);
    const sleeps = ally instanceof Foe && ally.sleeps > 0;
    if (ally && (ally.pace > 0.05 || ally.doing !== "rest" || sleeps)) {
      // A blow is one hand that draws back and shoots forward. Whoever is down sits on the ground until they have their breath back.
      const { lands, over } = ally instanceof Foe ? ATTACKS[ally.attack.how] : HIT, cast = ally.doing !== "strike" ? undefined : ally.since < lands ? ally.since / lands : Math.min(2, 1 + (ally.since - lands) / (over - lands));
      return { speed: ally.pace, height: 0, doing: ally.beaten || sleeps ? "sit" : "stand", seat: 0.03, cast };
    }
    const does = member.errand ? "walk" : object.person?.doing ?? "stand", listens = this.talking?.id === object.id;
    if (listens && player) {
      const { x, z } = place.position, turn = Math.atan2(player.x - x, player.z - z) - place.rotation.y;
      return { speed: stroll?.speed ?? 0, height: 0, doing: does === "sit" ? "sit" : "talk", speaking: this.talking!.speaks, seat,
        glance: THREE.MathUtils.clamp(Math.atan2(Math.sin(turn), Math.cos(turn)), -1.15, 1.15), nod: THREE.MathUtils.clamp(Math.atan2(player.y + 1.65 - eyes, Math.hypot(player.x - x, player.z - z)), -0.4, 0.4) };
    }
    let doing: Doing = does === "stroll" || does === "walk" ? "stand" : does, speaking = false, toward: THREE.Vector3 | null = null, height = eyes;
    if (talk) {
      // One speaks for a few seconds, and then another.
      const turn = Math.floor(this.clock / 3.6 + dice(talk.name)() * 9), everyone = [member, ...talk.others].sort((a, b) => (a.object.id < b.object.id ? -1 : 1)), speaker = everyone[Math.floor(dice(`${talk.name}${turn}`)() * everyone.length)];
      speaking = speaker === member;
      const other = speaking ? talk.others[turn % talk.others.length] : speaker;
      toward = other.place.position;
      height = other.place.position.y + other.object.size[1] * 0.93;
    } else if (doing === "talk") speaking = Math.sin(this.clock * 0.7) > -0.3;
    const away = player ? player.distanceTo(place.position) : Infinity;
    if (player && away < NOTICE && !talk) {
      toward = player;
      height = player.y + 1.65;
      if (doing === "stand" && !(stroll && stroll.speed > 0.2) && this.clock - member.greeted > 45) member.greeted = this.clock;
    } else if (away > NOTICE * 2 && this.clock - member.greeted > 45) member.greeted = -Infinity;
    if (doing === "stand" && this.clock - member.greeted < 2.4) doing = "wave";
    const speed = stroll?.speed ?? 0;
    if (!toward) return { speed, height: 0, doing, speaking, seat };
    const { x, z } = place.position, turn = Math.atan2(toward.x - x, toward.z - z) - place.rotation.y, side = Math.atan2(Math.sin(turn), Math.cos(turn));
    // Nobody turns their head right round.
    const glance = Math.abs(side) > 2 ? 0 : THREE.MathUtils.clamp(side, -1.15, 1.15);
    return { speed, height: 0, doing, speaking, seat, glance, nod: THREE.MathUtils.clamp(Math.atan2(height - eyes, Math.hypot(toward.x - x, toward.z - z)), -0.4, 0.4) };
  }

  private walk(delta: number, others: readonly THREE.Vector3[]) {
    const bodies: Body[] = [...this.members.values()].map(({ stroll, place }) => stroll ?? { x: place.position.x, z: place.position.z, vx: 0, vz: 0 });
    for (const { x, z } of others) bodies.push({ x, z, vx: 0, vz: 0 });
    for (const member of this.members.values()) {
      const { stroll, object, place, target } = member, ally = this.allies.get(object.id);
      if (ally && !(this.talking?.id === object.id && ally.doing === "rest")) {
        // An enemy that is beaten sinks away in the end.
        const gone = ally instanceof Foe && ally.beaten ? Math.max(0, (ally.since - LIES + 2) / 2) : 0;
        place.visible = gone < 1;
        place.position.set(ally.x, this.surface(ally.x, ally.z) + (ally instanceof Foe ? ally.lift : 0) - gone * 0.8, ally.z);
        place.rotation.y = ally.turn;
        target.updateMatrixWorld();
        continue;
      }
      if (this.talking?.id === object.id && others.length) {
        // Whoever sits stays seated, and the others turn to the player.
        const turn = Math.atan2(others[0].x - place.position.x, others[0].z - place.position.z) - place.rotation.y;
        if (object.person?.doing !== "sit" || stroll) place.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-delta * 5));
        if (stroll) { stroll.wait(delta); stroll.heading = place.rotation.y; }
        continue;
      }
      if (!stroll) continue;
      if (member.errand && stroll.arrived) {
        member.errand = false;
        const [x, , z] = object.position;
        place.position.set(x, this.surface(x, z), z);
        place.rotation.y = object.rotation_y;
        this.setOff(member);
        this.moved = true;
        continue;
      }
      stroll.walk(delta, (this.paths ??= this.world!()), [object.position[0], object.position[2]], bodies);
      place.position.set(stroll.x, this.surface(stroll.x, stroll.z), stroll.z);
      place.rotation.y = stroll.heading;
      target.updateMatrixWorld();
    }
  }

  /** Call once per frame, with where the player and others who aren't part of the world stand in Play. Returns true when somebody appeared, whose shadow isn't there yet. */
  update(delta: number, eye: THREE.Vector3, player: THREE.Vector3 | null = null, others: readonly THREE.Vector3[] = []): boolean {
    this.clock += delta;
    if (this.moved) this.settle();
    if (this.world) this.walk(Math.min(delta, 0.1), player ? [player, ...others] : others);
    for (const member of this.members.values()) {
      const { person, place } = member;
      if (!person) continue;
      const away = eye.distanceTo(place.position), close = away < this.near * (member.close ? 1.2 : 1);
      if (close !== member.close) {
        member.close = close;
        this.dress(member);
      }
      person.shadow = away < FAR;
      // Someone far away moves in bigger steps, which nobody can tell from there.
      member.idle += delta;
      if (away > FAR ? member.idle < 0.5 : away > 40 && member.idle < 0.066) continue;
      const { x, y, z } = place.position, sin = Math.sin(place.rotation.y), cos = Math.cos(place.rotation.y);
      const under = away > 40 ? () => 0 : (ahead: number, left: number) => this.surface(x + sin * ahead + cos * left, z + cos * ahead - sin * left) - y;
      person.animate(member.idle, this.motion(member, player), under);
      member.idle = 0;
    }
    const { fresh } = this;
    this.fresh = false;
    return fresh;
  }

  /** How many triangles each person has from where the camera is. */
  weights(): Array<{ id: string; triangles: number }> {
    return [...this.members].map(([id, { worn }]) => ({
      id, triangles: (worn?.worn ?? []).reduce((sum, { geometry }) => sum + (geometry.index ?? geometry.getAttribute("position")).count / 3, 0),
    }));
  }

  /** Resolves when everybody has a body and its pictures are read. */
  async ready(): Promise<void> {
    if (this.making) await new Promise<void>((resolve) => this.waiting.push(resolve));
    await this.tailor.pictures.ready();
  }

  /** Somebody who needn't be in the world, standing at ease at the origin and facing +z, with their pictures read.
   * Whoever asks frees what they wear, and with it the surfaces painted for them, by disposing of the model's geometry. */
  async alone(object: SceneObject): Promise<THREE.Group> {
    const outfit = await this.tailor.dress(orderOf(object, "middle")), person = new Person(outfit);
    person.wear(outfit.worn);
    for (let i = 0; i < 12 || person.blinks; i++) person.animate(0.1, { speed: 0, height: 0, doing: "stand" }, () => 0);
    // People face -z, and whoever looks at an object looks at its front from +z.
    person.group.rotation.y = Math.PI;
    await this.tailor.pictures.ready();
    return new THREE.Group().add(person.group);
  }

  /** Bodies and clothes for a file, however far away people are. Whoever asks frees them. */
  async outfits(detail: Detail, only?: string): Promise<Map<string, Outfit>> {
    await this.ready();
    const found = await Promise.all([...this.members.values()].filter(({ object, person }) => person && (!only || object.id === only))
      .map(async ({ object }) => [object.id, await this.tailor.dress(orderOf(object, detail))] as const));
    await this.tailor.pictures.ready();
    return new Map(found);
  }

  clear() {
    for (const id of [...this.members.keys()]) this.remove(id);
  }

  dispose() {
    this.clear();
    this.box.dispose();
  }
}
