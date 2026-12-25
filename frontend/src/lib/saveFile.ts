/** A world's or an object's name as a file name without spaces or signs. */
export const fileName = (name: string, fallback: string) =>
  name.toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "") || fallback;

/** Hand a file made in the browser to the person as a download. */
export function saveFile(file: Blob, name: string) {
  const link = document.createElement("a"), address = URL.createObjectURL(file);
  link.href = address;
  link.download = name;
  link.click();
  // The browser needs the address until it has started writing the file.
  setTimeout(() => URL.revokeObjectURL(address), 60_000);
}
