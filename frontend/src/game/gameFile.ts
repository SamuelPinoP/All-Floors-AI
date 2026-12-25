import type { Preview } from "../types";

/**
 * What a finished game holds. `backend/app/engines/game_export.py` writes it into `world.js`, a script
 * and not a data file, because a browser may not read files that lie beside a page opened from the disk.
 */
export interface GameFile {
  format: "all-floors-game";
  version: number;
  id: string;
  title: string;
  author: string;
  /** What the guide says first. */
  about: string;
  /** The object a player has to find, or null to only explore. */
  goal: string | null;
  /** The game is won when everything is picked up. */
  collect?: boolean;
  preview: Preview;
}

/** The newest game file this player can read. */
export const GAME_VERSION = 1;

export function readGame(value: unknown): GameFile {
  const game = value as Partial<GameFile> | undefined;
  if (game?.format !== "all-floors-game" || !game.preview?.terrain?.heights?.length || !game.id) {
    throw new Error("world.js is missing or damaged. Unzip the whole game again, then open index.html.");
  }
  if (typeof game.version !== "number" || game.version > GAME_VERSION) {
    throw new Error("This world was made for a newer player. Export the game again with All Floors AI.");
  }
  return { ...(game as GameFile), title: game.title || "Untitled world", author: game.author ?? "", about: game.about ?? "",
    goal: game.preview.objects.some((object) => object.id === game.goal) ? game.goal! : null };
}
