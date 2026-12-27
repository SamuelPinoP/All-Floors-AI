import type { Rig, Worn } from "../character/person";
import type { Built } from "./build";
import { ON_PAGE } from "./files";
import { Library } from "./library";
import { make, type Order } from "./make";
import { Pictures, portionGeometry } from "./pictures";

export type { Order } from "./make";
/** Somebody ready to be shown: the skeleton, and what hangs on it. */
export interface Outfit extends Rig { worn: Worn[] }
interface Job { order: Order; done: (built: Built) => void; failed: (problem: unknown) => void }

/** Makes people away from the page, so that the studio never stops while it happens. */
export class Tailor {
  readonly pictures: Pictures;
  private worker: Worker | null = null;
  private waiting = new Map<number, Job>();
  private next = 0;
  private closed = false;

  /** Tests, finished games, and browsers that block workers, make people on the page from `library`. */
  constructor(private library: Library | null = typeof Worker === "undefined" || ON_PAGE ? new Library() : null, sharp = 4) {
    this.pictures = new Pictures(sharp);
  }

  /** Never answers once the studio is closed. */
  async dress(order: Order): Promise<Outfit> {
    const { portions, ...rig } = await new Promise<Built>((done, failed) => this.take({ order, done, failed }));
    if (this.closed) return new Promise(() => {});
    return { ...rig, worn: portions.map((portion) => { const geometry = portionGeometry(portion); return { geometry, material: this.pictures.surface(portion, geometry) }; }) };
  }

  private take(job: Job) {
    if (this.library) return void make(this.library, job.order).then(job.done, job.failed);
    if (!this.worker) {
      this.worker = new Worker(new URL("./tailor.worker.ts", import.meta.url), { type: "module" });
      this.worker.onmessage = ({ data }: MessageEvent<{ id: number; built?: Built; problem?: string }>) => {
        const known = this.waiting.get(data.id);
        this.waiting.delete(data.id);
        if (data.built) known?.done(data.built);
        else known?.failed(new Error(data.problem));
      };
      this.worker.onerror = () => {
        this.worker?.terminate();
        this.library = new Library();
        const jobs = [...this.waiting.values()];
        this.waiting.clear();
        for (const missed of jobs) this.take(missed);
      };
    }
    this.waiting.set(this.next, job);
    this.worker.postMessage({ id: this.next++, ...job.order });
  }

  dispose() {
    this.closed = true;
    this.worker?.terminate();
    this.pictures.dispose();
  }
}
