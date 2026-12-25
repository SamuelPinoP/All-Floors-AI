import { Shelf } from "./shelf";

/** The sounds of a finished game. This takes the place of `src/sound/files.ts`. */
const shelf = new Shelf("sounds.js", "ALL_FLOORS_SOUNDS");

export const readSound = (file: string): Promise<ArrayBuffer> => shelf.take(file, true);
