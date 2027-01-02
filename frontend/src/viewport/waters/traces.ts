/** What a body does to the water around it, so that rings, foam and sounds all follow the same moments. */
export type Trace = "enter" | "fall" | "step" | "run" | "wade" | "stroke" | "tread" | "dive" | "surface" | "leave";
export interface Happened {
  what: Trace;
  /** From 0 to 1. */
  strength: number;
}

/** How a body is in the water in this frame. */
export interface Wet {
  /** Metres of water over the feet, 0 on dry land. Someone who swims is in it to the neck. */
  deep: number;
  swims: boolean;
  /** Metres under the height where they float. */
  dive: number;
  /** Metres per second over the ground, and downwards. */
  pace: number;
  sinks: number;
  /** In the air, over the water. */
  flies: boolean;
}

/** Metres from one step to the next, as somebody wades. */
const stepLength = (pace: number) => 0.62 + pace * 0.14;
/** Somebody with their ankles wet is in the water. */
const WET = 0.06;

export class Traces {
  private last: Wet = { deep: 0, swims: false, dive: 0, pace: 0, sinks: 0, flies: false };
  private walked = 0;
  private strokes = 0;
  private waited = 0;

  /** Metres of water over the feet a moment ago. */
  get deep(): number { return this.last.flies ? 0 : this.last.deep; }

  /** Start anew, for example after somebody was put somewhere else. */
  reset(now: Wet) { this.last = now; this.walked = this.strokes = this.waited = 0; }

  /** What happened since the last frame. `stroke` is how far through a stroke the body is, or null when nobody draws it. */
  update(delta: number, now: Wet, stroke: number | null): Happened[] {
    const { last } = this, found: Happened[] = [], say = (what: Trace, strength: number) => { found.push({ what, strength: Math.max(0, Math.min(1, strength)) }); };
    const wet = !now.flies && now.deep > WET, before = !last.flies && last.deep > WET;
    if (wet && !before) {
      const speed = Math.max(last.sinks, now.sinks);
      if (speed > 1.6 || now.swims) say("fall", 0.25 + speed / 9);
      else say("enter", 0.25 + now.pace / 9);
      this.walked = 0;
    } else if (!wet && before) say("leave", last.swims || last.deep > 0.7 ? 0.9 : 0.35);
    else if (wet && now.swims) {
      if (last.dive <= 0.4 && now.dive > 0.4 && now.sinks > 0) say("dive", 0.6);
      if (last.dive > 0.25 && now.dive <= 0.25) say("surface", 0.6);
      if (now.pace > 0.5 && now.dive < 0.4) {
        // One hand goes in at 0, the other in the middle.
        const at = stroke ?? (this.strokes += delta * (0.36 + now.pace * 0.155)) % 1, was = stroke === null ? (at - delta * (0.36 + now.pace * 0.155) + 1) % 1 : this.strokes;
        if (was > at || was < 0.5 && at >= 0.5) say("stroke", 0.25 + now.pace / 5);
        if (stroke !== null) this.strokes = stroke;
      } else if ((this.waited += delta) > 1.25 && now.dive < 0.4) { this.waited = 0; say("tread", 0.3); }
    } else if (wet) {
      this.walked += now.pace * delta;
      if (this.walked > stepLength(now.pace)) {
        this.walked = 0;
        say(now.deep > 0.45 ? "wade" : now.pace > 4.6 ? "run" : "step", 0.2 + now.pace / 9 + now.deep * 0.25);
      }
    }
    this.last = { ...now };
    return found;
  }
}
