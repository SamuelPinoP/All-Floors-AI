import * as THREE from "three";
import type { SceneObject } from "../types";
import type { Live } from "../engine/gameWorld";
import type { Glow } from "./buildings/shape";
import { GAME_PIECES } from "./pieces/gamePieces";

/** How an object is drawn, standing where it was placed: its meshes, and the lamps in it. One marked `still` stays when the rest moves, like a door's frame. */
export interface Drawn { meshes: THREE.Mesh[]; glows: Glow[] }

interface Piece { mesh: THREE.Mesh | THREE.InstancedMesh; from: THREE.Matrix4; still: boolean }
interface Bunch { lives: Live[]; pieces: Piece[]; seen: number[] }
interface Lamp { live: Live; at: THREE.Vector3; colour: THREE.Color; power: number; reach: number; bulbs: THREE.MeshBasicMaterial | null; shown: number }

/** Lamps that light their surroundings at the same time. The nearest ones do; far ones only glow. */
const LIGHTS = 4;
/** What a lamp of power 1 gives, next to the street lamps of the world. */
const POWER = 150;
const UP = new THREE.Vector3(0, 1, 0), ONE = new THREE.Vector3(1, 1, 1), GONE = new THREE.Matrix4().makeScale(0, 0, 0);

const placed = ({ position, rotation_y }: SceneObject, into: THREE.Matrix4) =>
  into.compose(new THREE.Vector3(...position), new THREE.Quaternion().setFromAxisAngle(UP, rotation_y), ONE);

/** Where a live object is now. One that fell turns around its middle; one that didn't stands on its foot. */
function standsNow({ object, home, fallen }: Live, into: THREE.Matrix4): THREE.Matrix4 {
  if (!fallen) return placed(object, into);
  const turn = new THREE.Quaternion(...fallen.turned), foot = new THREE.Vector3(0, -home.size[1] / 2, 0).applyQuaternion(turn);
  return into.compose(foot.add(new THREE.Vector3(...fallen.middle)), turn, ONE);
}

/** Things that look the same share their shape, so a hundred coins cost as much as one. Pieces for games and crates look the same whatever their seed. */
const plain = (asset: SceneObject["asset"]) => (asset && (asset.archetype === "crate" || asset.archetype in GAME_PIECES) ? { ...asset, variant: 0, params: { ...asset.params, seed: 0 } } : asset);
const looksOf = ({ asset, size, color, accent, emissive, material, roof_material, prop_kind, kind, neon, label }: SceneObject) =>
  JSON.stringify([kind, prop_kind, size, color, accent, emissive, neon, material, roof_material, plain(asset), asset?.archetype === "signpost" && label]);

/** The objects that move, shine or go away in Play, drawn apart from the world that stands still. */
export class LiveObjects extends THREE.Group {
  private bunches: Bunch[] = [];
  private lamps: Lamp[] = [];
  private lights: THREE.PointLight[] = [];
  private halos: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial> | null = null;
  private owned: { dispose: () => void }[] = [];

  /** `draw` builds one object. `glow` is the soft picture around a bulb. */
  constructor(lives: Live[], draw: (object: SceneObject) => Drawn, glow: THREE.Texture) {
    super();
    const alike = new Map<string, Live[]>();
    for (const live of lives) {
      const key = live.lit === null ? looksOf(live.home) : live.home.id;
      alike.set(key, [...(alike.get(key) ?? []), live]);
    }
    for (const group of alike.values()) this.show(group, draw);
    this.shine(glow);
    this.update(new THREE.Vector3());
  }

  private show(lives: Live[], draw: (object: SceneObject) => Drawn) {
    const [{ home }] = lives, { meshes, glows } = draw(home), back = placed(home, new THREE.Matrix4()).invert();
    // Windows and car glass look into rooms, which each copy has to work out for itself.
    const share = lives.length > 2 && meshes.every((mesh) => mesh.userData.part !== "panes");
    const shapes = share || lives.length === 1 ? [meshes] : lives.map((live, i) => (i ? draw(live.home).meshes : meshes));
    const bulbs = lives[0].lit === null ? null : this.own(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    const piece = (mesh: THREE.Mesh, count: number, from: THREE.Matrix4): Piece => {
      const look = bulbs && mesh.userData.part === "lights" ? bulbs : mesh.material;
      const shown = count > 1 ? new THREE.InstancedMesh(mesh.geometry, look, count) : new THREE.Mesh(mesh.geometry, look);
      shown.castShadow = mesh.castShadow;
      shown.receiveShadow = mesh.receiveShadow;
      shown.matrixAutoUpdate = false;
      if (shown instanceof THREE.InstancedMesh) {
        shown.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        shown.frustumCulled = false;
        this.owned.push(shown);
      }
      this.own(mesh.geometry);
      this.add(shown);
      mesh.updateMatrix();
      return { mesh: shown, from: from.clone().multiply(mesh.matrix), still: Boolean(mesh.userData.still) };
    };
    if (share) this.bunches.push({ lives, pieces: meshes.map((mesh) => piece(mesh, lives.length, back)), seen: lives.map(() => -1) });
    else lives.forEach((live, i) => this.bunches.push({
      lives: [live], seen: [-1], pieces: shapes[i].map((mesh) => piece(mesh, 1, placed(live.home, new THREE.Matrix4()).invert())),
    }));
    const part = home.parts?.light;
    if (lives[0].lit === null || !part) return;
    const at = glows.length ? new THREE.Vector3(...glows[0].at).applyMatrix4(back) : new THREE.Vector3(0, home.size[1] + 0.15, 0);
    this.lamps.push({ live: lives[0], at, colour: new THREE.Color(part.color ?? "#ffd49a"), power: (part.power ?? 1) * POWER, reach: part.reach ?? 12, bulbs, shown: -1 });
  }

  private shine(glow: THREE.Texture) {
    if (!this.lamps.length) return;
    // Always the same number, because the shaders are made for that many.
    this.lights = this.lamps.slice(0, LIGHTS).map(() => new THREE.PointLight(0xffffff, 0, 10, 2));
    this.add(...this.lights);
    const geometry = this.own(new THREE.BufferGeometry()), zeros = () => new THREE.BufferAttribute(new Float32Array(this.lamps.length * 3), 3);
    geometry.setAttribute("position", zeros());
    geometry.setAttribute("color", zeros());
    this.halos = new THREE.Points(geometry, this.own(new THREE.PointsMaterial({
      map: glow, vertexColors: true, size: 3.2, sizeAttenuation: true, transparent: true, opacity: 0.4,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    })));
    this.halos.frustumCulled = false;
    this.add(this.halos);
  }

  private own<T extends { dispose: () => void }>(item: T): T {
    this.owned.push(item);
    return item;
  }

  /** Put everything where it is now. `eye` is where it's seen from. Says whether something came or went. */
  update(eye: THREE.Vector3): boolean {
    const now = new THREE.Matrix4(), home = new THREE.Matrix4(), matrix = new THREE.Matrix4();
    let changed = false;
    for (const { lives, pieces, seen } of this.bunches) lives.forEach((live, i) => {
      if (seen[i] === live.changes) return;
      seen[i] = live.changes;
      if (live.shown) standsNow(live, now); else now.copy(GONE);
      for (const { mesh, from, still } of pieces) {
        matrix.multiplyMatrices(still && live.shown ? placed(live.home, home) : now, from);
        if (mesh instanceof THREE.InstancedMesh) {
          mesh.setMatrixAt(i, matrix);
          mesh.instanceMatrix.needsUpdate = true;
        } else {
          changed ||= mesh.visible !== live.shown;
          mesh.visible = live.shown;
          mesh.matrix.copy(matrix);
          mesh.matrixWorldNeedsUpdate = true;
        }
      }
    });
    this.light(eye);
    return changed;
  }

  private light(eye: THREE.Vector3) {
    if (!this.halos) return;
    const matrix = new THREE.Matrix4(), { position, color } = this.halos.geometry.attributes;
    const lit = this.lamps.map((lamp, i) => {
      const shine = lamp.live.shown ? lamp.live.lit ?? 0 : 0, at = lamp.at.clone().applyMatrix4(standsNow(lamp.live, matrix));
      position.setXYZ(i, at.x, at.y, at.z);
      color.setXYZ(i, lamp.colour.r * shine, lamp.colour.g * shine, lamp.colour.b * shine);
      if (lamp.shown !== shine) lamp.bulbs?.color.setScalar(0.12 + shine * 2.3);
      lamp.shown = shine;
      return { lamp, at, shine, away: at.distanceTo(eye) };
    }).filter(({ shine }) => shine > 0).sort((a, b) => a.away - b.away);
    position.needsUpdate = color.needsUpdate = true;
    // The last lamp to get a light fades out as the next one comes nearer, so lights don't jump.
    const edge = lit[this.lights.length]?.away ?? Infinity;
    this.lights.forEach((light, i) => {
      const next = lit[i];
      light.intensity = 0;
      if (!next) return;
      light.position.copy(next.at);
      light.color.copy(next.lamp.colour);
      light.distance = next.lamp.reach;
      light.intensity = next.lamp.power * next.shine * (edge === Infinity ? 1 : Math.min(1, (edge - next.away) / Math.max(0.01, edge * 0.25)));
    });
  }

  dispose() {
    this.removeFromParent();
    for (const item of this.owned) item.dispose();
    for (const light of this.lights) light.dispose();
    this.clear();
    this.owned = this.lamps = this.bunches = this.lights = [];
    this.halos = null;
  }
}
