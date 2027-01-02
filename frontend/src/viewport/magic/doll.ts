import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { Foe } from "../../engine/foes";
import type { Live } from "../../engine/gameWorld";

/** A model read from a file, with whatever it can do by itself. */
export interface Brought { group: THREE.Object3D; clips: THREE.AnimationClip[] }

export async function bring(file: Blob): Promise<Brought> {
  const { scene, animations } = await new GLTFLoader().parseAsync(await file.arrayBuffer(), "");
  scene.traverse((part) => {
    if (!(part instanceof THREE.Mesh)) return;
    part.castShadow = part.receiveShadow = true;
    // Somebody who moves is measured standing still, so they would be left out near the edge of the picture.
    part.frustumCulled = false;
  });
  return { group: scene, clips: animations };
}

/** Gives back everything that a model took. */
export function letGo({ group }: Brought) {
  group.traverse((part) => {
    if (!(part instanceof THREE.Mesh)) return;
    part.geometry.dispose();
    for (const look of [part.material].flat() as THREE.Material[]) {
      for (const value of Object.values(look)) if (value instanceof THREE.Texture) value.dispose();
      look.dispose();
    }
  });
}

/** An enemy whose body isn't made for fighting: a chest that hops, or a person. It stands where the fight has it. */
export class Doll extends THREE.Group {
  private player: THREE.AnimationMixer | null = null;
  private clips = new Map<string, THREE.AnimationAction>();
  private playing = "";

  constructor(private model: Brought, private live: Live, private foe: Foe) {
    super();
    this.add(model.group);
    if (foe.stiff || !model.clips.length) return;
    this.player = new THREE.AnimationMixer(model.group);
    for (const clip of model.clips) this.clips.set(clip.name, this.player.clipAction(clip));
  }

  update(delta: number) {
    const { foe, live: { fallen, home } } = this;
    if (fallen) {
      // What moves as one piece turns around its middle.
      this.quaternion.set(...fallen.turned);
      this.position.set(0, -home.size[1] / 2, 0).applyQuaternion(this.quaternion).add(new THREE.Vector3(...fallen.middle));
    } else {
      this.position.set(foe.x, foe.y, foe.z);
      this.rotation.set(foe.doing === "strike" ? 0.22 * Math.sin(Math.min(1, foe.since / 1.1) * Math.PI) : 0, foe.turn, 0, "YXZ");
    }
    if (!this.player) return;
    const next = foe.pace > 2.6 ? "Run" : foe.pace > 0.15 ? "Walk" : "Stand", action = this.clips.get(next);
    if (next !== this.playing && action) {
      const before = this.clips.get(this.playing);
      action.reset().play();
      if (before) before.crossFadeTo(action, 0.25, false);
      this.playing = next;
    }
    // Their legs keep up with the ground.
    action?.setEffectiveTimeScale(next === "Walk" ? foe.pace / 1.3 : next === "Run" ? foe.pace / 4.2 : 1);
    this.player.update(foe.frozen > 0 ? 0 : delta);
  }

  /** The model can stand somewhere else afterwards. */
  dispose() {
    this.player?.stopAllAction();
    this.removeFromParent();
    this.model.group.removeFromParent();
  }
}
