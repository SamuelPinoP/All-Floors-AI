/** What the studio needs to know of a picture: the picture itself, small, and its colours as a grid from the top left. */
export interface PictureLook {
  picture: string;
  width: number;
  height: number;
  pixels: string;
}

/** Pixels on the longer side that the local AI gets. More takes longer and shows it nothing new. */
const MOST = 896;
/** Columns of the grid of colours. */
const COLUMNS = 48;

/** The size that fits, with the same shape. Nothing is made larger. */
export function fitted(width: number, height: number, most: number): [number, number] {
  const share = Math.min(1, most / Math.max(width, height, 1));
  return [Math.max(1, Math.round(width * share)), Math.max(1, Math.round(height * share))];
}

/** Rows of the grid for a picture of this shape, within what the server takes. */
export const rowsFor = (width: number, height: number) => Math.min(64, Math.max(8, Math.round(COLUMNS * height / Math.max(1, width))));

/** Red, green and blue without the see-through part, as text. */
export function withoutAlpha(rgba: Uint8ClampedArray): string {
  let text = "";
  for (let i = 0; i < rgba.length; i += 4) text += String.fromCharCode(rgba[i], rgba[i + 1], rgba[i + 2]);
  return btoa(text);
}

function drawn(image: ImageBitmap, width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [width, height];
  const to = canvas.getContext("2d", { willReadFrequently: true })!;
  // Paper is white where a drawing is see-through.
  to.fillStyle = "#fff";
  to.fillRect(0, 0, width, height);
  to.imageSmoothingQuality = "high";
  to.drawImage(image, 0, 0, width, height);
  return canvas;
}

/** Reads a picture file on this PC. Turned photos come out upright. */
export async function lookAt(file: Blob): Promise<PictureLook> {
  let image: ImageBitmap;
  try {
    image = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch (cause) {
    throw new Error("The studio can't read this file as a picture. Try a JPG or PNG.", { cause });
  }
  try {
    const width = COLUMNS, height = rowsFor(image.width, image.height);
    // Down in two steps, so that every part of the picture counts.
    const small = drawn(image, ...fitted(image.width, image.height, MOST)), middle = await createImageBitmap(small);
    const grid = drawn(middle, width, height).getContext("2d")!.getImageData(0, 0, width, height);
    middle.close();
    return { picture: small.toDataURL("image/jpeg", 0.88), width, height, pixels: withoutAlpha(grid.data) };
  } finally {
    image.close();
  }
}

/** The first picture among files that were dropped or pasted. */
export const pictureIn = (files: FileList | null | undefined): File | null => [...(files ?? [])].find(({ type }) => type.startsWith("image/")) ?? null;

/** The words for a new world: what somebody typed, then what their picture shows. */
export function joined(typed: string, shown: string, most = 2000): string {
  const own = typed.trim();
  if (!own) return shown.slice(0, most);
  return `${own}${/[.!?]$/.test(own) ? "" : "."} ${shown}`.slice(0, most);
}
