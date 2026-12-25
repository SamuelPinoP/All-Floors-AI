import type * as THREE from "three";
import type { Preview, SceneObject } from "../types";
import { changing, GameWorld, type GameState, type Host, type Live, type PlayerState, type Sounding } from "../engine/gameWorld";
import { Fight, type Look, type Place } from "../engine/fight";
import type { Ground, Physics } from "../engine/physics";
import { loadRapier } from "../engine/rapier";
import { LiveObjects, type Drawn } from "./liveObjects";
import { standOn } from "./buildings/buildings";
import { shapeOf } from "./ground/shape";
import { groundHeight } from "./playWorld";
import type { Walker } from "./walker";
import { waterLevelAt } from "./water";
import catalog from "./models/catalog.json";
import { PROPS } from "./streets/props";
import { rocksOf } from "./scenery/rockPlaces";
import { clutterOf } from "./streets/clutter";

/** The streets of the world on the screen. */
export interface Streets {
  at: (x: number, z: number) => { y: number; up: [number, number, number] } | null;
  shape: () => THREE.BufferGeometry | null;
}

/** Things on a street are drawn on its surface, a little above the land they were put on. In Play what moves is really there. */
function onStreets(preview: Preview, streets: Streets): Preview {
  const live = changing(preview.objects), objects = preview.objects.map((object) => {
    const on = live.has(object.id) && object.kind !== "tree" && object.kind !== "person" ? standOn(object, streets.at) : null;
    return on ? { ...object, position: [object.position[0], on.y, object.position[2]] as SceneObject["position"] } : object;
  });
  return { ...preview, objects };
}

/** The boulders and the small things around streets, as boxes a little narrower than they are, because they are round. */
function lying(preview: Preview, height: (x: number, z: number) => number): NonNullable<Ground["lying"]> {
  const box = (foot: [number, number, number], [w, h, d]: number[], scale: number, turn: number) => ({ foot, size: [w * scale * 0.86, h * scale * 0.94, d * scale * 0.86] as [number, number, number], turn });
  return [
    ...rocksOf(preview).map(({ model, x, y, z, size, turn }) => box([x, y, z], catalog.rocks[model].size, size, turn)),
    ...clutterOf(preview).map(({ model, x, z, up, turn }) => box([x, height(x, z) + up, z], PROPS[model].size, 1, turn)),
  ];
}

/** Whether there is anybody to fight, or anything to fight with. */
const fights = ({ objects, spells }: Preview) => Boolean(spells?.length) || objects.some(({ parts }) => parts?.foe);

/** A world while it's played: the rules that run in it, and the objects they move. */
export class PlayStage {
  readonly game: GameWorld;
  /** Told when something falls onto something, with how hard. */
  knock: ((object: SceneObject, force: number) => void) | null = null;
  /** The objects that are drawn here instead of with the rest of the world. */
  readonly apart: Set<string>;
  readonly objects: LiveObjects;
  private around: Preview | null = null;
  private physics: Physics | null = null;
  private over = false;
  private busy = false;

  /** Enemies, spells and the player's health, in a world that has any of them. */
  readonly fight: Fight | null;

  private preview: Preview;

  /** `draws` says which objects can be drawn apart: plants and people can't. */
  constructor(private saved: Preview, host: Host, private streets: Streets, draws: (object: SceneObject) => boolean, draw: (object: SceneObject) => Drawn, glow: () => THREE.Texture, place: () => Place) {
    const preview = this.preview = onStreets(saved, streets);
    this.game = new GameWorld(preview.objects, host);
    const moving = changing(preview.objects), lives = [...this.game.live.values()].filter(({ home }) => moving.has(home.id) && draws(home));
    this.apart = new Set(lives.map(({ home }) => home.id));
    this.objects = new LiveObjects(lives.filter(({ foe }) => !foe), draw, glow());
    this.fight = fights(preview) ? new Fight(this.game, preview.spells ?? [], place(), () => { host.sendPlayer(null); host.say("You were beaten. Back to the start!", null); }) : null;
    if (preview.objects.some(({ parts }) => parts?.body)) void this.addWeight(host);
  }

  /** Until the physics library is there, everything stands as it was placed. */
  private async addWeight(host: Host) {
    try {
      const [library, { Physics }] = await Promise.all([loadRapier(), import("../engine/physics")]);
      if (this.over) return;
      const { terrain } = this.preview, streets = this.streets.shape(), land = shapeOf(terrain);
      const height = (x: number, z: number) => Math.max(groundHeight(terrain, x, z), this.streets.at(x, z)?.y ?? -Infinity);
      this.physics = new Physics(library, this.game, this.preview.objects, {
        size: terrain.size_m, resolution: land?.side ?? terrain.resolution, heights: land?.heights ?? terrain.heights,
        streets: streets?.index ? { corners: new Float32Array(streets.getAttribute("position").array), triangles: new Uint32Array(streets.index.array) } : null,
        height, water: (x, z) => waterLevelAt(this.preview, x, z), lying: lying(this.saved, height),
      });
      this.physics.onKnock = ({ object }, force) => this.knock?.(object, force);
    } catch (reason) {
      if (!this.over) host.trouble(`Nothing can fall or be pushed: ${reason instanceof Error ? reason.message : String(reason)}`);
    }
  }

  static needed = (preview: Preview) => preview.objects.some(({ parts }) => parts && (parts.motion || parts.light || parts.item || parts.body || parts.sound || parts.rules?.length)) || fights(preview);

  /** The world with everything where it is now, to walk through. */
  get world(): Preview {
    const { solid } = this.game;
    return this.around?.objects === solid ? this.around : (this.around = { ...this.preview, objects: solid, drawn: this.saved });
  }

  /** One frame, before the player moves. `wish` is where they want to go. Returns the player, carried by whatever they stand on. */
  update(delta: number, walk: Walker, feet: number, wish: { x: number; z: number }, look: Look): Walker {
    const player: PlayerState = { x: walk.x, y: feet, z: walk.z, on: walk.on ?? null, wish }, moved = this.game.update(delta, player);
    const under = player.on ? this.game.live.get(player.on) : undefined, from = under && [...under.object.position];
    this.fight?.update(delta, player, look);
    this.physics?.update(delta, player);
    const x = (moved?.x ?? 0) + (from ? under!.object.position[0] - from[0] : 0), z = (moved?.z ?? 0) + (from ? under!.object.position[2] - from[2] : 0);
    return x || z ? { ...walk, x: walk.x + x, z: walk.z + z } : walk;
  }

  /** Put everything where it is now, seen from `eye`. Says whether shadows far from the player have to be drawn again. */
  draw(eye: THREE.Vector3): boolean {
    const settled = this.busy && !this.physics?.busy;
    this.busy = this.physics?.busy ?? false;
    return this.objects.update(eye) || settled;
  }

  sounding(): Sounding[] { return this.game.sounding(); }
  usable(): Live | null { return this.game.usable(); }
  use(): boolean { return this.game.use(); }
  save(): GameState { return this.game.save(); }
  load(state: GameState) { this.game.load(state); }
  dispose() {
    this.over = true;
    this.physics?.dispose();
    this.physics = null;
    this.objects.dispose();
  }
}
