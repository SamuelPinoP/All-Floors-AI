import * as THREE from "three";
import { shapeOf, type Look } from "../character/look";
import { figureGeometry } from "../character/person";
import { Workshop, type Made } from "./workshop";

interface Order { look: Look; coarse: number; done: (made: Made) => void }

/** A worker of its own, that takes one order after another. */
class Hand {
  private worker: Worker | null = null;
  private waiting = new Map<number, Order>();
  private shop: Workshop | null = null;
  private next = 0;

  take(order: Order) {
    if (typeof Worker === "undefined" || this.shop) return this.here(order);
    if (!this.worker) {
      this.worker = new Worker(new URL("./tailor.worker.ts", import.meta.url), { type: "module" });
      this.worker.onmessage = ({ data }: MessageEvent<Made & { id: number }>) => {
        this.waiting.get(data.id)?.done(data);
        this.waiting.delete(data.id);
      };
      // A browser that blocks workers still gets its people, a little less smoothly.
      this.worker.onerror = () => {
        this.stop();
        this.shop = new Workshop();
        const orders = [...this.waiting.values()];
        this.waiting.clear();
        for (const missed of orders) this.here(missed);
      };
    }
    this.waiting.set(this.next, order);
    this.worker.postMessage({ id: this.next++, look: order.look, coarse: order.coarse });
  }

  private here({ look, coarse, done }: Order) {
    this.shop ??= new Workshop();
    const { shop } = this;
    void Promise.resolve().then(() => done(shop.make(look, coarse)));
  }

  stop() {
    this.worker?.terminate();
    this.worker = null;
  }
}

const SHARED = ["position", "normal", "stuff", "skinIndex", "skinWeight"];

/** Frees one person's colours, and leaves the body for the others who wear it. */
export function takeOff(geometry: THREE.BufferGeometry) {
  for (const name of SHARED) geometry.deleteAttribute(name);
  geometry.setIndex(null);
  geometry.dispose();
}

/** Makes bodies and clothes away from the page. People of the same shape share everything but their colours. */
export class Tailor {
  private hands: Hand[];
  private bodies = new Map<string, THREE.BufferGeometry>();
  private closed = false;

  constructor(hands = Math.max(1, Math.min(3, (globalThis.navigator?.hardwareConcurrency ?? 2) - 2))) {
    this.hands = Array.from({ length: hands }, () => new Hand());
  }

  /** Never answers once the studio is closed. */
  dress(look: Look, coarse: number): Promise<THREE.BufferGeometry> {
    // The same shape always goes to the same hand, which has modelled it before.
    let sum = 0;
    for (const letter of shapeOf(look)) sum = (sum * 31 + letter.charCodeAt(0)) % 9973;
    return new Promise((resolve) => this.hands[sum % this.hands.length].take({ look, coarse, done: (made) => {
      if (this.closed) return;
      if (made.body) this.bodies.set(made.key, figureGeometry({ ...made.body, color: made.color }));
      const body = this.bodies.get(made.key)!, geometry = new THREE.BufferGeometry();
      for (const name of SHARED) geometry.setAttribute(name, body.getAttribute(name));
      geometry.setAttribute("color", new THREE.BufferAttribute(made.color, 3));
      geometry.setIndex(body.index);
      resolve(geometry);
    } }));
  }

  dispose() {
    this.closed = true;
    for (const hand of this.hands) hand.stop();
    for (const body of this.bodies.values()) body.dispose();
    this.bodies.clear();
  }
}
