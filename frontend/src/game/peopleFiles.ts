import { Shelf } from "./shelf";

/** The files of people in a finished game. This takes the place of `src/viewport/people/files.ts`. */
const shelf = new Shelf("people.js", "ALL_FLOORS_PEOPLE");

export const ON_PAGE = true;

/** A picture as an address. Nobody asks for one before somebody's body was read. */
export const pathOf = (file: string) => `data:image/webp;base64,${shelf.text(file)}`;

export const download = (file: string): Promise<ArrayBuffer> => shelf.take(file);
