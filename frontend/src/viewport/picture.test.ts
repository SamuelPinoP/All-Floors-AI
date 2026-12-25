import * as THREE from "three";
import { expect, it } from "vitest";
import { readNow } from "./picture";

it("reads a picture also while another reading is still on its way", () => {
  // As WebGL 2 does it: with a buffer in place, reading into an array fails.
  let held: object | null = { waiting: true };
  const gl = { PIXEL_PACK_BUFFER: 35051, bindBuffer: (_: number, buffer: object | null) => { held = buffer; } };
  const renderer = {
    getContext: () => gl,
    readRenderTargetPixels: (_: unknown, _x: number, _y: number, _w: number, _h: number, into: Uint8Array) => { if (!held) into.fill(7); },
  } as unknown as THREE.WebGLRenderer, pixels = new Uint8Array(16);
  readNow(renderer, new THREE.WebGLRenderTarget(2, 2), pixels);
  expect([...pixels]).toEqual(Array(16).fill(7));
});
