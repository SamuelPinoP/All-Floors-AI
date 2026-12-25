import * as THREE from "three";
import type { TreeKind } from "./treeShapes";

type Pen = { ink: (light: number, warm: number) => void; ctx: CanvasRenderingContext2D; size: number; random: () => number };

function dice(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

/** A fir twig with side twigs full of needles. The stem starts at the bottom. */
function needles({ ctx, size: S, random, ink }: Pen) {
  const twig = (x: number, y: number, angle: number, length: number, light: number) => {
    const dx = Math.cos(angle), dy = -Math.sin(angle), steps = Math.ceil(length / (S * 0.0105));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, px = x + dx * length * t, py = y + dy * length * t;
      for (const side of [-1, 1]) {
        const turn = angle + side * (0.62 + random() * 0.35), reach = S * (0.024 + random() * 0.018) * (1 - t * 0.3);
        ink(light * (0.62 + random() * 0.5) + t * 0.16, random() * 0.5 + t * 0.4);
        ctx.lineWidth = S * (0.0042 + random() * 0.003);
        ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + Math.cos(turn) * reach, py - Math.sin(turn) * reach); ctx.stroke();
      }
    }
  };
  ctx.lineCap = "round";
  ink(0.42, 1); ctx.lineWidth = S * 0.012;
  ctx.beginPath(); ctx.moveTo(S / 2, S); ctx.lineTo(S / 2, S * 0.06); ctx.stroke();
  const pairs = 11;
  for (let i = 0; i < pairs; i++) {
    for (const side of [-1, 1]) {
      const t = Math.min(1, (i + (side > 0 ? 0.45 : 0)) / (pairs - 1)), y = S * (0.985 - t * 0.88);
      const length = S * (0.45 * (1 - t) ** 0.62 * (0.66 + random() * 0.38) + 0.03) * Math.min(1, 0.55 + t * 4);
      twig(S / 2, y, Math.PI / 2 - side * (1.02 - t * 0.35 + random() * 0.12), length, 0.74 + random() * 0.16);
    }
  }
  twig(S / 2, S * 0.98, Math.PI / 2, S * 0.94, 0.82);
}

/** A bunch of oval leaves on a few twigs, all around the middle. */
function leaves({ ctx, size: S, random, ink }: Pen) {
  ctx.lineCap = "round";
  // Leaves sit along a few forked twigs, so the bunch has an uneven edge and holes to look through.
  const spots: [number, number, number][] = [];
  for (let i = 0; i < 7; i++) {
    const angle = i / 7 * Math.PI * 2 + random() * 0.7, reach = S * (0.24 + random() * 0.17), bend = (random() - 0.5) * 0.9;
    ink(0.36, 1); ctx.lineWidth = S * 0.006;
    ctx.beginPath(); ctx.moveTo(S / 2, S / 2);
    for (let k = 1; k <= 8; k++) {
      const t = k / 8, turn = angle + bend * t, x = S / 2 + Math.cos(turn) * reach * t, y = S / 2 + Math.sin(turn) * reach * t;
      ctx.lineTo(x, y);
      if (k > 1) spots.push([x, y, turn + (k % 2 ? 0.95 : -0.95) + (random() - 0.5) * 0.7]);
    }
    ctx.stroke();
    spots.push([S / 2 + Math.cos(angle + bend) * reach * 1.04, S / 2 + Math.sin(angle + bend) * reach * 1.04, angle + bend]);
  }
  for (const [startX, startY, turn] of spots) {
    const long = S * (0.080 + random() * 0.045), wide = long * (0.42 + random() * 0.14), light = 0.58 + random() * 0.42, warm = random();
    const x = startX + Math.cos(turn) * long * 0.55, y = startY + Math.sin(turn) * long * 0.55;
    ctx.save(); ctx.translate(x, y); ctx.rotate(turn);
    const half = (side: number, shade: number) => {
      ink(shade, warm);
      ctx.beginPath(); ctx.moveTo(-long * 0.5, 0);
      ctx.bezierCurveTo(-long * 0.15, side * wide, long * 0.25, side * wide * 0.8, long * 0.55, 0); ctx.closePath(); ctx.fill();
    };
    half(1, light); half(-1, light * 0.84);
    ink(light * 1.2, warm); ctx.lineWidth = S * 0.0022;
    ctx.beginPath(); ctx.moveTo(-long * 0.5, 0); ctx.lineTo(long * 0.45, 0); ctx.stroke();
    ctx.restore();
  }
}

/** A palm frond: a stem with long narrow leaflets on both sides. */
function frond({ ctx, size: S, random, ink }: Pen) {
  const pairs = 54;
  for (let i = 0; i < pairs; i++) {
    const t = i / (pairs - 1), y = S * (0.93 - t * 0.86);
    for (const side of [-1, 1]) {
      const long = S * 0.49 * Math.sin(Math.min(1, t * 0.86 + 0.16) * Math.PI) ** 0.6 * (0.86 + random() * 0.16), tilt = 0.32 + t * 0.75 + random() * 0.08;
      const dx = side * Math.cos(tilt) * long, dy = -Math.sin(tilt) * long, wide = S * 0.0095;
      ink(0.62 + random() * 0.36, 0.2 + random() * 0.6);
      ctx.beginPath(); ctx.moveTo(S / 2, y + wide);
      ctx.quadraticCurveTo(S / 2 + dx * 0.5, y + dy * 0.42 + wide, S / 2 + dx, y + dy);
      ctx.quadraticCurveTo(S / 2 + dx * 0.5, y + dy * 0.42 - wide, S / 2, y - wide); ctx.closePath(); ctx.fill();
    }
  }
  ink(0.95, 1);
  ctx.beginPath(); ctx.moveTo(S / 2 - S * 0.013, S); ctx.lineTo(S / 2 + S * 0.013, S); ctx.lineTo(S / 2, S * 0.03); ctx.closePath(); ctx.fill();
}

const DRAWINGS: Record<Exclude<TreeKind, "dead">, (pen: Pen) => void> = { pine: needles, broadleaf: leaves, palm: frond };

/**
 * One leafy picture, drawn in code. Its colours are only light and dark: the tree's own colour
 * is multiplied in, so recolouring works. The colour carries on where the picture is see-through,
 * or dark edges would show around every leaf.
 */
export function leafTexture(kind: Exclude<TreeKind, "dead">, size: number, anisotropy: number): THREE.Texture {
  const layer = (mask: boolean) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    const ink = (light: number, warm: number) => {
      const value = Math.min(1, light) * 205;
      ctx.fillStyle = ctx.strokeStyle = mask ? "#fff"
        : `rgb(${Math.round(value * (0.96 + warm * 0.22))},${Math.round(value)},${Math.round(value * (0.80 - warm * 0.22))})`;
    };
    ink(0.7, 0.4);
    if (mask) ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, size, size);
    DRAWINGS[kind]({ ctx, size, random: dice(4021), ink });
    return ctx.getImageData(0, 0, size, size).data;
  };
  const colour = layer(false), mask = layer(true), data = new Uint8Array(size * size * 4);
  if (colour && mask) for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const from = ((size - 1 - y) * size + x) * 4, to = (y * size + x) * 4;
    data[to] = colour[from]; data[to + 1] = colour[from + 1]; data[to + 2] = colour[from + 2]; data[to + 3] = mask[from];
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}
