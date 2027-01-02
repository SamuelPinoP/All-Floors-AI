import * as THREE from "three";
import type { MaterialSettings } from "../types";
import { pbrMaterial } from "./pbr";
import { Booth } from "./portrait";

/** How often a surface goes round on the wall of its picture, whatever it covers in the world. */
const AGAIN = 2;

/** A ball and a wall that wear a surface, to see its colour, its shine and how it goes on beside itself. */
export async function surfaceLook(renderer: THREE.WebGLRenderer, settings: MaterialSettings, wide: number, tall: number): Promise<HTMLCanvasElement> {
  const made: Array<{ dispose: () => void }> = [], manager = new THREE.LoadingManager(), here = Object.values(settings.maps).some(Boolean);
  const loaded = here ? new Promise<void>((done) => { manager.onLoad = done; }) : Promise.resolve();
  const material = pbrMaterial(settings, (item) => { made.push(item); return item; }, manager);
  await loaded;
  const on = (shape: THREE.BufferGeometry, across: number, up: number) => {
    const uv = shape.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * across, uv.getY(i) * up);
    made.push(shape);
    return new THREE.Mesh(shape, material);
  };
  const wall = on(new THREE.PlaneGeometry(2.4, 2.4), AGAIN, AGAIN), ball = on(new THREE.SphereGeometry(0.62, 64, 48), AGAIN * 1.6, AGAIN * 0.8), thing = new THREE.Group();
  wall.position.set(0, 1.2, -0.9);
  ball.position.set(0.55, 0.63, 0.15);
  thing.add(wall, ball);
  const booth = new Booth(renderer, thing), camera = new THREE.PerspectiveCamera(30, wide / tall, 0.1, 50);
  camera.position.set(-0.7, 1.5, 4.4);
  camera.lookAt(0, 1.13, -0.5);
  const picture = booth.take(camera, wide, tall);
  booth.dispose();
  for (const item of made) item.dispose();
  return picture;
}
