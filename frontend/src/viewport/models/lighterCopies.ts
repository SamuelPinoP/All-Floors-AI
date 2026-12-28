import * as THREE from "three";
import type { Model } from "./library";
import { lighter, type Goal, type Light } from "./simplify";

/** What a worker is asked to make lighter: the numbers that `lighter` takes. */
export type Order = [position: Float32Array, looks: Float32Array, corners: Uint32Array, goals: Goal[]];

/** Under this many triangles a model costs nothing to draw whole. */
const SMALL = 600;
/** How much turning and changing colour counts as moving, when a side is folded. */
const TURN = 0.4, COLOUR = 0.3;

const made = new WeakMap<Model, Promise<boolean>>();

/**
 * Gives a model that came with one level two more, with about a half and an eighth of its triangles, and
 * says whether it did. The full one stays as it is. It happens once for each model, away from the page.
 */
export function lighten(model: Model): Promise<boolean> {
  let making = made.get(model);
  if (!making) made.set(model, making = add(model).catch(() => false));
  return making;
}

/** A picture with holes, such as leaves on a card, has no shape that could be told with fewer triangles. */
const cutOut = ({ material }: Model) => material.alphaTest > 0 || material.transparent && material.map !== null;

async function add(model: Model): Promise<boolean> {
  if (model.levels.length > 1) return false;
  // Parts are thinned out together, so no gap opens where two materials meet.
  const all = [model, ...model.also ?? []], parts = all.filter((part) => !cutOut(part) && part.levels[0].index?.count);
  const shapes = parts.map(({ levels: [shape] }) => shape), points = shapes.reduce((sum, { attributes }) => sum + attributes.position.count, 0), total = shapes.reduce((sum, { index }) => sum + index!.count, 0) / 3;
  if (total < SMALL) return false;
  const position = new Float32Array(points * 3), looks = new Float32Array(points * 6), corners = new Uint32Array(total * 3), size = model.made?.size.toArray() ?? [1, 1, 1], most = Math.max(...size), starts: number[] = [];
  let point = 0, corner = 0;
  for (const { attributes: { position: at, normal, color }, index } of shapes) {
    starts.push(point);
    for (let i = 0; i < index!.count; i++) corners[corner++] = index!.getX(i) + point;
    for (let i = 0; i < at.count; i++, point++) for (let k = 0; k < 3; k++) {
      position[point * 3 + k] = at.getComponent(i, k) * size[k] / most;
      looks[point * 6 + k] = normal.getComponent(i, k) * TURN;
      looks[point * 6 + 3 + k] = color ? color.getComponent(i, k) * COLOUR : 0;
    }
  }
  const levels = await away([position, looks, corners, [{ triangles: Math.floor(total / 2), error: 0.006 }, { triangles: Math.floor(total / 8), error: 0.025 }]]);
  if (levels[1].corners.length / 3 > total * 0.8) return false;
  for (const { corners: left, into } of levels) {
    const own: number[][] = shapes.map(() => []);
    for (const at of left) {
      let part = starts.length - 1;
      while (starts[part] > at) part--;
      own[part].push(at - starts[part]);
    }
    for (const part of all) {
      const which = parts.indexOf(part);
      part.levels.push(which < 0 ? part.levels[0] : only(shapes[which], own[which], into.subarray(starts[which], starts[which + 1] ?? points).map((at) => at - starts[which])));
    }
  }
  return true;
}

/**
 * A shape with only these corners, and only the points that they need. A point faces the way that the
 * surface did on average which it stands for, so the light on a lighter copy falls as on the full one.
 */
function only(shape: THREE.BufferGeometry, corners: number[], into: Uint32Array): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry(), numbers = new Map<number, number>(), index = corners.map((at) => { const known = numbers.get(at) ?? numbers.size; numbers.set(at, known); return known; }), kept = [...numbers.keys()];
  for (const [name, attribute] of Object.entries(shape.attributes)) {
    const size = attribute.itemSize, values = new Float32Array(Math.max(1, kept.length) * size);
    kept.forEach((at, i) => { for (let k = 0; k < size; k++) values[i * size + k] = attribute.getComponent(at, k); });
    geometry.setAttribute(name, new THREE.BufferAttribute(values, size));
  }
  const { position, normal } = shape.attributes, full = shape.index!, faces = geometry.getAttribute("normal"), [a, b, c] = [0, 1, 2].map(() => new THREE.Vector3());
  if (corners.length) faces.array.fill(0);
  for (let i = 0; i + 2 < full.count; i += 3) {
    const own = [0, 1, 2].map((k) => full.getX(i + k));
    [a, b, c].forEach((corner, k) => corner.fromBufferAttribute(position, own[k]));
    const area = b.sub(a).cross(c.sub(a)).length() + 1e-12;
    for (const at of own) {
      const to = numbers.get(into[at]);
      if (to !== undefined) faces.setXYZ(to, faces.getX(to) + normal.getX(at) * area, faces.getY(to) + normal.getY(at) * area, faces.getZ(to) + normal.getZ(at) * area);
    }
  }
  geometry.normalizeNormals();
  return geometry.setIndex(index);
}

let worker: Worker | null = null, next = 0;
const waiting = new Map<number, { order: Order; done: (levels: Light[]) => void }>();

/** Tests, and browsers that block workers, do it on the page. */
function away(order: Order): Promise<Light[]> {
  if (typeof Worker === "undefined") return Promise.resolve(lighter(...order));
  if (!worker) {
    worker = new Worker(new URL("./lighter.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data: { id, levels } }: MessageEvent<{ id: number; levels: Light[] }>) => { waiting.get(id)?.done(levels); waiting.delete(id); };
    worker.onerror = () => { for (const { order: missed, done } of waiting.values()) done(lighter(...missed)); waiting.clear(); };
  }
  return new Promise((done) => {
    waiting.set(next, { order, done });
    worker!.postMessage({ id: next++, order });
  });
}
