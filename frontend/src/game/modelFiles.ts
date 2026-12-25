import { Shelf } from "./shelf";

/** The sculpted models in a finished game. This takes the place of `src/viewport/models/files.ts`. */
const shelf = new Shelf("models.js", "ALL_FLOORS_MODELS");

export const readModel = (group: string, name: string): Promise<ArrayBuffer> => shelf.take(`${group}/${name}.glb`);
