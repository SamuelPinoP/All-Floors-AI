/**
 * Files that a finished game needs. A page that was opened from the disk may read no file beside it, so they travel
 * inside a script that puts them on the window as text.
 */
export class Shelf {
  private files: Record<string, string> = {};
  private loading: Promise<void> | null = null;

  constructor(private script: string, private name: string) {}

  private load() {
    return this.loading ??= new Promise<void>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = this.script;
      script.onload = () => { this.files = (window as unknown as Record<string, Record<string, string> | undefined>)[this.name] ?? {}; resolve(); };
      script.onerror = () => reject(new Error(`${this.script} is missing`));
      document.head.append(script);
    });
  }

  /** A file as it stands in the script, once that was read. */
  text(file: string): string { return this.files[file] ?? ""; }

  async take(file: string): Promise<ArrayBuffer> {
    await this.load();
    if (!this.files[file]) throw new Error(`Could not read ${file}.`);
    const text = atob(this.files[file]), bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
    // Only the numbers are needed from here on.
    delete this.files[file];
    return bytes.buffer;
  }
}
