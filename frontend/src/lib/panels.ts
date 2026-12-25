/** Which panels are open. The studio remembers them on this PC between visits. */
export const TOOLS = ["maps", "objects", "library", "sky", "water", "plants", "ground", "sound", "spells"] as const;
export type Tool = (typeof TOOLS)[number];

export const DETAILS_TABS = ["world", "terrain", "steps", "checks", "history", "ai", "speed"] as const;
export type DetailsTab = (typeof DETAILS_TABS)[number];

export interface Panels {
  tool: Tool | null;
  details: boolean;
  detailsTab: DetailsTab;
}

const KEY = "p2w-panels";
const CLOSED: Panels = { tool: null, details: false, detailsTab: "world" };

export function readPanels(storage: Pick<Storage, "getItem">): Panels {
  try {
    const saved = JSON.parse(storage.getItem(KEY) ?? "null") as Partial<Panels> | null;
    return {
      tool: TOOLS.find((tool) => tool === saved?.tool) ?? null,
      details: saved?.details === true,
      detailsTab: DETAILS_TABS.find((tab) => tab === saved?.detailsTab) ?? CLOSED.detailsTab,
    };
  } catch {
    return CLOSED;
  }
}

export function savePanels(storage: Pick<Storage, "setItem">, panels: Panels): void {
  try {
    storage.setItem(KEY, JSON.stringify(panels));
  } catch {
    // A full or blocked storage only means the panels open closed next time.
  }
}
