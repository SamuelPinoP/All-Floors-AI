import * as THREE from "three";
import type { PersonLook, SceneObject } from "../../types";
import { AVERAGE, figureMaterial, Person, type Frame } from "../character/person";
import type { Pose } from "../poses";
import { takeOff, Tailor } from "./tailor";

/** Metres of ground height at a place, roads and pavements included. */
export type Surface = (x: number, z: number) => number;

/** Closer than this, people get all their detail. */
const NEAR = 15;
/** Further than this, nobody can see a shadow or a breath. */
const FAR = 90;

export function frameOf(look: PersonLook, height: number): Frame {
  // Children have big heads for their height, and women narrower shoulders.
  const head = look.age === "child" ? 1.06 + Math.max(0, 1.6 - height) * 0.45 : 1.05;
  return { ...AVERAGE, height, head, shoulders: look.body === "woman" ? 0.92 : look.age === "child" ? 0.94 : 1 };
}

type Model = "near" | "far";

interface Member {
  object: SceneObject;
  /** Who they should look like now. A model made for another look is on its way out. */
  look: string;
  place: THREE.Group;
  /** An unseen box to pick the person by, because a body of thousands of triangles is slow to hit. */
  target: THREE.Mesh;
  person: Person | null;
  frame: string;
  models: Partial<Record<Model, { look: string; geometry: THREE.BufferGeometry }>>;
  worn: THREE.BufferGeometry | null;
  busy: boolean;
  close: boolean;
  idle: number;
}

/** The people who live in a world. */
export class Crowd {
  readonly group = new THREE.Group();
  private members = new Map<string, Member>();
  private tailor = new Tailor();
  private material: THREE.MeshStandardMaterial | null = null;
  private box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  private surface: Surface = () => 0;
  private making = 0;
  private waiting: Array<() => void> = [];
  private fresh = false;

  /** `coarse` is how finely someone nearby is modelled, with 1 the finest. `simple` keeps everyone to the far model. */
  constructor(private coarse: number, private simple: boolean) {}

  get targets(): THREE.Object3D[] {
    return [...this.members.values()].map((member) => member.target);
  }

  has(id: string): boolean {
    return this.members.has(id);
  }

  /** Shows the people among these objects. Those who were here before stay as they are. */
  show(objects: SceneObject[], surface: Surface) {
    this.surface = surface;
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
      member = { object, look: "", place, target, person: null, frame: "", models: {}, worn: null, busy: false, close: false, idle: 0 };
      this.members.set(object.id, member);
      this.group.add(place);
    }
    member.look = JSON.stringify([object.person, object.size[1]]);
    this.stand(member, object);
    this.dress(member);
  }

  private stand(member: Member, object: SceneObject) {
    member.object = object;
    const [x, y, z] = object.position, [width, height, depth] = object.size;
    member.place.position.set(x, Math.max(y, this.surface(x, z)), z);
    member.place.rotation.y = object.rotation_y;
    member.target.scale.set(Math.max(0.5, width), height, Math.max(0.5, depth));
  }

  /** Puts the best model there is on somebody, and orders the one that is missing. */
  private dress(member: Member) {
    const { models, look, object } = member, first: Model = member.close && !this.simple ? "near" : "far", second: Model = first === "near" ? "far" : "near";
    const fits = [first, second].map((model) => models[model]).find((model) => model?.look === look);
    const frame = JSON.stringify([object.person!.age, object.person!.body, object.size[1]]);
    if (fits && (fits.geometry !== member.worn || frame !== member.frame)) {
      if (member.person && member.frame === frame) member.person.wear(fits.geometry);
      else {
        member.person?.dispose();
        member.person = new Person(fits.geometry, this.material ??= figureMaterial(), frameOf(object.person!, object.size[1]));
        member.frame = frame;
        // Bodies face the other way than objects do.
        member.person.group.rotation.y = Math.PI;
        member.place.add(member.person.group);
        member.person.animate(0.05, { speed: 0, height: 0 }, () => 0);
      }
      member.worn = fits.geometry;
      this.fresh = true;
    }
    // Whoever has nothing on yet gets the simple model first, because it is ready sooner.
    const wanted: Model = member.person ? first : "far";
    if (models[wanted]?.look === look || member.busy) return;
    member.busy = true;
    this.making++;
    void this.tailor.dress(object.person!, wanted === "near" ? this.coarse : Math.max(3, this.coarse)).then((geometry) => {
      this.making--;
      member.busy = false;
      if (this.members.get(object.id) === member) {
        const old = models[wanted];
        models[wanted] = { look, geometry };
        if (old && old.geometry === member.worn) member.person?.wear(member.worn = geometry);
        this.dress(member);
        if (old) takeOff(old.geometry);
      } else takeOff(geometry);
      if (!this.making) for (const done of this.waiting.splice(0)) done();
    });
  }

  private remove(id: string) {
    const member = this.members.get(id);
    if (!member) return;
    member.person?.dispose();
    for (const model of Object.values(member.models)) takeOff(model.geometry);
    member.place.removeFromParent();
    this.members.delete(id);
  }

  /** Call once per frame. Returns true when somebody appeared, whose shadow isn't there yet. */
  update(delta: number, eye: THREE.Vector3): boolean {
    for (const member of this.members.values()) {
      const { person, place } = member;
      if (!person) continue;
      const away = eye.distanceTo(place.position), close = away < NEAR * (member.close ? 1.15 : 1);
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
      person.animate(member.idle, { speed: 0, height: 0 }, under);
      member.idle = 0;
    }
    const { fresh } = this;
    this.fresh = false;
    return fresh;
  }

  /** Resolves when everybody has a body. */
  ready(): Promise<void> {
    return this.making ? new Promise((resolve) => this.waiting.push(resolve)) : Promise.resolve();
  }

  /** Somebody as a plain mesh in the pose they have now, standing at the origin. */
  still(id: string): THREE.BufferGeometry | null {
    const member = this.members.get(id);
    return member?.person ? member.person.still().rotateY(Math.PI) : null;
  }

  clear() {
    for (const id of [...this.members.keys()]) this.remove(id);
  }

  dispose() {
    this.clear();
    this.tailor.dispose();
    this.material?.dispose();
    this.box.dispose();
  }
}
