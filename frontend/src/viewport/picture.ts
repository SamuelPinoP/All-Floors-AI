import type * as THREE from "three";

/** A small JPEG of what the canvas shows, cropped to 16:10. Call it right after a frame is drawn. */
export function pictureOf(canvas: HTMLCanvasElement, width = 640): Promise<Blob | null> {
  const height = Math.round(width * 0.625);
  const small = document.createElement("canvas");
  small.width = width;
  small.height = height;
  const context = small.getContext("2d");
  if (!context || !canvas.width || !canvas.height) return Promise.resolve(null);
  const scale = Math.max(width / canvas.width, height / canvas.height);
  const [w, h] = [width / scale, height / scale];
  context.imageSmoothingQuality = "high";
  context.drawImage(canvas, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h, 0, 0, width, height);
  return new Promise((resolve) => small.toBlob(resolve, "image/jpeg", 0.82));
}

/** What a render target holds, as a canvas. */
export function canvasOf(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget): HTMLCanvasElement {
  const { width, height } = target, pixels = new Uint8Array(width * height * 4);
  renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d")!, image = context.createImageData(width, height);
  // The graphics card starts at the bottom row, a picture at the top.
  for (let y = 0; y < height; y++) image.data.set(pixels.subarray((height - 1 - y) * width * 4, (height - y) * width * 4), y * width * 4);
  context.putImageData(image, 0, 0);
  return canvas;
}
