/** One change to the world. The backend checks every field (backend/app/services/scene_edits.py). */
export type EditCommand = { type: string } & Record<string, unknown>;

/** Applies changes as one undo step. Resolves to what it made or changed, or null when it failed. */
export type EditScene = (...commands: EditCommand[]) => Promise<{ objectId?: string; featureId?: string } | null>;

/** The kind of data a card in the Add panel carries while it is dragged into the world. */
export const ASSET_DRAG = "application/x-world-asset";
