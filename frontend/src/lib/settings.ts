/** How the studio works on this PC. Not part of any world. */
export interface Settings {
  /** Degrees from the top to the bottom of the view in the editor. */
  field: number;
  /** How fast the mouse turns the view, next to 1. */
  mouse: number;
  /** The same for looking around in Play. */
  look: number;
  /** How loud a world is in Play, in percent. */
  sound: number;
  /** How loud its music is. */
  music: number;
  /** Steps while snapping, in metres and degrees. */
  moveStep: number;
  turnStep: number;
}

export const MOVE_STEPS = [0.1, 0.25, 0.5, 1, 2, 5, 10], TURN_STEPS = [1, 5, 10, 15, 30, 45, 90];
export const LIMITS = { field: [30, 90], mouse: [0.2, 3], look: [0.2, 3], sound: [0, 100], music: [0, 100] } as const;
export const DEFAULTS: Settings = { field: 52, mouse: 1, look: 1, sound: 70, music: 70, moveStep: 1, turnStep: 15 };
const KEY = "p2w-settings";
/** Play turned this much faster before it had a speed of its own (#525). Somebody who had set one keeps the turn they are used to. */
const WAS_FASTER = 0.55 / 0.35;

export function readSettings(storage: Pick<Storage, "getItem">): Settings {
  try {
    const saved = JSON.parse(storage.getItem(KEY) ?? "null") as Partial<Settings> | null;
    const within = (name: keyof typeof LIMITS) => {
      const value = Number(saved?.[name] ?? DEFAULTS[name]);
      return value >= LIMITS[name][0] && value <= LIMITS[name][1] ? value : DEFAULTS[name];
    };
    const mouse = within("mouse"), look = saved?.look === undefined && mouse !== DEFAULTS.mouse
      ? Math.min(LIMITS.look[1], Math.round(mouse * WAS_FASTER * 10) / 10) : within("look");
    return {
      field: within("field"), mouse, look, sound: within("sound"), music: within("music"),
      moveStep: MOVE_STEPS.find((step) => step === saved?.moveStep) ?? DEFAULTS.moveStep,
      turnStep: TURN_STEPS.find((step) => step === saved?.turnStep) ?? DEFAULTS.turnStep,
    };
  } catch {
    return DEFAULTS;
  }
}

export function saveSettings(storage: Pick<Storage, "setItem">, settings: Settings): void {
  try {
    storage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // A full or blocked storage only means the settings are gone next time.
  }
}
