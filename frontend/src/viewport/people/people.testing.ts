import { Library } from "./library";

// The studio's own code has no types for Node, which only tests run in.
const { readFile } = await import("node:fs/promises" as string) as { readFile: (path: string) => Promise<Uint8Array> };

/** The files people are made from, read from disk instead of from the studio's server. */
export const library = () => new Library(async (file) => {
  const bytes = await readFile(`public/people/${file}`);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
});
