/**
 * The files of people in a finished game. A page that was opened from the disk may read no file beside it,
 * so they travel inside a script, `people.js`. This takes the place of `src/viewport/people/files.ts`.
 */
let shelf: Record<string, string> = {}, loading: Promise<void> | null = null;

export const ON_PAGE = true;

const load = () => loading ??= new Promise<void>((resolve, reject) => {
  const script = document.createElement("script");
  script.src = "people.js";
  script.onload = () => { shelf = (window as { ALL_FLOORS_PEOPLE?: Record<string, string> }).ALL_FLOORS_PEOPLE ?? {}; resolve(); };
  script.onerror = () => reject(new Error("people.js is missing"));
  document.head.append(script);
});

/** A picture as an address. Nobody asks for one before somebody's body was read. */
export const pathOf = (file: string) => `data:image/webp;base64,${shelf[file] ?? ""}`;

export async function download(file: string): Promise<ArrayBuffer> {
  await load();
  if (!shelf[file]) throw new Error(`Could not read ${file}.`);
  const text = atob(shelf[file]), bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  // Only the numbers are needed from here on.
  delete shelf[file];
  return bytes.buffer;
}
