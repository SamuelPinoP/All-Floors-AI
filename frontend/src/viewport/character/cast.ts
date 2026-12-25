import type * as THREE from "three";
import { sculptFigure, type Figure } from "./figure";
import { EXPLORER, GUIDE, type Look } from "./look";
import { figureGeometry, figureMaterial, Person } from "./person";

const LOOKS = { explorer: EXPLORER, guide: GUIDE };
export type Role = keyof typeof LOOKS;

/** Model a person away from the page, so the studio never stops while it happens. */
function sculpt(look: Look, coarse: number): Promise<Figure> {
  if (typeof Worker === "undefined") return Promise.resolve(sculptFigure(look, coarse));
  return new Promise((resolve) => {
    const worker = new Worker(new URL("./figure.worker.ts", import.meta.url), { type: "module" });
    const finish = (figure: Figure) => { worker.terminate(); resolve(figure); };
    worker.onmessage = (event: MessageEvent<Figure>) => finish(event.data);
    // A browser that blocks workers still gets its people, after a short stop.
    worker.onerror = () => finish(sculptFigure(look, coarse));
    worker.postMessage({ look, coarse });
  });
}

/** The people of Play. Each is modelled once and kept until the studio closes. */
export class Cast {
  private shapes = new Map<Role, Promise<THREE.BufferGeometry>>();
  private material: THREE.MeshStandardMaterial | null = null;
  private closed = false;

  constructor(private coarse: number) {}

  /** Start modelling early, so they are ready when someone presses Play. */
  prepare() {
    for (const role of Object.keys(LOOKS) as Role[]) void this.shape(role);
  }

  private shape(role: Role) {
    let shape = this.shapes.get(role);
    if (!shape) this.shapes.set(role, shape = sculpt(LOOKS[role], this.coarse).then(figureGeometry));
    return shape;
  }

  async invite(role: Role): Promise<Person | null> {
    const geometry = await this.shape(role);
    if (this.closed) return null;
    this.material ??= figureMaterial();
    return new Person(geometry, this.material);
  }

  dispose() {
    this.closed = true;
    for (const shape of this.shapes.values()) void shape.then((geometry) => geometry.dispose());
    this.material?.dispose();
  }
}
