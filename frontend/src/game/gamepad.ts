/** What a standard gamepad asks for this frame. Sticks go from -1 to 1. */
export interface PadState {
  forward: number;
  right: number;
  run: boolean;
  /** How far to turn the view, in pixels of a moved mouse. */
  lookAcross: number;
  lookDown: number;
  /** Buttons that went down since the last look. */
  pressed: Set<PadButton>;
  /** Buttons that are down. */
  held: Set<PadButton>;
}

export type PadButton = "jump" | "back" | "use" | "view" | "aim" | "cast" | "menu" | "up" | "down";

/** Places in the browser's standard layout: A, B, X, Y, the two buttons above the triggers, start and the cross. */
const BUTTONS: Record<PadButton, number> = { jump: 0, back: 1, use: 2, view: 3, aim: 4, cast: 5, menu: 9, up: 12, down: 13 };
const RUN = [6, 7, 10];
/** A worn stick never rests exactly in the middle. */
const REST = 0.16;
const LOOK_SPEED = 620;

type Pad = { connected: boolean; axes: readonly number[]; buttons: readonly { pressed: boolean }[] };

/** One stick, still in the middle and smooth from there on. */
export function stick(x = 0, y = 0): [number, number] {
  const push = Math.hypot(x, y);
  if (push < REST) return [0, 0];
  const strength = Math.min(1, (push - REST) / (1 - REST)) / push;
  return [x * strength, y * strength];
}

export class PadReader {
  private held = new Set<PadButton>();

  /** Null while no gamepad is connected. */
  read(pads: readonly (Pad | null)[], delta: number): PadState | null {
    const pad = pads.find((item) => item?.connected && item.axes.length >= 2);
    if (!pad) return null;
    const [right, back] = stick(pad.axes[0], pad.axes[1]), [across, down] = stick(pad.axes[2], pad.axes[3]);
    const pressed = new Set<PadButton>(), held = new Set<PadButton>();
    for (const [name, place] of Object.entries(BUTTONS) as [PadButton, number][]) {
      if (!pad.buttons[place]?.pressed) continue;
      held.add(name);
      if (!this.held.has(name)) pressed.add(name);
    }
    this.held = held;
    return { forward: -back, right, run: RUN.some((place) => pad.buttons[place]?.pressed), pressed, held,
      lookAcross: across * LOOK_SPEED * delta, lookDown: down * LOOK_SPEED * delta };
  }
}
