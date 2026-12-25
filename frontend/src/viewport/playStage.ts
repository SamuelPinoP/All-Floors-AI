import type * as THREE from "three";
import type { Preview, SceneObject } from "../types";
import { changing, GameWorld, type GameState, type Host, type Live } from "../engine/gameWorld";
import { LiveObjects, type Drawn } from "./liveObjects";
import type { Walker } from "./walker";

/** A world while it's played: the rules that run in it, and the objects they move. */
export class PlayStage {
  readonly game: GameWorld;
  /** The objects that are drawn here instead of with the rest of the world. */
  readonly apart: Set<string>;
  readonly objects: LiveObjects;
  private around: Preview | null = null;

  /** `draws` says which objects can be drawn apart: plants and people can't. */
  constructor(private preview: Preview, host: Host, draws: (object: SceneObject) => boolean, draw: (object: SceneObject) => Drawn, glow: () => THREE.Texture) {
    this.game = new GameWorld(preview.objects, host);
    const moving = changing(preview.objects), lives = [...this.game.live.values()].filter(({ home }) => moving.has(home.id) && draws(home));
    this.apart = new Set(lives.map(({ home }) => home.id));
    this.objects = new LiveObjects(lives, draw, glow());
  }

  static needed = ({ objects }: Preview) => objects.some(({ parts }) => parts && (parts.motion || parts.light || parts.item || parts.rules?.length));

  /** The world with everything where it is now, to walk through. */
  get world(): Preview {
    const { solid } = this.game;
    return this.around?.objects === solid ? this.around : (this.around = { ...this.preview, objects: solid, drawn: this.preview });
  }

  /** One frame, before the player moves. Returns the player, carried by whatever they stand on. */
  update(delta: number, walk: Walker, feet: number): Walker {
    const moved = this.game.update(delta, { x: walk.x, y: feet, z: walk.z, on: walk.on ?? null });
    return moved ? { ...walk, x: walk.x + moved.x, z: walk.z + moved.z } : walk;
  }

  usable(): Live | null { return this.game.usable(); }
  use(): boolean { return this.game.use(); }
  save(): GameState { return this.game.save(); }
  load(state: GameState) { this.game.load(state); }
  dispose() { this.objects.dispose(); }
}
