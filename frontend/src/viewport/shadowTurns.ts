/** What the sun's layers of shadows need before the next picture, the sharpest layer first. */
export interface ShadowNeed {
  /** Drawn at least once. A layer without a picture can't wait. */
  drawn: boolean;
  /** When it was drawn last, in milliseconds. */
  at: number;
  /** It covers another place, the sun went on, or something in the world changed. */
  wanted: boolean;
  /** It follows somebody who walks, so it is drawn for every picture. */
  always: boolean;
}

/** Milliseconds that a layer rests before it is drawn again. The wider ones show changes less, and cost the most. */
export const REST = [100, 300, 900];

/**
 * Which layers to draw for this picture. All of them at once would stop the picture for a moment, again and again
 * while somebody flies. So they take turns: one for each picture, and the one that has waited longest goes first.
 * With `all`, nothing waits: a photo gets one picture only.
 */
export function shadowTurns(needs: ShadowNeed[], now: number, all = false): number[] {
  const due: number[] = [], waiting: number[] = [];
  needs.forEach(({ drawn, at, wanted, always }, index) => {
    if (always || !drawn || (all && wanted)) due.push(index);
    else if (wanted && now - at >= REST[Math.min(index, REST.length - 1)]) waiting.push(index);
  });
  const next = waiting.sort((a, b) => needs[a].at - needs[b].at)[0];
  return next === undefined ? due : [...due, next];
}
