import { objectOf, type Thing } from "../../engine/things";
import type { SceneObject } from "../../types";
import { bring, letGo, type Brought } from "./doll";

/** The models that spells send. They stay for the next cast, as long as there is room. */
export class Models {
  private kept = new Map<string, Promise<Brought>>();
  private gone = false;

  /** `file` gives the model of an object. */
  constructor(private file: (object: SceneObject) => Promise<Blob>, private most = 10) {}

  get(thing: Thing): Promise<Brought> {
    const object = objectOf(thing), key = JSON.stringify([object.size, thing.body]), known = this.kept.get(key), model = known ?? this.file(object).then(bring);
    this.kept.delete(key);
    this.kept.set(key, model);
    if (!known) model.then((brought) => { if (this.gone) letGo(brought); }, () => this.kept.delete(key));
    // The ones that were used last stay.
    for (const old of [...this.kept.keys()].slice(0, Math.max(0, this.kept.size - this.most))) this.drop(old);
    return model;
  }

  private drop(key: string) {
    void this.kept.get(key)?.then(letGo, () => {});
    this.kept.delete(key);
  }

  dispose() {
    this.gone = true;
    for (const key of [...this.kept.keys()]) this.drop(key);
  }
}
