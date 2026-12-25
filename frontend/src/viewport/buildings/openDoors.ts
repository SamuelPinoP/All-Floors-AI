import * as THREE from "three";
import type { Live } from "../../engine/gameWorld";

interface Hung { live: Live; meshes: THREE.Mesh[] | null; seen: number; ajar: boolean }

const UP = new THREE.Vector3(0, 1, 0), ONE = new THREE.Vector3(1, 1, 1);

/** Whether a door isn't closed. */
export const isAjar = ({ object, home }: Live) => object.rotation_y !== home.rotation_y || object.position.some((value, axis) => value !== home.position[axis]);

/**
 * The doors of buildings that stand open in Play. A closed door is drawn with its building, so a city full of
 * them costs nothing: only one that moves is taken out of it and drawn here.
 */
export class OpenDoors extends THREE.Group {
  private doors: Hung[];

  /** `draw` builds one door around the middle of its foot. `hide` takes it out of its building, or puts it back. */
  constructor(lives: Live[], private draw: (id: string) => THREE.Mesh[], private hide: (id: string, hidden: boolean) => void) {
    super();
    this.doors = lives.map((live) => ({ live, meshes: null, seen: 0, ajar: false }));
  }

  /** Puts every door where it is now. Says whether one began to move or closed again. */
  update(): boolean {
    let changed = false;
    for (const door of this.doors) {
      const { live } = door;
      if (door.seen === live.changes) continue;
      door.seen = live.changes;
      const ajar = isAjar(live);
      if (ajar !== door.ajar) {
        door.ajar = ajar;
        changed = true;
        this.hide(live.home.id, ajar);
        if (ajar && !door.meshes) {
          door.meshes = this.draw(live.home.id);
          for (const mesh of door.meshes) { mesh.matrixAutoUpdate = false; this.add(mesh); }
        }
        for (const mesh of door.meshes ?? []) mesh.visible = ajar;
      }
      if (!ajar) continue;
      const { position: [x, y, z], rotation_y, size } = live.object, rise = y - live.home.position[1], matrix = new THREE.Matrix4();
      // A gate folds up under the top of its hole.
      const left = rise > 0 ? Math.max(0.05, 1 - rise / size[1]) : 1;
      matrix.compose(new THREE.Vector3(x, y - rise + size[1] * (1 - left), z), new THREE.Quaternion().setFromAxisAngle(UP, rotation_y), left < 1 ? new THREE.Vector3(1, left, 1) : ONE);
      for (const mesh of door.meshes ?? []) { mesh.matrix.copy(matrix); mesh.matrixWorldNeedsUpdate = true; }
    }
    return changed;
  }

  dispose() {
    this.removeFromParent();
    for (const { meshes } of this.doors) for (const mesh of meshes ?? []) mesh.geometry.dispose();
    this.doors = [];
    this.clear();
  }
}
