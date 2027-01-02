import * as THREE from "three";
import type { Thud } from "../magic/earth";
import { ATTACKS, Foe, madeOf } from "../../engine/foes";
import { bodyOf, type Ally } from "../../engine/allies";
import { partsOf } from "../../engine/spells";
import type { Fight } from "../../engine/fight";
import { openModel } from "../models/library";
import type { Bodies } from "../magic/magic";
import { resolveAsset } from "../assets";
import { Creature } from "../creatures/creature";
import { coatsOf, creatureModel } from "../creatures/den";
import { creatureKey } from "../creatures/recipe";
import { Golem } from "./golem";
import { Arrows, Stones } from "./stones";
import { Wraith } from "./wraith";

/** An ally as its body sees it: where it is and what it does, told the way an enemy's is. */
function mirrored(ally: Ally, mask: Foe): Foe {
  const { x, y, z, turn, pace, doing, since, hit, health, lift } = ally, { lands, over } = ATTACKS[mask.attack.how];
  // Its blow lands sooner than an enemy's.
  const moment = doing !== "strike" ? since : since < hit.lands ? since / hit.lands * lands : lands + (since - hit.lands) / (hit.over - hit.lands) * (over - lands);
  return Object.assign(mask, { x, y, z, turn, pace, doing, since: moment, health, lift, awake: true });
}

/** The enemies of a world while it's played, and whoever a spell calls to the player's side. */
export class Foes extends THREE.Group implements Bodies {
  private golems = new Map<Foe, Golem | Wraith | Creature>();
  private gone = false;
  /** Whoever spells called, each with the enemy that its body takes it for. */
  private called = new Map<Ally, { mask: Foe; body: Golem | Wraith | Creature | null }>();
  private stones = new Stones();
  private arrows = new Arrows();
  /** Settles once their models are here, or couldn't come. */
  readonly ready: Promise<void>;

  constructor(private fight: Fight, private plain: boolean, private ground: (x: number, z: number) => number, trouble: (text: string) => void) {
    super();
    this.name = "Enemies";
    this.add(this.stones, this.arrows);
    for (const { foe } of fight.foes) if (madeOf(foe.home) === "wraith") this.bring(new Wraith(foe));
    // Other enemies are drawn where their kind is: things with the rest of what moves, and people with the people.
    const golems = fight.foes.filter(({ foe }) => madeOf(foe.home) === "golem");
    const comes = (bodies: Promise<(Golem | Creature)[]>) => bodies.then((all) => {
      if (this.gone) return all.forEach((body) => body.dispose());
      for (const body of all) this.bring(body);
      this.update(0, new THREE.Vector3());
    }).catch((reason) => trouble(`The enemies can't be shown: ${reason instanceof Error ? reason.message : String(reason)}`));
    this.ready = Promise.all([
      golems.length ? comes(openModel("props", "stone_golem").then((model) => golems.map(({ foe }) => new Golem(model, foe)))) : undefined,
      ...fight.foes.filter(({ foe }) => madeOf(foe.home) === "creature").map(({ foe }) => {
        const key = creatureKey(resolveAsset(foe.home));
        return comes(creatureModel(key).then((model) => [new Creature(model, coatsOf(key, model), foe)]));
      }),
      // Whoever a spell can call is modelled before, so that they are there at once.
      ...fight.spells.flatMap(partsOf).flatMap(({ does }) => does ?? []).flatMap(({ helper }) => {
        if (!helper?.size) return [];
        const home = bodyOf(helper), coming: Promise<unknown> = madeOf(home) === "golem" ? openModel("props", "stone_golem") : madeOf(home) === "creature" ? creatureModel(creatureKey(resolveAsset(home))) : Promise.resolve();
        return [coming.catch(() => {})];
      }),
    ]).then(() => undefined);
  }

  /** The body of one that fights, once its model is here. */
  private async bodied(home: Foe["home"], foe: Foe): Promise<Golem | Wraith | Creature> {
    if (madeOf(home) === "wraith") return new Wraith(foe);
    if (madeOf(home) === "golem") return new Golem(await openModel("props", "stone_golem"), foe);
    const key = creatureKey(resolveAsset(home)), model = await creatureModel(key);
    return new Creature(model, coatsOf(key, model), foe);
  }

  /** Brings the bodies of whoever a spell called, and takes them away again. */
  private show(delta: number, eye: THREE.Vector3, thuds: Thud[]) {
    const { called } = this;
    for (const ally of this.fight.allies) {
      if (!ally.called) continue;
      let one = called.get(ally);
      if (!one) {
        const { home, attack, called: { helper } } = ally, fresh = one = { mask: new Foe({ moves: helper.moves, voice: helper.voice }, home), body: null as Golem | Wraith | Creature | null };
        if (attack) fresh.mask.attack = attack;
        called.set(ally, fresh);
        this.bodied(home, fresh.mask).then((body) => {
          if (this.gone || called.get(ally) !== fresh) return body.dispose();
          fresh.body = body;
          this.add(...body.all);
        }).catch(() => {});
      }
      mirrored(ally, one.mask);
      if (!one.body) continue;
      one.body.grown = ally.there;
      one.body.update(delta, eye, this.ground, this.plain ? 1 : 0);
      thuds.push(...one.body.thuds);
    }
    for (const [ally, { body }] of called) if (!this.fight.allies.includes(ally)) { body?.dispose(); called.delete(ally); }
  }

  private bring(body: Golem | Wraith | Creature) {
    this.golems.set(body.foe, body);
    this.add(...body.all);
  }

  /** Everything where it is now. Gives what came down hard, such as a foot. */
  update(delta: number, eye: THREE.Vector3): Thud[] {
    const thuds: Thud[] = this.stones.show(this.fight.stones);
    this.arrows.show(this.fight.stones, delta);
    for (const { live, foe } of this.fight.foes) {
      const golem = this.golems.get(foe);
      if (!golem) continue;
      if (!live.shown) { golem.dispose(); this.golems.delete(foe); continue; }
      golem.update(delta, eye, this.ground, this.plain ? 1 : 0);
      thuds.push(...golem.thuds);
    }
    this.show(delta, eye, thuds);
    return thuds;
  }

  boneAt(foe: Foe, at: THREE.Vector3): THREE.Object3D | null { return this.golems.get(foe)?.nearest(at) ?? null; }

  dispose() {
    this.gone = true;
    this.removeFromParent();
    for (const golem of this.golems.values()) golem.dispose();
    this.golems.clear();
    for (const { body } of this.called.values()) body?.dispose();
    this.called.clear();
    this.stones.dispose();
    this.arrows.dispose();
  }
}
