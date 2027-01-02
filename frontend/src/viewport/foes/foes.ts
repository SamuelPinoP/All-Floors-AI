import * as THREE from "three";
import type { Thud } from "../magic/earth";
import { madeOf, type Foe } from "../../engine/foes";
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

/** The enemies of a world while it's played. */
export class Foes extends THREE.Group implements Bodies {
  private golems = new Map<Foe, Golem | Wraith | Creature>();
  private gone = false;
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
    ]).then(() => undefined);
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
    return thuds;
  }

  boneAt(foe: Foe, at: THREE.Vector3): THREE.Object3D | null { return this.golems.get(foe)?.nearest(at) ?? null; }

  dispose() {
    this.gone = true;
    this.removeFromParent();
    for (const golem of this.golems.values()) golem.dispose();
    this.golems.clear();
    this.stones.dispose();
    this.arrows.dispose();
  }
}
