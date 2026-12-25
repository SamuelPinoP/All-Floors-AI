import { loadScript } from "./script";

/**
 * Files that a finished game needs. A page that was opened from the disk may read no file beside it, so they travel
 * inside a script that puts them on the window as text.
 */
export class Shelf {
  private files: Record<string, string> = {};
  private loading: Promise<void> | null = null;

  constructor(private script: string, private name: string) {}

  private load() {
    return this.loading ??= loadScript(this.script).then(() => {
      this.files = (window as unknown as Record<string, Record<string, string> | undefined>)[this.name] ?? {};
    });
  }

  /** A file as it stands in the script, once that was read. */
  text(file: string): string { return this.files[file] ?? ""; }

  /** The bytes of a file. Only what is asked for again later has to be kept. */
  async take(file: string, keep = false): Promise<ArrayBuffer> {
    await this.load();
    if (!this.files[file]) throw new Error(`Could not read ${file}.`);
    const text = atob(this.files[file]), bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
    if (!keep) delete this.files[file];
    return bytes.buffer;
  }
}
