import type { Happening } from "../engine/fight";
import { sideOf, type Ear } from "./hearing";
import type { Shot } from "./recordings";
import type { WorldSound } from "./worldSound";

/** Metres at which something is half as loud as close by. What isn't here carries 18. */
const CARRIES: Partial<Record<Shot, number>> = { "ice-burst": 30, "golem-slam": 32, "golem-roar": 34, "golem-fall": 28, "golem-step": 15 };
/** This many of a kind in one frame are enough for an ear. */
const AT_ONCE = 3;

/** Something heavy that came down: a foot, or a stone of a golem that falls apart. `hard` is how hard, from 0 to 1. */
type Thud = { at: { x: number; z: number }; hard: number };

/** What a fight sounds like. */
export class FightSound {
  constructor(private sound: Pick<WorldSound, "play">) {}

  /** What happened in one frame, heard from where the player is. */
  hear(happened: readonly Happening[], thuds: readonly Thud[], ear: Pick<Ear, "x" | "z" | "yaw">) {
    const count = new Map<Shot, number>();
    const at = (name: Shot, x: number, z: number, loud: number, pitch = 1) => {
      const before = count.get(name) ?? 0, away = Math.hypot(x - ear.x, z - ear.z), heard = loud / (1 + (away / (CARRIES[name] ?? 18)) ** 2);
      if (before >= AT_ONCE || heard < 0.02) return;
      count.set(name, before + 1);
      this.sound.play(name, heard, sideOf(x, z, ear), pitch);
    };
    for (const event of happened) {
      if ("bolt" in event) {
        const { bolt, cast: { bolts } } = event, [x, , z] = bolt.at;
        // Many small ones share the room that a single large one would take, and each has a voice of its own.
        const share = 1 / Math.max(1, bolts.length / 4) ** 0.62, own = 0.9 + bolt.seed * 0.22;
        if (event.what === "forms") at("ice-form", x, z, 0.85 * share, own * 1.35);
        else if (event.what === "leaves") at("ice-fly", x, z, 0.95 * share, own * 1.25);
        else at("ice-hit", x, z, 1.1 * share, own);
      } else if ("cast" in event) {
        if (event.what === "cast") this.sound.play("ice-frost", 0.55, 0, 1.2);
        else at("ice-burst", event.cast.goal[0], event.cast.goal[2], Math.min(1.1, 0.5 + event.cast.bolts.length / 34), event.cast.bolts.length < 6 ? 1.25 : 1);
      } else if ("foe" in event) {
        const { x, z, tall } = event.foe, size = Math.min(1.5, Math.max(0.65, 3.6 / tall));
        if (event.what === "freezes") at("ice-frost", x, z, 0.9);
        else if (event.what === "thaws") at("ice-break", x, z, 0.9);
        else at(({ notices: "golem-roar", swings: "golem-swing", slams: "golem-slam", falls: "golem-fall" } as const)[event.what], x, z, event.what === "swings" ? 0.8 : 1, size);
      } else if (event.what === "hurt") this.sound.play("hurt", 0.9);
    }
    for (const { at: spot, hard } of thuds) at("golem-step", spot.x, spot.z, Math.min(1, 0.3 + hard * 1.2));
  }
}
