import { Shelf } from "./shelf";

/** The finished models in a game. This takes the place of `src/viewport/models/files.ts`. */
const shelf = new Shelf("models.js", "ALL_FLOORS_MODELS");

export const readModel = (file: string): Promise<ArrayBuffer> => shelf.take(file);
