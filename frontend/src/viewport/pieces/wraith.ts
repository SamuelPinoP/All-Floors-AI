import * as THREE from "three";
import { paint, type Paint, type Point, type Shape } from "../buildings/shape";
import { CAPE, CLOAK, EYES, hand, HOOD, mask, NECK, RAGS, RING, sew, shard, SHOULDER, SLEEVE, STANDS } from "../foes/wraithShape";
import type { Piece } from "../streets/furniture";

const BONE = new THREE.Color(0xb9ad95), IRON = new THREE.Color(0x4a4d52);

/** The wraith as it waits in a world that isn't played: the same cloak, mask and ring, standing still. */
export function wraith(shape: Shape, { w, h, d, body, glow, fine }: Piece) {
  // It keeps its own shape and stands as tall as it is told to.
  const tall = h / STANDS, size = new THREE.Vector3(w / 1.5 || tall, tall, d / 1.4 || tall), finer = fine > 1 ? 0.45 : 0.3, place = new THREE.Matrix4();
  /** Puts a shape in, `two` with its inside as well. */
  const put = (made: THREE.BufferGeometry, look: (light: number) => Paint, at: THREE.Matrix4, two = false) => {
    const spot = made.getAttribute("position"), light = made.getAttribute("color"), order = made.index?.array ?? Array.from({ length: spot.count }, (_, i) => i), one = new THREE.Vector3(), turned = at.determinant() < 0;
    const point = (i: number): Point => one.fromBufferAttribute(spot, i).applyMatrix4(at).multiply(size).toArray() as Point, faces: { corners: [Point, Point, Point, Point]; look: Paint }[] = [], inner: typeof faces = [];
    for (let i = 0; i + 2 < order.length; i += 3) {
      const [a, b, c] = turned ? [order[i], order[i + 2], order[i + 1]] : [order[i], order[i + 1], order[i + 2]], shine = light ? (light.getX(a) + light.getX(b) + light.getX(c)) / 3 : 1;
      faces.push({ corners: [point(a), point(b), point(c), point(c)], look: look(shine) });
      if (two) inner.push({ corners: [point(a), point(c), point(b), point(b)], look: look(shine * 0.22) });
    }
    shape.curved(faces, 1.2);
    if (two) shape.curved(inner, 1.2);
    made.dispose();
  };
  const wool = (light: number): Paint => paint("cloth", body, light), rag = (light: number): Paint => paint("cloth", body.clone().lerp(new THREE.Color(0x0c0b0c), 0.55), light), bone = (light: number): Paint => paint("plain", BONE, light);
  put(sew(CLOAK, finer), wool, place.identity(), true);
  put(sew(RAGS, finer), rag, place, true);
  put(sew(CAPE, finer), wool, place, true);
  const head = new THREE.Matrix4().makeTranslation(0, NECK, 0.02);
  put(sew(HOOD, Math.max(0.5, finer)), wool, head, true);
  put(mask(14, 22), bone, head);
  for (const side of [1, -1]) {
    const arm = new THREE.Matrix4().makeTranslation(side * SHOULDER[0], SHOULDER[1], SHOULDER[2]).multiply(place.makeRotationFromEuler(new THREE.Euler(-0.2, 0, side * 0.14))).multiply(new THREE.Matrix4().makeScale(side, 1, 1));
    put(sew(SLEEVE, 0.5), wool, arm, true);
    put(hand(fine > 1 ? 4 : 3), bone, arm);
  }
  const iron = (): Paint => paint("enamel", IRON), axis = new THREE.Vector3(0, 0, 1);
  for (const { x, y, z, turn, size: large } of RING) put(shard(), iron, head.clone().multiply(place.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(axis, turn), new THREE.Vector3().setScalar(large))));
  for (const { x, y, turn } of EYES) {
    const corner = (along: number, over: number): Point => [(x + along * Math.cos(turn) - over * Math.sin(turn)) * size.x, (NECK + 0.255 + y + along * Math.sin(turn) + over * Math.cos(turn)) * size.y, 0.204 * size.z];
    shape.light([corner(-0.028, 0), corner(0, -0.006), corner(0.028, 0), corner(0, 0.006)], glow.clone().multiplyScalar(1.6));
  }
}
