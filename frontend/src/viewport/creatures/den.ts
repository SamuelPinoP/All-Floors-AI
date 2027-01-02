import * as THREE from "three";
import { Foe } from "../../engine/foes";
import type { SceneObject } from "../../types";
import type { Model as Finished } from "../models/library";
import { finished, type Model, type Sculpted } from "./build";
import { coatOf, SHELL_COUNT, type Coat } from "./coat";
import { Creature } from "./creature";
import { planned } from "./kinds";
import { recipeOf, sculpt } from "./recipe";

interface Order { key: string; done: (made: Sculpted) => void; failed: (problem: Error) => void }
let worker: Worker | null = null, blocked = typeof Worker === "undefined", next = 0;
const orders = new Map<number, Order>();
const here = ({ key, done, failed }: Order) => { try { done(sculpt(key)); } catch (problem) { failed(problem as Error); } };

/** Modelling takes a second or so, and the studio goes on meanwhile. Tests, and browsers that block workers, do it on the page. */
function away(key: string): Promise<Sculpted> {
  return new Promise((done, failed) => {
    const order = { key, done, failed };
    if (blocked) return here(order);
    if (!worker) {
      worker = new Worker(new URL("./creature.worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = ({ data: { id, made, problem } }: MessageEvent<{ id: number; made?: Sculpted; problem?: string }>) => {
        const known = orders.get(id);
        orders.delete(id);
        if (made) known?.done(made); else known?.failed(new Error(problem));
      };
      worker.onerror = () => { blocked = true; worker?.terminate(); worker = null; const left = [...orders.values()]; orders.clear(); left.forEach(here); };
    }
    orders.set(next, order);
    worker.postMessage({ id: next++, key });
  });
}

/** How many models stay ready, beside those that are in use. */
const KEPT = 24;
const models = new Map<string, Promise<Model>>();

/** The model of a creature. All that are alike share it. */
export function creatureModel(key: string): Promise<Model> {
  const known = models.get(key), model = known ?? away(key).then(finished);
  // The ones that were used last stay.
  models.delete(key);
  models.set(key, model);
  if (!known) model.catch(() => models.delete(key));
  for (const old of [...models.keys()].slice(0, Math.max(0, models.size - KEPT))) models.delete(old);
  return model;
}

/** What the coat on each of a model's materials is like. */
export function coatLooks(key: string, model: Model): { grain: number; iris: THREE.Color; glow: THREE.Color | null; orbs: boolean; slit: boolean }[] {
  const recipe = recipeOf(key), { grain, slit, orbs, glows } = planned(recipe), iris = new THREE.Color(recipe.materials.glow), glow = glows ? iris.clone().multiplyScalar(2.4) : null;
  return model.parts.map(({ kind }, i) => ({ grain: i ? (kind === "bark" ? 0.03 : 0.014) : grain, iris, glow: i ? null : glow, orbs: Boolean(orbs), slit: Boolean(slit) }));
}

/** A coat for each of a model's materials. */
export const coatsOf = (key: string, model: Model, unit = 1): Coat[] => coatLooks(key, model).map((look, i) => coatOf(model.parts[i].kind, { ...look, unit }));

/** One that stands still, for a world that isn't played: everything where its bones are, and a metre tall. */
export async function standing(key: string): Promise<Finished> {
  const model = await creatureModel(key), { tall } = model.body, coats = coatsOf(key, model, tall);
  const foe = new Foe({}, { id: "still", kind: "prop", prop_kind: "creature", position: [0, 0, 0], size: [1, tall, 1], rotation_y: 0, label: "" } as unknown as SceneObject), one = new Creature(model, coats, foe, 1);
  one.update(0.02, new THREE.Vector3(0, 1, 3), () => 0, 0);
  const moves = model.body.joints.map(({ name, at: [x, y, z] }) => one.bones[name].matrixWorld.clone().multiply(new THREE.Matrix4().makeTranslation(-x, -y, -z)).premultiply(new THREE.Matrix4().makeScale(1 / tall, 1 / tall, 1 / tall)));
  const [first, ...also] = model.parts.flatMap(({ levels }, i): Finished[] => {
    const still = levels.map((level) => posed(level, moves)), { base, shells } = coats[i], name = `creature_${i}`;
    return [{ name, levels: still, material: base }, ...(shells ? [{ name: `${name}_hair`, levels: still.slice(0, 2), material: shells, layers: SHELL_COUNT }] : [])];
  });
  one.leave();
  return { ...first, also };
}

function posed(source: THREE.BufferGeometry, moves: THREE.Matrix4[]): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry(), { position, normal, way, skinIndex, skinWeight, coatColor, coat, eyeAt } = source.attributes, many = position.count;
  for (const name of ["coatColor", "coat", "coatGlow", "eyeAt"]) geometry.setAttribute(name, source.getAttribute(name));
  geometry.setIndex(source.index);
  const [spots, normals, ways, colors] = [0, 1, 2, 3].map(() => new Float32Array(many * 3)), spot = new THREE.Vector3(), turn = new THREE.Matrix4(), sum = turn.elements;
  for (let i = 0; i < many; i++) {
    sum.fill(0);
    for (let j = 0; j < 4; j++) { const share = skinWeight.getComponent(i, j); if (share) { const from = moves[skinIndex.getComponent(i, j)].elements; for (let k = 0; k < 16; k++) sum[k] += from[k] * share; } }
    spot.fromBufferAttribute(position, i).applyMatrix4(turn).toArray(spots, i * 3);
    spot.fromBufferAttribute(normal, i).transformDirection(turn).toArray(normals, i * 3);
    spot.fromBufferAttribute(way, i).transformDirection(turn).toArray(ways, i * 3);
    // What another program shows, which knows nothing of coats: its colour, darker where less light comes.
    const eye = eyeAt.getX(i) || eyeAt.getY(i) || eyeAt.getZ(i) ? 0.02 : 0, shade = (0.38 + 0.62 * coatColor.getW(i)) * (coat.getX(i) > 0.002 ? 0.8 : 0.9);
    for (let k = 0; k < 3; k++) colors[i * 3 + k] = eye || Math.min(1, coatColor.getComponent(i, k) * shade);
  }
  for (const [name, values] of [["position", spots], ["normal", normals], ["way", ways], ["color", colors]] as const) geometry.setAttribute(name, new THREE.BufferAttribute(values, 3));
  return geometry;
}
