export type DockSide = "left" | "right";

/** Widths in rem, so that larger text gets a wider panel. */
export const DOCK = { least: 16, usual: 20, most: 36 };

export const fitDock = (width: number) => Math.min(DOCK.most, Math.max(DOCK.least, Math.round(width * 4) / 4));

const key = (side: DockSide) => `p2w-dock-${side}`;

/** How wide a side was left on this PC. */
export function readDock(storage: Pick<Storage, "getItem">, side: DockSide): number {
  try {
    const saved = Number(storage.getItem(key(side)));
    return saved > 0 ? fitDock(saved) : DOCK.usual;
  } catch { return DOCK.usual; }
}

export function saveDock(storage: Pick<Storage, "setItem">, side: DockSide, width: number): void {
  try { storage.setItem(key(side), String(width)); } catch { /* It is only as wide as usual next time. */ }
}

/** The width after a key on the edge, or null for a key that does nothing there. The arrows move the edge itself. */
export function dockKey(name: string, side: DockSide, width: number): number | null {
  const out = side === "left" ? 1 : -1;
  if (name === "ArrowRight") return fitDock(width + out);
  if (name === "ArrowLeft") return fitDock(width - out);
  return name === "Home" ? DOCK.least : name === "End" ? DOCK.most : name === "Enter" ? DOCK.usual : null;
}
