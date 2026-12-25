/**
 * The finished models in a game. A page that was opened from the disk may read no file beside it, so they
 * travel inside a script, `models.js`. This takes the place of `src/viewport/models/files.ts`.
 */
let shelf: Record<string, string> = {}, loading: Promise<void> | null = null;

const load = () => loading ??= new Promise<void>((resolve, reject) => {
  const script = document.createElement("script");
  script.src = "models.js";
  script.onload = () => { shelf = (window as { ALL_FLOORS_MODELS?: Record<string, string> }).ALL_FLOORS_MODELS ?? {}; resolve(); };
  script.onerror = () => reject(new Error("models.js is missing"));
  document.head.append(script);
});

export async function readModel(file: string): Promise<ArrayBuffer> {
  await load();
  if (!shelf[file]) throw new Error(`Could not read ${file}.`);
  const text = atob(shelf[file]), bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  // A model is opened once and kept, so its text can go.
  delete shelf[file];
  return bytes.buffer;
}
